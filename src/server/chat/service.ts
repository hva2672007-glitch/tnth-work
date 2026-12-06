import { query, withTransaction } from "@/server/db";
import type { AuthActor } from "@/server/auth/session";
import { can, isBoardLeadership, requirePermission } from "@/server/authorization/policy";
import { createNotifications } from "@/server/notifications/service";
import { writeAudit } from "@/server/audit/service";
import { AppError } from "@/server/errors";
import { CHAT_REACTION_META, type ChatReactionType, type MemberRole } from "@/lib/constants";

const VALID_REACTIONS = new Set<ChatReactionType>(["HEART", "LIKE", "HAHA", "SAD", "ANGRY"]);

export async function listChatCandidates(actor: AuthActor) {
  if (!can(actor, "chat.create_group")) return [];
  const rows = await query<{
    id: string;
    member_code: string;
    display_name: string;
    role: MemberRole;
    primary_team_name: string | null;
  }>(
    `SELECT m.id, m.member_code, m.display_name, m.role, t.name AS primary_team_name
     FROM members m
     LEFT JOIN team_memberships tm ON tm.member_id = m.id AND tm.is_primary = true AND tm.effective_to IS NULL
     LEFT JOIN teams t ON t.id = tm.team_id
     WHERE m.access_enabled = true AND m.archived_at IS NULL AND m.activity_status <> 'INACTIVE'
     ORDER BY m.display_name ASC`,
  );
  return rows.map((r) => ({
    id: r.id,
    memberCode: r.member_code,
    displayName: r.display_name,
    role: r.role,
    primaryTeamName: r.primary_team_name ?? "Cấp Ban",
  }));
}

export async function listChatGroups(actor: AuthActor) {
  requirePermission(actor, "chat.access");

  const groups = await query<{
    id: string;
    name: string;
    description: string;
    created_by: string;
    creator_name: string;
    is_admin: boolean;
    last_read_at: Date;
    created_at: Date;
    updated_at: Date;
    unread_count: string | number;
    last_message_body: string | null;
    last_message_sender: string | null;
    last_message_at: Date | null;
  }>(
    `SELECT g.id, g.name, g.description, g.created_by, c.display_name AS creator_name,
            cgm.is_admin, cgm.last_read_at, g.created_at, g.updated_at,
            (
              SELECT count(*)
              FROM chat_messages cm
              WHERE cm.group_id = g.id
                AND cm.deleted_at IS NULL
                AND cm.created_at > cgm.last_read_at
                AND cm.sender_id <> $1
            ) AS unread_count,
            lm.body AS last_message_body,
            lms.display_name AS last_message_sender,
            lm.created_at AS last_message_at
     FROM chat_groups g
     JOIN chat_group_members cgm ON cgm.group_id = g.id AND cgm.member_id = $1
     JOIN members c ON c.id = g.created_by
     LEFT JOIN LATERAL (
       SELECT body, sender_id, created_at
       FROM chat_messages
       WHERE group_id = g.id AND deleted_at IS NULL
       ORDER BY created_at DESC
       LIMIT 1
     ) lm ON true
     LEFT JOIN members lms ON lms.id = lm.sender_id
     WHERE g.archived_at IS NULL
     ORDER BY COALESCE(lm.created_at, g.updated_at) DESC`,
    [actor.memberId],
  );

  const groupIds = groups.map((g) => g.id);
  const memberRows =
    groupIds.length > 0
      ? await query<{
          group_id: string;
          member_id: string;
          member_code: string;
          display_name: string;
          role: MemberRole;
          is_admin: boolean;
        }>(
          `SELECT cgm.group_id, cgm.member_id, m.member_code, m.display_name, m.role, cgm.is_admin
           FROM chat_group_members cgm
           JOIN members m ON m.id = cgm.member_id
           WHERE cgm.group_id = ANY($1::uuid[])
           ORDER BY cgm.is_admin DESC, m.display_name ASC`,
          [groupIds],
        )
      : [];

  const membersByGroup = new Map<string, typeof memberRows>();
  for (const m of memberRows) {
    const arr = membersByGroup.get(m.group_id) ?? [];
    arr.push(m);
    membersByGroup.set(m.group_id, arr);
  }

  return groups.map((g) => {
    const members = membersByGroup.get(g.id) ?? [];
    return {
      id: g.id,
      name: g.name,
      description: g.description,
      creatorName: g.creator_name,
      isAdmin: g.is_admin || isBoardLeadership(actor.role),
      unreadCount: Number(g.unread_count),
      memberCount: members.length,
      members: members.map((m) => ({
        memberId: m.member_id,
        memberCode: m.member_code,
        displayName: m.display_name,
        role: m.role,
        isAdmin: m.is_admin,
      })),
      lastMessage: g.last_message_at
        ? {
            body: g.last_message_body || "[Tệp đính kèm]",
            senderName: g.last_message_sender ?? "",
            createdAt: new Date(g.last_message_at).toISOString(),
          }
        : null,
      updatedAt: new Date(g.updated_at).toISOString(),
    };
  });
}

export async function createChatGroup(
  actor: AuthActor,
  input: { name: string; description?: string; memberIds: string[] },
  requestId?: string,
) {
  requirePermission(
    actor,
    "chat.create_group",
    {},
    "Chỉ Bậc 01.01 đến Bậc 03.02 được quyền tạo nhóm chat công việc.",
  );

  const cleanName = input.name.trim();
  if (cleanName.length < 2) {
    throw new AppError(400, "NAME_REQUIRED", "Tên nhóm chat tối thiểu 2 ký tự.");
  }

  const requestedIds = [...new Set([...input.memberIds.filter(Boolean), actor.memberId])];

  return withTransaction(async (tx) => {
    const validRes = await tx.query<{ id: string }>(
      `SELECT id FROM members
       WHERE id = ANY($1::uuid[]) AND access_enabled = true AND archived_at IS NULL`,
      [requestedIds],
    );
    const validIds = validRes.rows.map((r) => r.id);
    if (!validIds.includes(actor.memberId)) validIds.push(actor.memberId);

    const ins = await tx.query<{ id: string }>(
      `INSERT INTO chat_groups (name, description, created_by)
       VALUES ($1, $2, $3)
       RETURNING id`,
      [cleanName, (input.description ?? "").trim(), actor.memberId],
    );
    const groupId = ins.rows[0].id;

    for (const mid of validIds) {
      await tx.query(
        `INSERT INTO chat_group_members (group_id, member_id, is_admin, added_by)
         VALUES ($1, $2, $3, $4)
         ON CONFLICT DO NOTHING`,
        [groupId, mid, mid === actor.memberId, actor.memberId],
      );
    }

    const notifyIds = validIds.filter((id) => id !== actor.memberId);
    if (notifyIds.length > 0) {
      await createNotifications(
        notifyIds,
        {
          eventType: "CHAT_GROUP_ADDED",
          targetType: "CHAT_GROUP",
          targetId: groupId,
          title: `Bạn được thêm vào nhóm chat "${cleanName}"`,
          message: `${actor.displayName} đã tạo nhóm chat công việc "${cleanName}" và thêm bạn làm thành viên.`,
          link: `/chat?groupId=${groupId}`,
        },
        tx,
      );
    }

    await writeAudit(
      {
        actorId: actor.memberId,
        action: "CHAT_GROUP_CREATED",
        targetType: "CHAT_GROUP",
        targetId: groupId,
        safeDiff: { name: cleanName, memberCount: validIds.length },
        requestId,
      },
      tx,
    );

    return { id: groupId, name: cleanName, memberCount: validIds.length };
  });
}

export async function updateChatGroupMembers(
  actor: AuthActor,
  groupId: string,
  input: { addMemberIds?: string[]; removeMemberIds?: string[] },
  requestId?: string,
) {
  requirePermission(actor, "chat.access");

  return withTransaction(async (tx) => {
    const gRes = await tx.query<{ id: string; name: string }>(
      `SELECT id, name FROM chat_groups WHERE id = $1 AND archived_at IS NULL`,
      [groupId],
    );
    const group = gRes.rows[0];
    if (!group) throw new AppError(404, "CHAT_GROUP_NOT_FOUND", "Không tìm thấy nhóm chat.");

    const meRes = await tx.query<{ is_admin: boolean }>(
      `SELECT is_admin FROM chat_group_members WHERE group_id = $1 AND member_id = $2`,
      [groupId, actor.memberId],
    );
    const canManage = Boolean(meRes.rows[0]?.is_admin) || isBoardLeadership(actor.role);
    if (!canManage) {
      throw new AppError(403, "FORBIDDEN", "Chỉ quản trị nhóm chat hoặc Ban lãnh đạo mới được thêm/gỡ thành viên.");
    }

    const addIds = [...new Set((input.addMemberIds ?? []).filter(Boolean))];
    const removeIds = [...new Set((input.removeMemberIds ?? []).filter(Boolean))].filter(
      (id) => id !== actor.memberId,
    );

    if (addIds.length > 0) {
      const validRes = await tx.query<{ id: string }>(
        `SELECT id FROM members WHERE id = ANY($1::uuid[]) AND access_enabled = true AND archived_at IS NULL`,
        [addIds],
      );
      const validIds = validRes.rows.map((r) => r.id);
      for (const mid of validIds) {
        await tx.query(
          `INSERT INTO chat_group_members (group_id, member_id, is_admin, added_by)
           VALUES ($1, $2, false, $3)
           ON CONFLICT DO NOTHING`,
          [groupId, mid, actor.memberId],
        );
      }
      if (validIds.length > 0) {
        await createNotifications(
          validIds,
          {
            eventType: "CHAT_GROUP_ADDED",
            targetType: "CHAT_GROUP",
            targetId: groupId,
            title: `Bạn được thêm vào nhóm chat "${group.name}"`,
            message: `${actor.displayName} đã thêm bạn vào nhóm chat công việc "${group.name}".`,
            link: `/chat?groupId=${groupId}`,
          },
          tx,
        );
      }
    }

    if (removeIds.length > 0) {
      await tx.query(
        `DELETE FROM chat_group_members WHERE group_id = $1 AND member_id = ANY($2::uuid[])`,
        [groupId, removeIds],
      );
    }

    await tx.query(`UPDATE chat_groups SET updated_at = now() WHERE id = $1`, [groupId]);

    await writeAudit(
      {
        actorId: actor.memberId,
        action: "CHAT_GROUP_MEMBERS_UPDATED",
        targetType: "CHAT_GROUP",
        targetId: groupId,
        safeDiff: { added: addIds.length, removed: removeIds.length },
        requestId,
      },
      tx,
    );

    return { groupId, added: addIds.length, removed: removeIds.length };
  });
}

async function assertChatMembership(groupId: string, memberId: string) {
  const rows = await query<{ member_id: string }>(
    `SELECT cgm.member_id
     FROM chat_group_members cgm
     JOIN chat_groups g ON g.id = cgm.group_id
     WHERE cgm.group_id = $1 AND cgm.member_id = $2 AND g.archived_at IS NULL`,
    [groupId, memberId],
  );
  if (!rows[0]) {
    throw new AppError(403, "NOT_CHAT_MEMBER", "Bạn không phải thành viên của nhóm chat này.");
  }
}

export async function listChatMessages(actor: AuthActor, groupId: string, limit = 100) {
  requirePermission(actor, "chat.access");
  await assertChatMembership(groupId, actor.memberId);

  const safeLimit = Math.min(Math.max(limit, 1), 200);

  const rows = await query<{
    id: string;
    group_id: string;
    sender_id: string;
    sender_name: string;
    sender_code: string;
    sender_role: MemberRole;
    body: string;
    file_ids: unknown;
    reply_to_id: string | null;
    reply_body: string | null;
    reply_sender_name: string | null;
    created_at: Date;
  }>(
    `SELECT * FROM (
       SELECT cm.id, cm.group_id, cm.sender_id,
              m.display_name AS sender_name, m.member_code AS sender_code, m.role AS sender_role,
              cm.body, cm.file_ids, cm.reply_to_id,
              rm.body AS reply_body, rs.display_name AS reply_sender_name,
              cm.created_at
       FROM chat_messages cm
       JOIN members m ON m.id = cm.sender_id
       LEFT JOIN chat_messages rm ON rm.id = cm.reply_to_id AND rm.deleted_at IS NULL
       LEFT JOIN members rs ON rs.id = rm.sender_id
       WHERE cm.group_id = $1 AND cm.deleted_at IS NULL
       ORDER BY cm.created_at DESC
       LIMIT $2
     ) sub
     ORDER BY sub.created_at ASC`,
    [groupId, safeLimit],
  );

  // Cập nhật mốc đã đọc
  await query(
    `UPDATE chat_group_members SET last_read_at = now() WHERE group_id = $1 AND member_id = $2`,
    [groupId, actor.memberId],
  );

  const messageIds = rows.map((r) => r.id);
  const allFileIds = [
    ...new Set(rows.flatMap((r) => (Array.isArray(r.file_ids) ? (r.file_ids as string[]) : []))),
  ];

  const [reactionRows, fileRows] = await Promise.all([
    messageIds.length > 0
      ? query<{
          message_id: string;
          member_id: string;
          display_name: string;
          reaction: ChatReactionType;
        }>(
          `SELECT r.message_id, r.member_id, m.display_name, r.reaction
           FROM chat_message_reactions r
           JOIN members m ON m.id = r.member_id
           WHERE r.message_id = ANY($1::uuid[])`,
          [messageIds],
        )
      : Promise.resolve([]),
    allFileIds.length > 0
      ? query<{ id: string; original_name: string; safe_mime: string; size_bytes: string | number }>(
          `SELECT id, original_name, safe_mime, size_bytes FROM files WHERE id = ANY($1::uuid[]) AND state = 'ACTIVE'`,
          [allFileIds],
        )
      : Promise.resolve([]),
  ]);

  const fileMap = new Map(
    fileRows.map((f) => [
      f.id,
      { id: f.id, originalName: f.original_name, safeMime: f.safe_mime, sizeBytes: Number(f.size_bytes) },
    ]),
  );

  const reactionsByMessage = new Map<
    string,
    Map<ChatReactionType, { type: ChatReactionType; emoji: string; label: string; count: number; reactedByMe: boolean; names: string[] }>
  >();
  for (const r of reactionRows) {
    let byType = reactionsByMessage.get(r.message_id);
    if (!byType) {
      byType = new Map();
      reactionsByMessage.set(r.message_id, byType);
    }
    let entry = byType.get(r.reaction);
    if (!entry) {
      const meta = CHAT_REACTION_META[r.reaction];
      entry = { type: r.reaction, emoji: meta.emoji, label: meta.label, count: 0, reactedByMe: false, names: [] };
      byType.set(r.reaction, entry);
    }
    entry.count++;
    entry.names.push(r.display_name);
    if (r.member_id === actor.memberId) entry.reactedByMe = true;
  }

  return rows.map((r) => {
    const fids = Array.isArray(r.file_ids) ? (r.file_ids as string[]) : [];
    const rMap = reactionsByMessage.get(r.id);
    return {
      id: r.id,
      groupId: r.group_id,
      senderId: r.sender_id,
      senderName: r.sender_name,
      senderCode: r.sender_code,
      senderRole: r.sender_role,
      isMine: r.sender_id === actor.memberId,
      body: r.body,
      attachments: fids.map((id) => fileMap.get(id)).filter((x): x is NonNullable<typeof x> => Boolean(x)),
      replyTo: r.reply_to_id
        ? {
            id: r.reply_to_id,
            senderName: r.reply_sender_name ?? "",
            body: (r.reply_body ?? "[Tệp đính kèm]").slice(0, 140),
          }
        : null,
      reactions: rMap ? [...rMap.values()] : [],
      createdAt: new Date(r.created_at).toISOString(),
    };
  });
}

export async function sendChatMessage(
  actor: AuthActor,
  groupId: string,
  input: { body?: string; fileIds?: string[]; replyToId?: string | null },
) {
  requirePermission(actor, "chat.access");
  await assertChatMembership(groupId, actor.memberId);

  const cleanBody = (input.body ?? "").trim();
  const fileIds = [...new Set((input.fileIds ?? []).filter(Boolean))];

  if (!cleanBody && fileIds.length === 0) {
    throw new AppError(400, "EMPTY_MESSAGE", "Vui lòng nhập nội dung tin nhắn hoặc chọn tệp đính kèm.");
  }

  return withTransaction(async (tx) => {
    if (fileIds.length > 0) {
      const fRes = await tx.query<{ id: string }>(
        `SELECT id FROM files
         WHERE id = ANY($1::uuid[]) AND state = 'ACTIVE' AND purpose = 'CHAT_ATTACHMENT' AND uploader_id = $2`,
        [fileIds, actor.memberId],
      );
      if (fRes.rows.length !== fileIds.length) {
        throw new AppError(400, "INVALID_CHAT_ATTACHMENT", "Tệp đính kèm không hợp lệ hoặc không thuộc quyền sở hữu của bạn.");
      }
    }

    let validReplyTo: string | null = null;
    if (input.replyToId) {
      const rRes = await tx.query<{ id: string }>(
        `SELECT id FROM chat_messages WHERE id = $1 AND group_id = $2 AND deleted_at IS NULL`,
        [input.replyToId, groupId],
      );
      if (rRes.rows[0]) validReplyTo = rRes.rows[0].id;
    }

    const ins = await tx.query<{ id: string; created_at: Date }>(
      `INSERT INTO chat_messages (group_id, sender_id, body, file_ids, reply_to_id)
       VALUES ($1, $2, $3, $4::jsonb, $5)
       RETURNING id, created_at`,
      [groupId, actor.memberId, cleanBody, JSON.stringify(fileIds), validReplyTo],
    );

    await tx.query(`UPDATE chat_groups SET updated_at = now() WHERE id = $1`, [groupId]);
    await tx.query(
      `UPDATE chat_group_members SET last_read_at = now() WHERE group_id = $1 AND member_id = $2`,
      [groupId, actor.memberId],
    );

    return {
      id: ins.rows[0].id,
      groupId,
      createdAt: new Date(ins.rows[0].created_at).toISOString(),
    };
  });
}

export async function toggleChatReaction(
  actor: AuthActor,
  messageId: string,
  reaction: ChatReactionType,
) {
  requirePermission(actor, "chat.access");
  if (!VALID_REACTIONS.has(reaction)) {
    throw new AppError(400, "INVALID_REACTION", "Biểu cảm không hợp lệ (hỗ trợ Tim, Like, Haha, Buồn, Phẫn nộ).");
  }

  return withTransaction(async (tx) => {
    const mRes = await tx.query<{ id: string; group_id: string }>(
      `SELECT id, group_id FROM chat_messages WHERE id = $1 AND deleted_at IS NULL`,
      [messageId],
    );
    const msg = mRes.rows[0];
    if (!msg) throw new AppError(404, "MESSAGE_NOT_FOUND", "Không tìm thấy tin nhắn.");

    const memRes = await tx.query<{ member_id: string }>(
      `SELECT member_id FROM chat_group_members WHERE group_id = $1 AND member_id = $2`,
      [msg.group_id, actor.memberId],
    );
    if (!memRes.rows[0]) {
      throw new AppError(403, "NOT_CHAT_MEMBER", "Bạn không phải thành viên của nhóm chat này.");
    }

    const existing = await tx.query<{ message_id: string }>(
      `SELECT message_id FROM chat_message_reactions
       WHERE message_id = $1 AND member_id = $2 AND reaction = $3`,
      [messageId, actor.memberId, reaction],
    );

    if (existing.rows[0]) {
      await tx.query(
        `DELETE FROM chat_message_reactions WHERE message_id = $1 AND member_id = $2 AND reaction = $3`,
        [messageId, actor.memberId, reaction],
      );
      return { messageId, reaction, active: false };
    }

    await tx.query(
      `INSERT INTO chat_message_reactions (message_id, member_id, reaction) VALUES ($1, $2, $3)`,
      [messageId, actor.memberId, reaction],
    );
    return { messageId, reaction, active: true };
  });
}

export async function logChatSecurityEvent(
  actor: AuthActor,
  groupId: string,
  eventType: string,
  requestId?: string,
) {
  requirePermission(actor, "chat.access");
  await assertChatMembership(groupId, actor.memberId);

  await writeAudit({
    actorId: actor.memberId,
    action: "CHAT_CAPTURE_ATTEMPT",
    targetType: "CHAT_GROUP",
    targetId: groupId,
    safeDiff: { eventType: eventType.slice(0, 80) },
    requestId,
  });

  return { logged: true };
}
