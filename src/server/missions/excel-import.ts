import ExcelJS from "exceljs";
import { query, withTransaction } from "@/server/db";
import type { AuthActor } from "@/server/auth/session";
import { isBoardLeadership, requirePermission } from "@/server/authorization/policy";
import { writeActivity, writeAudit } from "@/server/audit/service";
import { AppError } from "@/server/errors";
import type { ConfidentialityLevel, ImportanceLevel, MissionStatus, TaskStatus } from "@/lib/constants";

function normalizeText(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/đ/g, "d")
    .replace(/\s+/g, " ");
}

function cellToString(val: unknown): string {
  if (val === null || val === undefined) return "";
  if (val instanceof Date) return val.toISOString();
  if (typeof val === "object" && val !== null) {
    const obj = val as { text?: string; result?: unknown; richText?: Array<{ text: string }>; hyperlink?: string };
    if (obj.hyperlink && obj.text) return obj.hyperlink;
    if (typeof obj.text === "string") return obj.text.trim();
    if (Array.isArray(obj.richText)) return obj.richText.map((r) => r.text).join("").trim();
    if (obj.result !== undefined) return String(obj.result).trim();
  }
  return String(val).trim();
}

function parseVnDeadlineCell(val: unknown): Date {
  if (val instanceof Date && !Number.isNaN(val.getTime())) {
    // Ô chỉ nhập ngày trong Excel thường được parse thành 00:00:00Z -> giữ nguyên ngày ở cuối ngày giờ Việt Nam
    if (val.getUTCHours() === 0 && val.getUTCMinutes() === 0 && val.getUTCSeconds() === 0) {
      const yyyy = val.getUTCFullYear();
      const mm = String(val.getUTCMonth() + 1).padStart(2, "0");
      const dd = String(val.getUTCDate()).padStart(2, "0");
      const vnEndOfDay = new Date(`${yyyy}-${mm}-${dd}T23:59:00+07:00`);
      if (!Number.isNaN(vnEndOfDay.getTime())) return vnEndOfDay;
    }
    return val;
  }
  const s = cellToString(val);
  if (!s) {
    const d = new Date();
    d.setHours(23, 59, 0, 0);
    return d;
  }
  // DD/MM/YYYY HH:mm hoặc DD/MM/YYYY
  const vnMatch = s.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})(?:\s+(\d{1,2}):(\d{2}))?$/);
  if (vnMatch) {
    const [, dd, mm, yyyy, hh = "23", min = "59"] = vnMatch;
    const iso = `${yyyy}-${mm.padStart(2, "0")}-${dd.padStart(2, "0")}T${hh.padStart(2, "0")}:${min.padStart(2, "0")}:00+07:00`;
    const parsed = new Date(iso);
    if (!Number.isNaN(parsed.getTime())) return parsed;
  }
  // YYYY-MM-DD hoặc ISO
  const isoMatch = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})(?:[T\s](\d{1,2}):(\d{2}))?/);
  if (isoMatch) {
    const [, yyyy, mm, dd, hh = "23", min = "59"] = isoMatch;
    const parsed = new Date(`${yyyy}-${mm.padStart(2, "0")}-${dd.padStart(2, "0")}T${hh.padStart(2, "0")}:${min.padStart(2, "0")}:00+07:00`);
    if (!Number.isNaN(parsed.getTime())) return parsed;
  }
  const fallback = new Date(s);
  if (!Number.isNaN(fallback.getTime())) return fallback;
  const d = new Date();
  d.setHours(23, 59, 0, 0);
  return d;
}

function parseMissionStatus(raw: string): MissionStatus {
  const n = normalizeText(raw);
  if (!n || n.includes("hoan thanh") || n === "completed") return "COMPLETED";
  if (n.includes("nhap") || n === "draft") return "DRAFT";
  if (n.includes("dang tai") || n === "awaiting_publication") return "AWAITING_PUBLICATION";
  if (n.includes("nghiem thu") || n === "awaiting_review") return "AWAITING_REVIEW";
  if (n.includes("dang thuc hien") || n === "in_progress") return "IN_PROGRESS";
  if (n.includes("da giao") || n === "assigned") return "ASSIGNED";
  if (n.includes("hoan") || n === "on_hold") return "ON_HOLD";
  if (n.includes("huy") || n === "cancelled") return "CANCELLED";
  return "COMPLETED";
}

function parseImportance(raw: string): ImportanceLevel {
  const n = normalizeText(raw);
  return n.includes("trong tam") || n === "key" ? "KEY" : "NORMAL";
}

function parseConfidentiality(raw: string): ConfidentialityLevel {
  const n = normalizeText(raw);
  if (n.includes("tuyet mat") || n === "top_secret") return "TOP_SECRET";
  if (n.includes("mat") || n === "confidential") return "CONFIDENTIAL";
  return "NORMAL";
}

function parseValidHttpUrls(raw: string): Array<{ label: string; url: string }> {
  if (!raw.trim()) return [];
  const parts = raw
    .split(/[\n,;]+/)
    .map((p) => p.trim())
    .filter(Boolean);
  const out: Array<{ label: string; url: string }> = [];
  for (const p of parts) {
    try {
      const parsed = new URL(p);
      if (parsed.protocol === "http:" || parsed.protocol === "https:") {
        out.push({ label: `Tài liệu / Link sản phẩm #${out.length + 1}`, url: parsed.toString() });
      }
    } catch {
      // Bỏ qua text không phải URL hợp lệ
    }
  }
  return out;
}

/** Tạo file Excel mẫu chuẩn (.xlsx) để nạp dữ liệu nhiệm vụ cũ */
export async function generateImportTemplateWorkbook(): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  wb.creator = "Ban Biên tập TNTH";
  wb.created = new Date();

  const sheet = wb.addWorksheet("Nap_nhiem_vu");
  sheet.columns = [
    { header: "Khối nhiệm vụ", key: "groupName", width: 28 },
    { header: "Tên nhiệm vụ *", key: "title", width: 42 },
    { header: "Mô tả yêu cầu", key: "description", width: 44 },
    { header: "Tổ phụ trách", key: "teams", width: 30 },
    { header: "Người chủ trì", key: "owner", width: 24 },
    { header: "Người thực hiện", key: "assignees", width: 28 },
    { header: "Deadline (DD/MM/YYYY HH:mm)", key: "deadline", width: 24 },
    { header: "Trạng thái", key: "status", width: 20 },
    { header: "Độ quan trọng", key: "importance", width: 16 },
    { header: "Độ mật", key: "confidentiality", width: 16 },
    { header: "Link sản phẩm / đăng tải", key: "links", width: 38 },
  ];

  const headerRow = sheet.getRow(1);
  headerRow.font = { bold: true, color: { argb: "FFFFFFFF" }, size: 11 };
  headerRow.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF1D4ED8" } };
  headerRow.alignment = { vertical: "middle", horizontal: "center", wrapText: true };
  headerRow.height = 28;

  sheet.addRow({
    groupName: "Nhiệm vụ lẻ",
    title: "Bộ ảnh truyền thông ngày 26/03 năm 2026",
    description: "Biên tập nội dung và thiết kế bộ 05 ảnh chúc mừng ngày thành lập Đoàn",
    teams: "Tổ Xây dựng Nội dung, Tổ Media",
    owner: "",
    assignees: "",
    deadline: "26/03/2026 18:00",
    status: "Hoàn thành",
    importance: "Trọng tâm",
    confidentiality: "Thông thường",
    links: "https://facebook.com/example-post",
  });
  sheet.addRow({
    groupName: "Chiến dịch Học sinh 3 tốt",
    title: "Tổng hợp gương mặt tiêu biểu Học sinh 3 tốt",
    description: "Viết bài chân dung nhân vật tiêu biểu cấp Trung ương",
    teams: "Tổ Xây dựng Nội dung",
    owner: "",
    assignees: "",
    deadline: "15/05/2026 20:00",
    status: "Đang thực hiện",
    importance: "Thông thường",
    confidentiality: "Thông thường",
    links: "",
  });

  const guide = wb.addWorksheet("Huong_dan");
  guide.columns = [
    { header: "Cột", key: "col", width: 28 },
    { header: "Giải thích & Giá trị hợp lệ", key: "desc", width: 80 },
  ];
  guide.getRow(1).font = { bold: true };
  guide.addRows([
    { col: "Khối nhiệm vụ", desc: "Nhập tên khối có sẵn hoặc tên khối mới (hệ thống tự tạo nếu chưa có). Để trống sẽ vào 'Nhiệm vụ lẻ'." },
    { col: "Tên nhiệm vụ *", desc: "Bắt buộc, tối thiểu 3 ký tự." },
    { col: "Mô tả yêu cầu", desc: "Nếu để trống hệ thống tự lấy theo Tên nhiệm vụ." },
    { col: "Tổ phụ trách", desc: "Tên hoặc mã tổ (có thể nhập nhiều tổ phân cách bằng dấu phẩy ','). Nếu trống dùng tổ đầu tiên." },
    { col: "Người chủ trì", desc: "Họ tên, username hoặc mã TV (BBT-xxx). Nếu trống lấy người đang thực hiện nhập Excel." },
    { col: "Người thực hiện", desc: "Tùy chọn: Họ tên, username hoặc mã TV (nhiều người cách nhau bằng dấu phẩy ',')." },
    { col: "Deadline", desc: "Định dạng DD/MM/YYYY HH:mm hoặc YYYY-MM-DD (giờ Việt Nam)." },
    { col: "Trạng thái", desc: "Hoàn thành (mặc định cho dữ liệu cũ) | Đang thực hiện | Đã giao | Chờ đăng tải | Nháp." },
    { col: "Độ quan trọng", desc: "Thông thường | Trọng tâm." },
    { col: "Độ mật", desc: "Thông thường | Mật | Tuyệt mật." },
    { col: "Link sản phẩm / đăng tải", desc: "URL hợp lệ bắt đầu bằng https:// (nhiều link cách nhau bằng dấu phẩy hoặc xuống dòng)." },
  ]);

  const rawBuf = await wb.xlsx.writeBuffer();
  return Buffer.from(rawBuf);
}

export interface ExcelImportRowPreview {
  rowNumber: number;
  groupName: string;
  title: string;
  teams: string[];
  ownerName: string;
  assigneeNames: string[];
  deadline: string;
  status: MissionStatus;
  importance: ImportanceLevel;
  confidentiality: ConfidentialityLevel;
  linkCount: number;
  warning?: string;
}

/** Đọc & nạp hàng loạt nhiệm vụ cũ từ file Excel (.xlsx), hỗ trợ dryRun=true để xem trước */
export async function importMissionsFromExcel(
  actor: AuthActor,
  buffer: Buffer,
  options?: { dryRun?: boolean; requestId?: string },
) {
  requirePermission(actor, "mission.create", {}, "Bạn không có quyền nhập nhiệm vụ.");
  if (!isBoardLeadership(actor.role)) {
    throw new AppError(403, "FORBIDDEN", "Chỉ Ban lãnh đạo (Bậc 01.01–02.02) được phép nạp hàng loạt dữ liệu nhiệm vụ từ Excel.");
  }

  const wb = new ExcelJS.Workbook();
  try {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    await wb.xlsx.load(buffer as any);
  } catch {
    throw new AppError(400, "INVALID_EXCEL", "Không đọc được tệp Excel. Vui lòng dùng đúng định dạng .xlsx theo file mẫu.");
  }

  const sheet = wb.worksheets[0];
  if (!sheet) {
    throw new AppError(400, "EMPTY_EXCEL", "Tệp Excel không có trang tính (sheet) nào.");
  }

  const [existingGroups, existingTeams, existingMembers] = await Promise.all([
    query<{ id: string; code: string; name: string }>(`SELECT id, code, name FROM task_groups WHERE active = true`),
    query<{ id: string; code: string; name: string }>(`SELECT id, code, name FROM teams WHERE active = true ORDER BY sort_order ASC, name ASC`),
    query<{ id: string; member_code: string; username: string; display_name: string }>(
      `SELECT id, member_code, username, display_name FROM members WHERE access_enabled = true AND archived_at IS NULL AND role <> 'OBSERVER'`,
    ),
  ]);

  if (existingTeams.length === 0) {
    throw new AppError(400, "NO_TEAMS", "Hệ thống chưa có Tổ chuyên môn nào đang hoạt động.");
  }

  const matchTeam = (token: string) => {
    const n = normalizeText(token);
    if (!n) return null;
    return (
      existingTeams.find((t) => normalizeText(t.code) === n || normalizeText(t.name) === n) ??
      existingTeams.find((t) => normalizeText(t.name).includes(n) || n.includes(normalizeText(t.name).replace(/^to /, ""))) ??
      null
    );
  };

  const matchMember = (token: string) => {
    const n = normalizeText(token);
    if (!n) return null;
    return (
      existingMembers.find(
        (m) =>
          normalizeText(m.member_code) === n ||
          normalizeText(m.username) === n ||
          normalizeText(m.display_name) === n,
      ) ??
      existingMembers.find((m) => normalizeText(m.display_name).includes(n)) ??
      null
    );
  };

  const parsedRows: Array<{
    rowNumber: number;
    groupName: string;
    title: string;
    description: string;
    teamObjs: Array<{ id: string; name: string }>;
    ownerId: string;
    ownerName: string;
    assigneeObjs: Array<{ id: string; displayName: string }>;
    deadline: Date;
    status: MissionStatus;
    importance: ImportanceLevel;
    confidentiality: ConfidentialityLevel;
    refs: Array<{ label: string; url: string }>;
    warning?: string;
  }> = [];
  const errors: Array<{ rowNumber: number; message: string }> = [];

  const maxRow = Math.min(sheet.rowCount, 301);
  for (let r = 2; r <= maxRow; r++) {
    const row = sheet.getRow(r);
    const groupNameRaw = cellToString(row.getCell(1).value);
    const titleRaw = cellToString(row.getCell(2).value);
    const descRaw = cellToString(row.getCell(3).value);
    const teamsRaw = cellToString(row.getCell(4).value);
    const ownerRaw = cellToString(row.getCell(5).value);
    const assigneesRaw = cellToString(row.getCell(6).value);
    const deadlineVal = row.getCell(7).value;
    const statusRaw = cellToString(row.getCell(8).value);
    const importanceRaw = cellToString(row.getCell(9).value);
    const confidentialityRaw = cellToString(row.getCell(10).value);
    const linksRaw = cellToString(row.getCell(11).value);

    // Bỏ qua dòng hoàn toàn trống
    if (!groupNameRaw && !titleRaw && !descRaw && !teamsRaw) continue;

    if (titleRaw.length < 3) {
      errors.push({ rowNumber: r, message: "Tên nhiệm vụ trống hoặc dưới 3 ký tự." });
      continue;
    }

    const warnings: string[] = [];
    const teamTokens = teamsRaw
      .split(/[,;]+/)
      .map((t) => t.trim())
      .filter(Boolean);
    const matchedTeams: Array<{ id: string; name: string }> = [];
    for (const tk of teamTokens) {
      const m = matchTeam(tk);
      if (m) {
        if (!matchedTeams.some((x) => x.id === m.id)) matchedTeams.push({ id: m.id, name: m.name });
      } else {
        warnings.push(`Không khớp tổ "${tk}"`);
      }
    }
    if (matchedTeams.length === 0) {
      matchedTeams.push({ id: existingTeams[0].id, name: existingTeams[0].name });
      if (teamTokens.length > 0) warnings.push(`Dùng mặc định ${existingTeams[0].name}`);
    }

    let ownerId = actor.memberId;
    let ownerName = actor.displayName;
    if (ownerRaw) {
      const om = matchMember(ownerRaw);
      if (om) {
        ownerId = om.id;
        ownerName = om.display_name;
      } else {
        warnings.push(`Không khớp chủ trì "${ownerRaw}", dùng ${actor.displayName}`);
      }
    }

    const assigneeObjs: Array<{ id: string; displayName: string }> = [];
    if (assigneesRaw) {
      for (const tk of assigneesRaw.split(/[,;]+/).map((s) => s.trim()).filter(Boolean)) {
        const am = matchMember(tk);
        if (am) {
          if (!assigneeObjs.some((x) => x.id === am.id)) assigneeObjs.push({ id: am.id, displayName: am.display_name });
        } else {
          warnings.push(`Không khớp người thực hiện "${tk}"`);
        }
      }
    }

    parsedRows.push({
      rowNumber: r,
      groupName: groupNameRaw || "Nhiệm vụ lẻ",
      title: titleRaw.slice(0, 240),
      description: (descRaw || titleRaw).slice(0, 8000),
      teamObjs: matchedTeams,
      ownerId,
      ownerName,
      assigneeObjs,
      deadline: parseVnDeadlineCell(deadlineVal),
      status: parseMissionStatus(statusRaw),
      importance: parseImportance(importanceRaw),
      confidentiality: parseConfidentiality(confidentialityRaw),
      refs: parseValidHttpUrls(linksRaw),
      warning: warnings.length > 0 ? warnings.join("; ") : undefined,
    });
  }

  if (parsedRows.length === 0) {
    throw new AppError(400, "NO_VALID_ROWS", "Không có dòng nhiệm vụ hợp lệ nào để nhập từ tệp Excel.");
  }

  const groupMapByNorm = new Map(existingGroups.map((g) => [normalizeText(g.name), g]));
  const newGroupNames = [
    ...new Set(
      parsedRows
        .map((r) => r.groupName)
        .filter((name) => !groupMapByNorm.has(normalizeText(name))),
    ),
  ];

  const preview: ExcelImportRowPreview[] = parsedRows.map((r) => ({
    rowNumber: r.rowNumber,
    groupName: r.groupName,
    title: r.title,
    teams: r.teamObjs.map((t) => t.name),
    ownerName: r.ownerName,
    assigneeNames: r.assigneeObjs.map((a) => a.displayName),
    deadline: r.deadline.toISOString(),
    status: r.status,
    importance: r.importance,
    confidentiality: r.confidentiality,
    linkCount: r.refs.length,
    warning: r.warning,
  }));

  if (options?.dryRun) {
    return {
      dryRun: true as const,
      validCount: parsedRows.length,
      errorCount: errors.length,
      newGroupNames,
      errors,
      preview,
    };
  }

  return withTransaction(async (tx) => {
    // 1. Tạo các khối nhiệm vụ mới chưa tồn tại
    const groupIdByNorm = new Map<string, string>(existingGroups.map((g) => [normalizeText(g.name), g.id]));
    let groupsCreated = 0;
    for (const gName of newGroupNames) {
      const norm = normalizeText(gName);
      if (groupIdByNorm.has(norm)) continue;
      const slug = gName
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .replace(/đ/gi, "d")
        .replace(/[^a-zA-Z0-9]+/g, "_")
        .replace(/^_+|_+$/g, "")
        .toUpperCase()
        .slice(0, 26);
      const code = `${slug || "KHOI"}_${Date.now().toString(36).slice(-4).toUpperCase()}_${groupsCreated + 1}`;
      const ins = await tx.query<{ id: string }>(
        `INSERT INTO task_groups (code, name, sort_order) VALUES ($1, $2, 10) RETURNING id`,
        [code, gName],
      );
      groupIdByNorm.set(norm, ins.rows[0].id);
      groupsCreated++;
    }

    // 2. Lấy số thứ tự mã nhiệm vụ hiện tại để sinh liên tục
    const year = new Date().getUTCFullYear();
    const prefix = `NV-${year}-`;
    const lastRow = await tx.query<{ code: string }>(
      `SELECT code FROM missions WHERE code LIKE $1 ORDER BY code DESC LIMIT 1`,
      [`${prefix}%`],
    );
    let seq = lastRow.rows[0]?.code ? Number(lastRow.rows[0].code.slice(prefix.length)) : 0;

    const createdMissionIds: string[] = [];

    for (const item of parsedRows) {
      seq++;
      const mCode = `${prefix}${String(seq).padStart(4, "0")}`;
      const groupId = groupIdByNorm.get(normalizeText(item.groupName))!;
      const isCompleted = item.status === "COMPLETED";
      const isDraft = item.status === "DRAFT";
      const dueIso = item.deadline.toISOString();

      const mIns = await tx.query<{ id: string }>(
        `INSERT INTO missions (
           code, group_id, title, description, expected_outcome, refs, directive_authorities, confidentiality,
           owner_id, creator_id, status, importance, urgency, deadline_original, deadline_current,
           starts_at, assigned_at, completed_at, completion_mode
         ) VALUES (
           $1, $2, $3, $4, '', $5::jsonb, '[]'::jsonb, $6,
           $7, $8, $9, $10, 'NORMAL', $11, $11,
           now(), $12, $13, 'TASKS_ONLY'
         ) RETURNING id`,
        [
          mCode,
          groupId,
          item.title,
          item.description,
          JSON.stringify(item.refs),
          item.confidentiality,
          item.ownerId,
          actor.memberId,
          item.status,
          item.importance,
          dueIso,
          isDraft ? null : dueIso,
          isCompleted ? dueIso : null,
        ],
      );
      const missionId = mIns.rows[0].id;
      createdMissionIds.push(missionId);

      for (const tm of item.teamObjs) {
        await tx.query(
          `INSERT INTO mission_teams (mission_id, team_id) VALUES ($1, $2) ON CONFLICT DO NOTHING`,
          [missionId, tm.id],
        );
      }

      const isTaskDone = isCompleted || item.status === "AWAITING_PUBLICATION";
      const taskStatus: TaskStatus = isTaskDone
        ? "COMPLETED"
        : isDraft
          ? "DRAFT"
          : item.status === "AWAITING_REVIEW"
            ? "SUBMITTED"
            : item.status === "CANCELLED"
              ? "CANCELLED"
              : item.status === "ON_HOLD"
                ? "ON_HOLD"
                : item.status === "IN_PROGRESS"
                  ? "IN_PROGRESS"
                  : "ASSIGNED";

      for (let tIdx = 0; tIdx < item.teamObjs.length; tIdx++) {
        const tm = item.teamObjs[tIdx];
        const taskCode = `${mCode}-T${tIdx + 1}`;
        const taskTitle = item.teamObjs.length === 1 ? item.title : `${item.title} — ${tm.name}`;

        const tIns = await tx.query<{ id: string }>(
          `INSERT INTO tasks (
             mission_id, code, title, description, deliverable, requires_artifact,
             owner_team_id, owner_id, sort_order, submission_mode, required,
             weight, urgency, importance, deadline_original, deadline_current, status, completed_at
           ) VALUES (
             $1, $2, $3, '', '', true,
             $4, $5, $6, 'INDIVIDUAL', true,
             1, 'NORMAL', $7, $8, $8, $9, $10
           ) RETURNING id`,
          [
            missionId,
            taskCode,
            taskTitle.slice(0, 200),
            tm.id,
            item.ownerId,
            tIdx + 1,
            item.importance,
            dueIso,
            taskStatus,
            isTaskDone ? dueIso : null,
          ],
        );
        const taskId = tIns.rows[0].id;

        if (item.assigneeObjs.length > 0 && tIdx === 0) {
          for (const asg of item.assigneeObjs) {
            await tx.query(
              `INSERT INTO task_assignments (
                 task_id, member_id, assigned_by, status, original_deadline, evaluation_deadline,
                 effective_submitted_at, reviewed_at, weight
               ) VALUES ($1, $2, $3, $4, $5, $5, $6, $6, 1)`,
              [
                taskId,
                asg.id,
                actor.memberId,
                isTaskDone ? "COMPLETED" : "PENDING",
                dueIso,
                isTaskDone ? dueIso : null,
              ],
            );
          }
        }
      }

      await writeActivity(
        {
          missionId,
          actorId: actor.memberId,
          action: "MISSION_IMPORTED_EXCEL",
          summary: `${actor.displayName} đã nạp nhiệm vụ ${mCode} từ tệp Excel.`,
        },
        tx,
      );
    }

    await writeAudit(
      {
        actorId: actor.memberId,
        action: "MISSIONS_EXCEL_IMPORTED",
        targetType: "MISSION",
        targetId: createdMissionIds[0] ?? null,
        safeDiff: { createdCount: createdMissionIds.length, groupsCreated, errorCount: errors.length },
        requestId: options?.requestId,
      },
      tx,
    );

    return {
      dryRun: false as const,
      createdCount: createdMissionIds.length,
      groupsCreated,
      errorCount: errors.length,
      errors,
    };
  });
}
