import { query, withTransaction, type DbClient } from "@/server/db";
import type { AuthActor } from "@/server/auth/session";
import {
  canUploadMeetingMinutesForType,
  isBoardLeadership,
  isTeamLeadership,
  requirePermission,
} from "@/server/authorization/policy";
import { createArchiveDocumentInTx } from "@/server/archive/service";
import { createNotifications } from "@/server/notifications/service";
import { writeAudit } from "@/server/audit/service";
import { AppError } from "@/server/errors";
import { MEETING_TYPE_LABELS, type MeetingRsvpStatus, type MeetingStatus, type MeetingType } from "@/lib/constants";
import { formatVnDateTime } from "@/lib/date";

function validateOptionalMeetingUrl(url?: string): string {
  const trimmed = (url ?? "").trim();
  if (!trimmed) return "";
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new AppError(400, "INVALID_MEETING_URL", "Link cuộc họp không hợp lệ (cần bắt đầu bằng http:// hoặc https://).");
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new AppError(400, "INVALID_MEETING_URL", "Link cuộc họp chỉ chấp nhận http:// hoặc https://.");
  }
  return parsed.toString();
}

async function generateMeetingCode(tx: DbClient): Promise<string> {
  const year = new Date().getUTCFullYear();
  const prefix = `HOP-${year}-`;
  const row = await tx.query<{ code: string }>(
    `SELECT code FROM meetings WHERE code LIKE $1 ORDER BY code DESC LIMIT 1`,
    [`${prefix}%`],
  );
  const last = row.rows[0]?.code;
  const seq = last ? Number(last.slice(prefix.length)) + 1 : 1;
  return `${prefix}${String(seq).padStart(4, "0")}`;
}

/** Tạo lịch họp trực tuyến mới và tự động gửi thông báo tới đúng đối tượng tham dự theo cơ cấu V3 */
export async function createMeeting(
  actor: AuthActor,
  input: {
    title: string;
    meetingType: MeetingType;
    teamId?: string | null;
    scheduledAt: string;
    minutesDueAt?: string | null;
    agenda?: string;
    meetingUrl?: string;
    attachmentFileIds?: string[];
    linkedCouncilItemIds?: string[];
  },
  requestId?: string,
) {
  requirePermission(
    actor,
    "meeting.create",
    { meetingType: input.meetingType, meetingTeamId: input.teamId ?? null },
    input.meetingType === "TEAM"
      ? "Chỉ Ban lãnh đạo (01–02) hoặc Trưởng/Phó tổ (03) mới được tạo lịch họp tổ phụ trách."
      : "Chỉ Bậc 01.01 đến Bậc 02.02 mới được tạo lịch họp Hội đồng điều hành hoặc họp toàn thể Ban Biên tập.",
  );

  const cleanTitle = input.title.trim();
  if (cleanTitle.length < 3) {
    throw new AppError(400, "TITLE_REQUIRED", "Tên cuộc họp tối thiểu 3 ký tự.");
  }

  const scheduledDate = new Date(input.scheduledAt);
  if (Number.isNaN(scheduledDate.getTime())) {
    throw new AppError(400, "INVALID_SCHEDULED_AT", "Thời gian họp không hợp lệ.");
  }

  // Mặc định hạn nộp biên bản là sau giờ họp 24 giờ
  const minutesDueDate = input.minutesDueAt
    ? new Date(input.minutesDueAt)
    : new Date(scheduledDate.getTime() + 24 * 3600_000);
  if (Number.isNaN(minutesDueDate.getTime())) {
    throw new AppError(400, "INVALID_MINUTES_DUE", "Thời hạn nộp biên bản không hợp lệ.");
  }

  if (input.meetingType === "TEAM" && !input.teamId) {
    throw new AppError(400, "TEAM_REQUIRED", "Họp Tổ chuyên môn bắt buộc chọn Tổ chuyên môn.");
  }
  const teamId = input.meetingType === "TEAM" ? (input.teamId ?? null) : null;
  const safeUrl = validateOptionalMeetingUrl(input.meetingUrl);
  const fileIds = [...new Set((input.attachmentFileIds ?? []).filter(Boolean))];
  const councilItemIds =
    input.meetingType === "COUNCIL"
      ? [...new Set((input.linkedCouncilItemIds ?? []).filter(Boolean))]
      : [];

  return withTransaction(async (tx) => {
    let teamName = "";
    if (teamId) {
      const tRow = await tx.query<{ id: string; name: string }>(
        `SELECT id, name FROM teams WHERE id = $1 AND active = true`,
        [teamId],
      );
      if (!tRow.rows[0]) {
        throw new AppError(400, "INVALID_TEAM", "Tổ chuyên môn không tồn tại hoặc đã ngừng hoạt động.");
      }
      teamName = tRow.rows[0].name;
    }

    if (councilItemIds.length > 0) {
      const cRows = await tx.query<{ id: string }>(
        `SELECT id FROM council_items WHERE id = ANY($1::uuid[])`,
        [councilItemIds],
      );
      if (cRows.rows.length !== councilItemIds.length) {
        throw new AppError(400, "INVALID_COUNCIL_ITEM", "Một số tài liệu trình HĐĐH được gắn không tồn tại.");
      }
    }

    // Xác định danh sách đối tượng tham gia bắt buộc theo đúng quy định V3:
    // - COUNCIL: 01.01 .. 03.02 + 07 (CHIEF_SECRETARY)
    // - TEAM: 03.01, 03.02, 04, 05 của tổ đó + 08 (DEPUTY_SECRETARY)
    // - ALL_HANDS: Tất cả các tài khoản đang hoạt động, TRỪ Bậc 06 (OBSERVER)
    let participantRows: Array<{ id: string }> = [];
    if (input.meetingType === "COUNCIL") {
      const res = await tx.query<{ id: string }>(
        `SELECT id FROM members
         WHERE access_enabled = true AND archived_at IS NULL AND activity_status <> 'INACTIVE'
           AND role IN ('HEAD', 'ACTING_HEAD', 'DEPUTY_INSPECTOR', 'DEPUTY', 'TEAM_LEAD', 'TEAM_DEPUTY', 'CHIEF_SECRETARY')`,
      );
      participantRows = res.rows;
    } else if (input.meetingType === "TEAM" && teamId) {
      const res = await tx.query<{ id: string }>(
        `SELECT DISTINCT m.id
         FROM members m
         LEFT JOIN team_memberships tm ON tm.member_id = m.id AND tm.effective_to IS NULL
         WHERE m.access_enabled = true AND m.archived_at IS NULL AND m.activity_status <> 'INACTIVE'
           AND (
             (tm.team_id = $1 AND m.role IN ('DEPUTY_INSPECTOR', 'DEPUTY', 'TEAM_LEAD', 'TEAM_DEPUTY', 'MEMBER', 'COLLABORATOR'))
             OR m.role = 'DEPUTY_SECRETARY'
             OR m.id = $2
           )`,
        [teamId, actor.memberId],
      );
      participantRows = res.rows;
    } else {
      const res = await tx.query<{ id: string }>(
        `SELECT id FROM members
         WHERE access_enabled = true AND archived_at IS NULL AND activity_status <> 'INACTIVE'
           AND role <> 'OBSERVER'`,
      );
      participantRows = res.rows;
    }

    const participantIds = [...new Set([...participantRows.map((r) => r.id), actor.memberId])];
    const code = await generateMeetingCode(tx);

    const ins = await tx.query<{ id: string }>(
      `INSERT INTO meetings (
         code, title, meeting_type, team_id, scheduled_at, agenda, meeting_url,
         attachment_file_ids, linked_council_item_ids, status, minutes_due_at, created_by
       ) VALUES (
         $1, $2, $3, $4, $5, $6, $7,
         $8::jsonb, $9::jsonb, 'SCHEDULED', $10, $11
       ) RETURNING id`,
      [
        code,
        cleanTitle,
        input.meetingType,
        teamId,
        scheduledDate.toISOString(),
        (input.agenda ?? "").trim(),
        safeUrl,
        JSON.stringify(fileIds),
        JSON.stringify(councilItemIds),
        minutesDueDate.toISOString(),
        actor.memberId,
      ],
    );
    const meetingId = ins.rows[0].id;

    for (const pid of participantIds) {
      const isCreator = pid === actor.memberId;
      await tx.query(
        `INSERT INTO meeting_participants (meeting_id, member_id, is_mandatory, rsvp_status, responded_at)
         VALUES ($1, $2, true, $3, $4)
         ON CONFLICT DO NOTHING`,
        [meetingId, pid, isCreator ? "ATTENDING" : "PENDING", isCreator ? new Date().toISOString() : null],
      );
    }

    const typeLabel = MEETING_TYPE_LABELS[input.meetingType].name;
    const notifyIds = participantIds.filter((id) => id !== actor.memberId);
    await createNotifications(
      notifyIds,
      {
        eventType: "MEETING_SCHEDULED",
        targetType: "MEETING",
        targetId: meetingId,
        title: `Lịch họp mới (${code}): ${cleanTitle}`,
        message: `${actor.displayName} đã tạo lịch ${typeLabel}${teamName ? ` (${teamName})` : ""} lúc ${formatVnDateTime(scheduledDate)}. Vui lòng vào xác nhận tham gia hoặc ghi rõ lý do vắng.`,
        link: `/meetings?id=${meetingId}`,
      },
      tx,
    );

    await writeAudit(
      {
        actorId: actor.memberId,
        action: "MEETING_CREATED",
        targetType: "MEETING",
        targetId: meetingId,
        safeDiff: { code, meetingType: input.meetingType, teamId, participantCount: participantIds.length },
        requestId,
      },
      tx,
    );

    return {
      id: meetingId,
      code,
      participantCount: participantIds.length,
    };
  });
}

export async function listMeetings(actor: AuthActor, filters?: { meetingType?: MeetingType }) {
  requirePermission(actor, "meeting.view", {}, "Tài khoản Bậc 06 không tham gia lịch họp nội bộ Ban Biên tập.");

  const params: unknown[] = [];
  const where: string[] = [];

  if (filters?.meetingType) {
    params.push(filters.meetingType);
    where.push(`mt.meeting_type = $${params.length}`);
  }

  if (!isBoardLeadership(actor.role)) {
    params.push(actor.memberId);
    const pMe = `$${params.length}`;
    if (isTeamLeadership(actor.role) && actor.leadTeamIds.length > 0) {
      params.push(actor.leadTeamIds);
      const pTeams = `$${params.length}`;
      where.push(`(
        mt.created_by = ${pMe}
        OR mt.team_id = ANY(${pTeams}::uuid[])
        OR EXISTS (SELECT 1 FROM meeting_participants mp WHERE mp.meeting_id = mt.id AND mp.member_id = ${pMe})
      )`);
    } else {
      where.push(`(
        mt.created_by = ${pMe}
        OR EXISTS (SELECT 1 FROM meeting_participants mp WHERE mp.meeting_id = mt.id AND mp.member_id = ${pMe})
      )`);
    }
  }

  const rows = await query<{
    id: string;
    code: string;
    title: string;
    meeting_type: MeetingType;
    team_id: string | null;
    team_name: string | null;
    scheduled_at: Date;
    agenda: string;
    meeting_url: string;
    attachment_file_ids: unknown;
    linked_council_item_ids: unknown;
    status: MeetingStatus;
    minutes_due_at: Date;
    minutes_file_id: string | null;
    minutes_file_name: string | null;
    minutes_uploaded_by: string | null;
    minutes_uploader_name: string | null;
    minutes_uploaded_at: Date | null;
    minutes_on_time: boolean;
    minutes_archive_doc_id: string | null;
    created_by: string;
    creator_name: string;
    created_at: Date;
  }>(
    `SELECT mt.*, t.name AS team_name,
            c.display_name AS creator_name,
            mf.original_name AS minutes_file_name,
            mu.display_name AS minutes_uploader_name
     FROM meetings mt
     LEFT JOIN teams t ON t.id = mt.team_id
     JOIN members c ON c.id = mt.created_by
     LEFT JOIN files mf ON mf.id = mt.minutes_file_id
     LEFT JOIN members mu ON mu.id = mt.minutes_uploaded_by
     ${where.length > 0 ? `WHERE ${where.join(" AND ")}` : ""}
     ORDER BY
       CASE WHEN mt.status = 'SCHEDULED' THEN 0 ELSE 1 END,
       mt.scheduled_at DESC
     LIMIT 100`,
    params,
  );

  const meetingIds = rows.map((r) => r.id);
  const allAttachmentIds = [
    ...new Set(rows.flatMap((r) => (Array.isArray(r.attachment_file_ids) ? (r.attachment_file_ids as string[]) : []))),
  ];
  const allCouncilIds = [
    ...new Set(rows.flatMap((r) => (Array.isArray(r.linked_council_item_ids) ? (r.linked_council_item_ids as string[]) : []))),
  ];

  const [partRows, fileRows, councilRows] = await Promise.all([
    meetingIds.length > 0
      ? query<{
          meeting_id: string;
          member_id: string;
          display_name: string;
          role: string;
          rsvp_status: MeetingRsvpStatus;
          decline_reason: string;
          responded_at: Date | null;
        }>(
          `SELECT mp.meeting_id, mp.member_id, m.display_name, m.role,
                  mp.rsvp_status, mp.decline_reason, mp.responded_at
           FROM meeting_participants mp
           JOIN members m ON m.id = mp.member_id
           WHERE mp.meeting_id = ANY($1::uuid[])
           ORDER BY m.display_name ASC`,
          [meetingIds],
        )
      : Promise.resolve([]),
    allAttachmentIds.length > 0
      ? query<{ id: string; original_name: string; size_bytes: string | number }>(
          `SELECT id, original_name, size_bytes FROM files WHERE id = ANY($1::uuid[]) AND state = 'ACTIVE'`,
          [allAttachmentIds],
        )
      : Promise.resolve([]),
    allCouncilIds.length > 0
      ? query<{ id: string; code: string; title: string; status: string }>(
          `SELECT id, code, title, status FROM council_items WHERE id = ANY($1::uuid[])`,
          [allCouncilIds],
        )
      : Promise.resolve([]),
  ]);

  const fileMap = new Map(fileRows.map((f) => [f.id, { id: f.id, originalName: f.original_name, sizeBytes: Number(f.size_bytes) }]));
  const councilMap = new Map(councilRows.map((c) => [c.id, c]));
  const partByMeeting = new Map<string, typeof partRows>();
  for (const p of partRows) {
    const arr = partByMeeting.get(p.meeting_id) ?? [];
    arr.push(p);
    partByMeeting.set(p.meeting_id, arr);
  }

  return rows.map((r) => {
    const parts = partByMeeting.get(r.id) ?? [];
    const myPart = parts.find((p) => p.member_id === actor.memberId) ?? null;
    const fids = Array.isArray(r.attachment_file_ids) ? (r.attachment_file_ids as string[]) : [];
    const cids = Array.isArray(r.linked_council_item_ids) ? (r.linked_council_item_ids as string[]) : [];

    return {
      id: r.id,
      code: r.code,
      title: r.title,
      meetingType: r.meeting_type,
      teamId: r.team_id,
      teamName: r.team_name,
      scheduledAt: new Date(r.scheduled_at).toISOString(),
      agenda: r.agenda,
      meetingUrl: r.meeting_url,
      attachments: fids.map((fid) => fileMap.get(fid)).filter((x): x is NonNullable<typeof x> => Boolean(x)),
      linkedCouncilItems: cids.map((cid) => councilMap.get(cid)).filter((x): x is NonNullable<typeof x> => Boolean(x)),
      status: r.status,
      minutesDueAt: new Date(r.minutes_due_at).toISOString(),
      minutesFile: r.minutes_file_id
        ? {
            id: r.minutes_file_id,
            originalName: r.minutes_file_name ?? "bien-ban-hop.pdf",
            uploadedByName: r.minutes_uploader_name,
            uploadedAt: r.minutes_uploaded_at ? new Date(r.minutes_uploaded_at).toISOString() : null,
            onTime: Boolean(r.minutes_on_time),
            archiveDocId: r.minutes_archive_doc_id,
          }
        : null,
      creatorName: r.creator_name,
      createdAt: new Date(r.created_at).toISOString(),
      myRsvp: myPart
        ? {
            status: myPart.rsvp_status,
            declineReason: myPart.decline_reason,
            respondedAt: myPart.responded_at ? new Date(myPart.responded_at).toISOString() : null,
          }
        : null,
      rsvpSummary: {
        total: parts.length,
        attending: parts.filter((p) => p.rsvp_status === "ATTENDING").length,
        declined: parts.filter((p) => p.rsvp_status === "DECLINED").length,
        pending: parts.filter((p) => p.rsvp_status === "PENDING").length,
      },
      participants: parts.map((p) => ({
        memberId: p.member_id,
        displayName: p.display_name,
        role: p.role,
        rsvpStatus: p.rsvp_status,
        declineReason: p.decline_reason,
        respondedAt: p.responded_at ? new Date(p.responded_at).toISOString() : null,
      })),
      canUploadMinutes:
        r.status === "SCHEDULED" && canUploadMeetingMinutesForType(actor.role, r.meeting_type),
      canCancel:
        r.status === "SCHEDULED" && (isBoardLeadership(actor.role) || r.created_by === actor.memberId),
    };
  });
}

export async function respondMeetingRsvp(
  actor: AuthActor,
  meetingId: string,
  input: { status: "ATTENDING" | "DECLINED"; reason?: string },
  requestId?: string,
) {
  requirePermission(actor, "meeting.view");
  const cleanReason = (input.reason ?? "").trim();
  if (input.status === "DECLINED" && cleanReason.length < 3) {
    throw new AppError(400, "REASON_REQUIRED", "Nếu không tham gia cuộc họp, vui lòng nhập rõ lý do.");
  }

  return withTransaction(async (tx) => {
    const mRes = await tx.query<{ id: string; code: string; title: string; status: MeetingStatus; created_by: string }>(
      `SELECT id, code, title, status, created_by FROM meetings WHERE id = $1`,
      [meetingId],
    );
    const meeting = mRes.rows[0];
    if (!meeting) throw new AppError(404, "MEETING_NOT_FOUND", "Không tìm thấy lịch họp.");
    if (meeting.status !== "SCHEDULED") {
      throw new AppError(409, "MEETING_CLOSED", "Cuộc họp đã hoàn thành hoặc đã hủy, không thể thay đổi xác nhận.");
    }

    const pRes = await tx.query<{ member_id: string }>(
      `SELECT member_id FROM meeting_participants WHERE meeting_id = $1 AND member_id = $2`,
      [meetingId, actor.memberId],
    );
    if (!pRes.rows[0]) {
      throw new AppError(403, "NOT_MEETING_PARTICIPANT", "Bạn không nằm trong danh sách tham dự cuộc họp này.");
    }

    await tx.query(
      `UPDATE meeting_participants
       SET rsvp_status = $1, decline_reason = $2, responded_at = now()
       WHERE meeting_id = $3 AND member_id = $4`,
      [input.status, input.status === "DECLINED" ? cleanReason : "", meetingId, actor.memberId],
    );

    if (input.status === "DECLINED" && meeting.created_by !== actor.memberId) {
      await createNotifications(
        [meeting.created_by],
        {
          eventType: "MEETING_RSVP_DECLINED",
          targetType: "MEETING",
          targetId: meetingId,
          title: `${actor.displayName} báo vắng cuộc họp ${meeting.code}`,
          message: `Lý do không tham gia "${meeting.title}": ${cleanReason}`,
          link: `/meetings?id=${meetingId}`,
        },
        tx,
      );
    }

    await writeAudit(
      {
        actorId: actor.memberId,
        action: "MEETING_RSVP_UPDATED",
        targetType: "MEETING",
        targetId: meetingId,
        safeDiff: { status: input.status, hasReason: Boolean(cleanReason) },
        requestId,
      },
      tx,
    );

    return { meetingId, status: input.status };
  });
}

/**
 * Thư ký cuộc họp (Bậc 07 cho HĐĐH / Toàn Ban, Bậc 08 cho Tổ / Toàn Ban) tải biên bản PDF để hoàn thành lịch họp.
 * Tự động lưu biên bản vào Kho tài liệu đúng khối và ghi nhận điểm KPI (nếu nộp đúng hạn).
 */
export async function uploadMeetingMinutes(
  actor: AuthActor,
  meetingId: string,
  input: { fileId: string; note?: string },
  requestId?: string,
) {
  return withTransaction(async (tx) => {
    const mRes = await tx.query<{
      id: string;
      code: string;
      title: string;
      meeting_type: MeetingType;
      team_id: string | null;
      status: MeetingStatus;
      scheduled_at: Date;
      minutes_due_at: Date;
      agenda: string;
    }>(`SELECT id, code, title, meeting_type, team_id, status, scheduled_at, minutes_due_at, agenda FROM meetings WHERE id = $1`, [
      meetingId,
    ]);
    const meeting = mRes.rows[0];
    if (!meeting) throw new AppError(404, "MEETING_NOT_FOUND", "Không tìm thấy lịch họp.");
    if (meeting.status !== "SCHEDULED") {
      throw new AppError(409, "MEETING_CLOSED", "Cuộc họp này đã hoàn thành hoặc đã hủy.");
    }

    if (!canUploadMeetingMinutesForType(actor.role, meeting.meeting_type)) {
      const expected =
        meeting.meeting_type === "COUNCIL"
          ? "Chánh Thư ký (Bậc 07)"
          : meeting.meeting_type === "TEAM"
            ? "Phó Chánh Thư ký (Bậc 08)"
            : "Chánh Thư ký (Bậc 07) hoặc Phó Chánh Thư ký (Bậc 08)";
      throw new AppError(403, "FORBIDDEN", `Chỉ ${expected} được cập nhật biên bản PDF cho loại cuộc họp này.`);
    }

    const fileRes = await tx.query<{ id: string; original_name: string; safe_mime: string; uploader_id: string }>(
      `SELECT id, original_name, safe_mime, uploader_id FROM files WHERE id = $1 AND state = 'ACTIVE'`,
      [input.fileId],
    );
    const file = fileRes.rows[0];
    if (!file) throw new AppError(404, "FILE_NOT_FOUND", "Không tìm thấy tệp biên bản đã tải lên.");
    if (file.safe_mime !== "application/pdf") {
      throw new AppError(415, "INVALID_MINUTES_TYPE", "Biên bản cuộc họp bắt buộc định dạng PDF (.pdf).");
    }

    const now = new Date();
    const onTime = now.getTime() <= new Date(meeting.minutes_due_at).getTime();

    // Tự động lưu vào Kho tài liệu đúng khối
    const archiveBlock = meeting.meeting_type === "COUNCIL" ? "COUNCIL_MINUTES" : "GENERAL_MINUTES";
    const archiveDoc = await createArchiveDocumentInTx(
      tx,
      actor.memberId,
      {
        block: archiveBlock,
        title: `Biên bản ${MEETING_TYPE_LABELS[meeting.meeting_type].name}: ${meeting.title} (${meeting.code})`,
        description: [
          `Thời gian họp: ${formatVnDateTime(meeting.scheduled_at)}.`,
          meeting.agenda ? `Nội dung chính: ${meeting.agenda}` : "",
          input.note?.trim() ? `Ghi chú thư ký: ${input.note.trim()}` : "",
        ]
          .filter(Boolean)
          .join("\n"),
        securityStamp: "NORMAL",
        sourceType: "MEETING_MINUTES",
        sourceId: meeting.id,
        fileIds: [file.id],
      },
      requestId,
    );

    await tx.query(
      `UPDATE meetings
       SET status = 'COMPLETED',
           minutes_file_id = $1,
           minutes_uploaded_by = $2,
           minutes_uploaded_at = $3,
           minutes_on_time = $4,
           minutes_archive_doc_id = $5,
           updated_at = now()
       WHERE id = $6`,
      [file.id, actor.memberId, now.toISOString(), onTime, archiveDoc.id, meetingId],
    );

    const parts = await tx.query<{ member_id: string }>(
      `SELECT member_id FROM meeting_participants WHERE meeting_id = $1`,
      [meetingId],
    );
    await createNotifications(
      parts.rows.map((p) => p.member_id).filter((id) => id !== actor.memberId),
      {
        eventType: "MEETING_MINUTES_UPLOADED",
        targetType: "MEETING",
        targetId: meetingId,
        title: `Đã cập nhật biên bản cuộc họp ${meeting.code}`,
        message: `${actor.displayName} đã nộp biên bản PDF cho cuộc họp "${meeting.title}" và tự động lưu vào Kho tài liệu (${archiveDoc.code}).`,
        link: `/meetings?id=${meetingId}`,
      },
      tx,
    );

    await writeAudit(
      {
        actorId: actor.memberId,
        action: "MEETING_MINUTES_UPLOADED",
        targetType: "MEETING",
        targetId: meetingId,
        safeDiff: { code: meeting.code, fileId: file.id, onTime, archiveDocId: archiveDoc.id },
        requestId,
      },
      tx,
    );

    return {
      meetingId,
      status: "COMPLETED" as const,
      minutesOnTime: onTime,
      archiveDocId: archiveDoc.id,
      archiveCode: archiveDoc.code,
    };
  });
}

export async function cancelMeeting(actor: AuthActor, meetingId: string, requestId?: string) {
  return withTransaction(async (tx) => {
    const mRes = await tx.query<{ id: string; code: string; title: string; status: MeetingStatus; created_by: string }>(
      `SELECT id, code, title, status, created_by FROM meetings WHERE id = $1`,
      [meetingId],
    );
    const meeting = mRes.rows[0];
    if (!meeting) throw new AppError(404, "MEETING_NOT_FOUND", "Không tìm thấy lịch họp.");
    if (meeting.status !== "SCHEDULED") {
      throw new AppError(409, "MEETING_CLOSED", "Chỉ có thể hủy lịch họp chưa hoàn thành.");
    }
    if (!isBoardLeadership(actor.role) && meeting.created_by !== actor.memberId) {
      throw new AppError(403, "FORBIDDEN", "Chỉ Ban lãnh đạo hoặc người tạo lịch mới được hủy cuộc họp.");
    }

    await tx.query(`UPDATE meetings SET status = 'CANCELLED', updated_at = now() WHERE id = $1`, [meetingId]);
    await writeAudit(
      {
        actorId: actor.memberId,
        action: "MEETING_CANCELLED",
        targetType: "MEETING",
        targetId: meetingId,
        safeDiff: { code: meeting.code },
        requestId,
      },
      tx,
    );
    return { meetingId, status: "CANCELLED" as const };
  });
}
