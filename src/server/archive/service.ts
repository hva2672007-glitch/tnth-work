import { query, queryOne, withTransaction, type DbClient } from "@/server/db";
import type { AuthActor } from "@/server/auth/session";
import { canAccessArchiveBlock, isBoardLeadership, requirePermission } from "@/server/authorization/policy";
import { writeAudit } from "@/server/audit/service";
import { AppError } from "@/server/errors";
import type { ArchiveBlock, ConfidentialityLevel } from "@/lib/constants";

export type ArchiveSourceType = "MANUAL" | "COUNCIL_ITEM" | "MEETING_MINUTES" | "MISSION";

const ALL_ARCHIVE_BLOCKS: ArchiveBlock[] = [
  "CONFIDENTIAL",
  "TOP_SECRET",
  "COUNCIL_MINUTES",
  "GENERAL_MINUTES",
];

function validateUrl(url: string): string {
  const trimmed = url.trim();
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new AppError(400, "INVALID_URL", `Đường dẫn không hợp lệ: ${trimmed}`);
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new AppError(400, "INVALID_URL_PROTOCOL", "Đường dẫn chỉ chấp nhận http:// hoặc https://");
  }
  return parsed.toString();
}

export async function generateArchiveCode(tx: DbClient): Promise<string> {
  const year = new Date().getUTCFullYear();
  const prefix = `TL-${year}-`;
  const row = await tx.query<{ code: string }>(
    `SELECT code FROM archive_documents WHERE code LIKE $1 ORDER BY code DESC LIMIT 1`,
    [`${prefix}%`],
  );
  const last = row.rows[0]?.code;
  const seq = last ? Number(last.slice(prefix.length)) + 1 : 1;
  return `${prefix}${String(seq).padStart(4, "0")}`;
}

export async function createArchiveDocumentInTx(
  tx: DbClient,
  actorId: string,
  input: {
    block: ArchiveBlock;
    title: string;
    description?: string;
    securityStamp?: ConfidentialityLevel;
    sourceType?: ArchiveSourceType;
    sourceId?: string | null;
    links?: Array<{ label: string; url: string }>;
    fileIds?: string[];
  },
  requestId?: string,
) {
  const cleanTitle = input.title.trim();
  if (cleanTitle.length < 3) {
    throw new AppError(400, "TITLE_REQUIRED", "Tên tài liệu lưu trữ tối thiểu 3 ký tự.");
  }
  const cleanLinks = (input.links ?? [])
    .filter((l) => l.url?.trim())
    .map((l) => ({
      label: l.label?.trim() || "Liên kết tài liệu",
      url: validateUrl(l.url),
    }));
  const fileIds = [...new Set((input.fileIds ?? []).filter(Boolean))];

  const code = await generateArchiveCode(tx);
  const defaultStamp: ConfidentialityLevel =
    input.securityStamp ??
    (input.block === "TOP_SECRET"
      ? "TOP_SECRET"
      : input.block === "CONFIDENTIAL"
        ? "CONFIDENTIAL"
        : "NORMAL");

  const ins = await tx.query<{ id: string; archived_at: Date }>(
    `INSERT INTO archive_documents (
       code, block, title, description, security_stamp, source_type, source_id,
       links, file_ids, created_by
     ) VALUES (
       $1, $2, $3, $4, $5, $6, $7,
       $8::jsonb, $9::jsonb, $10
     ) RETURNING id, archived_at`,
    [
      code,
      input.block,
      cleanTitle,
      (input.description ?? "").trim(),
      defaultStamp,
      input.sourceType ?? "MANUAL",
      input.sourceId ?? null,
      JSON.stringify(cleanLinks),
      JSON.stringify(fileIds),
      actorId,
    ],
  );

  await writeAudit(
    {
      actorId,
      action: "ARCHIVE_DOCUMENT_CREATED",
      targetType: "ARCHIVE_DOCUMENT",
      targetId: ins.rows[0].id,
      safeDiff: { code, block: input.block, securityStamp: defaultStamp, sourceType: input.sourceType ?? "MANUAL" },
      requestId,
    },
    tx,
  );

  return {
    id: ins.rows[0].id,
    code,
    block: input.block,
    securityStamp: defaultStamp,
    archivedAt: new Date(ins.rows[0].archived_at).toISOString(),
  };
}

export async function listArchiveDocuments(
  actor: AuthActor,
  filters?: { block?: ArchiveBlock; search?: string },
) {
  requirePermission(actor, "archive.view", {}, "Bạn không có quyền truy cập Kho tài liệu lưu trữ.");

  const allowedBlocks = ALL_ARCHIVE_BLOCKS.filter((b) => canAccessArchiveBlock(actor.role, b));
  if (allowedBlocks.length === 0) {
    throw new AppError(403, "FORBIDDEN", "Tài khoản của bạn không có quyền truy cập Kho tài liệu lưu trữ.");
  }

  if (filters?.block && !allowedBlocks.includes(filters.block)) {
    throw new AppError(403, "ARCHIVE_BLOCK_FORBIDDEN", "Bạn không có quyền truy cập khối tài liệu này.");
  }

  const targetBlocks = filters?.block ? [filters.block] : allowedBlocks;
  const params: unknown[] = [targetBlocks];
  const where: string[] = ["d.active = true", "d.block = ANY($1::text[])"];

  if (filters?.search?.trim()) {
    params.push(`%${filters.search.trim().toLowerCase()}%`);
    where.push(`(lower(d.title) LIKE $${params.length} OR lower(d.code) LIKE $${params.length} OR lower(d.description) LIKE $${params.length})`);
  }

  const rows = await query<{
    id: string;
    code: string;
    block: ArchiveBlock;
    title: string;
    description: string;
    security_stamp: ConfidentialityLevel;
    source_type: ArchiveSourceType;
    source_id: string | null;
    links: unknown;
    file_ids: unknown;
    created_by: string;
    creator_name: string;
    archived_at: Date;
  }>(
    `SELECT d.id, d.code, d.block, d.title, d.description, d.security_stamp,
            d.source_type, d.source_id, d.links, d.file_ids, d.created_by,
            m.display_name AS creator_name, d.archived_at
     FROM archive_documents d
     JOIN members m ON m.id = d.created_by
     WHERE ${where.join(" AND ")}
     ORDER BY d.archived_at DESC
     LIMIT 200`,
    params,
  );

  const allFileIds = [
    ...new Set(
      rows.flatMap((r) => (Array.isArray(r.file_ids) ? (r.file_ids as string[]) : [])),
    ),
  ];
  const fileMap = new Map<string, { id: string; originalName: string; sizeBytes: number; safeMime: string }>();
  if (allFileIds.length > 0) {
    const fRows = await query<{ id: string; original_name: string; size_bytes: string | number; safe_mime: string }>(
      `SELECT id, original_name, size_bytes, safe_mime FROM files WHERE id = ANY($1::uuid[]) AND state = 'ACTIVE'`,
      [allFileIds],
    );
    for (const f of fRows) {
      fileMap.set(f.id, {
        id: f.id,
        originalName: f.original_name,
        sizeBytes: Number(f.size_bytes),
        safeMime: f.safe_mime,
      });
    }
  }

  return {
    allowedBlocks,
    items: rows.map((r) => {
      const fids = Array.isArray(r.file_ids) ? (r.file_ids as string[]) : [];
      return {
        id: r.id,
        code: r.code,
        block: r.block,
        title: r.title,
        description: r.description,
        securityStamp: r.security_stamp,
        sourceType: r.source_type,
        sourceId: r.source_id,
        links: Array.isArray(r.links) ? (r.links as Array<{ label: string; url: string }>) : [],
        files: fids.map((fid) => fileMap.get(fid)).filter((x): x is NonNullable<typeof x> => Boolean(x)),
        createdBy: r.created_by,
        creatorName: r.creator_name,
        archivedAt: new Date(r.archived_at).toISOString(),
        canDelete: isBoardLeadership(actor.role) || r.created_by === actor.memberId,
      };
    }),
  };
}

export async function createArchiveDocument(
  actor: AuthActor,
  input: {
    block: ArchiveBlock;
    title: string;
    description?: string;
    securityStamp?: ConfidentialityLevel;
    links?: Array<{ label: string; url: string }>;
    fileIds?: string[];
  },
  requestId?: string,
) {
  requirePermission(
    actor,
    "archive.manage",
    { archiveBlock: input.block },
    "Chỉ Bậc 01.01–03.02 hoặc Chánh Thư ký (07) mới được lưu thêm tài liệu vào Kho tài liệu.",
  );
  if (!canAccessArchiveBlock(actor.role, input.block)) {
    throw new AppError(403, "ARCHIVE_BLOCK_FORBIDDEN", "Bạn không có quyền lưu tài liệu vào khối này.");
  }

  return withTransaction(async (tx) => {
    return createArchiveDocumentInTx(
      tx,
      actor.memberId,
      {
        block: input.block,
        title: input.title,
        description: input.description,
        securityStamp: input.securityStamp,
        sourceType: "MANUAL",
        links: input.links,
        fileIds: input.fileIds,
      },
      requestId,
    );
  });
}

export async function archiveCompletedMission(
  actor: AuthActor,
  missionId: string,
  options?: { block?: ArchiveBlock; note?: string },
  requestId?: string,
) {
  requirePermission(
    actor,
    "archive.manage",
    {},
    "Chỉ Bậc 01.01–03.02 hoặc Chánh Thư ký (07) được lưu trữ sản phẩm nhiệm vụ vào Kho tài liệu.",
  );

  return withTransaction(async (tx) => {
    const mRes = await tx.query<{
      id: string;
      code: string;
      title: string;
      description: string;
      status: string;
      confidentiality: ConfidentialityLevel;
    }>(`SELECT id, code, title, description, status, confidentiality FROM missions WHERE id = $1`, [missionId]);
    const mission = mRes.rows[0];
    if (!mission) throw new AppError(404, "MISSION_NOT_FOUND", "Không tìm thấy nhiệm vụ.");
    if (mission.status !== "COMPLETED") {
      throw new AppError(409, "MISSION_NOT_COMPLETED", "Chỉ lưu trữ vào Kho tài liệu các nhiệm vụ đã hoàn thành.");
    }

    const block: ArchiveBlock =
      options?.block ??
      (mission.confidentiality === "TOP_SECRET"
        ? "TOP_SECRET"
        : mission.confidentiality === "CONFIDENTIAL"
          ? "CONFIDENTIAL"
          : "GENERAL_MINUTES");

    if (!canAccessArchiveBlock(actor.role, block)) {
      throw new AppError(403, "ARCHIVE_BLOCK_FORBIDDEN", "Bạn không có quyền lưu trữ vào khối tài liệu này.");
    }

    // Gom toàn bộ tệp & link từ các phiên bản sản phẩm đã nghiệm thu (APPROVED) của mission
    const approvedVers = await tx.query<{ id: string; links: unknown }>(
      `SELECT sv.id, sv.links
       FROM submission_versions sv
       JOIN submissions s ON s.id = sv.submission_id
       JOIN tasks t ON t.id = s.task_id
       WHERE t.mission_id = $1 AND sv.state = 'APPROVED'`,
      [missionId],
    );
    const verIds = approvedVers.rows.map((v) => v.id);
    const links: Array<{ label: string; url: string }> = [];
    for (const v of approvedVers.rows) {
      if (Array.isArray(v.links)) {
        for (const l of v.links as Array<{ label?: string; url?: string }>) {
          if (l.url) links.push({ label: l.label || "Sản phẩm nhiệm vụ", url: l.url });
        }
      }
    }
    const pubLinks = await tx.query<{ url: string; title: string }>(
      `SELECT pl.url, pl.title
       FROM publication_links pl
       JOIN mission_publication_requirements r ON r.id = pl.requirement_id
       WHERE r.mission_id = $1 AND pl.active = true`,
      [missionId],
    );
    for (const pl of pubLinks.rows) {
      links.push({ label: pl.title || "Link đăng tải", url: pl.url });
    }

    const fileIds: string[] = [];
    if (verIds.length > 0) {
      const fRows = await tx.query<{ file_id: string }>(
        `SELECT DISTINCT file_id FROM file_links WHERE submission_version_id = ANY($1::uuid[])`,
        [verIds],
      );
      fileIds.push(...fRows.rows.map((r) => r.file_id));
    }

    const descParts = [
      `Lưu trữ lâu dài từ nhiệm vụ ${mission.code}.`,
      mission.description,
      options?.note?.trim() ? `Ghi chú lưu trữ: ${options.note.trim()}` : "",
    ].filter(Boolean);

    return createArchiveDocumentInTx(
      tx,
      actor.memberId,
      {
        block,
        title: `[${mission.code}] ${mission.title}`,
        description: descParts.join("\n"),
        securityStamp: mission.confidentiality,
        sourceType: "MISSION",
        sourceId: mission.id,
        links,
        fileIds,
      },
      requestId,
    );
  });
}

export async function removeArchiveDocument(actor: AuthActor, docId: string, requestId?: string) {
  const existing = await queryOne<{ id: string; code: string; created_by: string; block: ArchiveBlock }>(
    `SELECT id, code, created_by, block FROM archive_documents WHERE id = $1 AND active = true`,
    [docId],
  );
  if (!existing) throw new AppError(404, "ARCHIVE_NOT_FOUND", "Không tìm thấy tài liệu lưu trữ.");
  if (!isBoardLeadership(actor.role) && existing.created_by !== actor.memberId) {
    throw new AppError(403, "FORBIDDEN", "Chỉ Ban lãnh đạo (01–02) hoặc người lưu tài liệu mới được gỡ khỏi kho.");
  }

  await query(`UPDATE archive_documents SET active = false, updated_at = now() WHERE id = $1`, [docId]);
  await writeAudit({
    actorId: actor.memberId,
    action: "ARCHIVE_DOCUMENT_REMOVED",
    targetType: "ARCHIVE_DOCUMENT",
    targetId: docId,
    safeDiff: { code: existing.code, block: existing.block },
    requestId,
  });
  return { id: docId, removed: true };
}
