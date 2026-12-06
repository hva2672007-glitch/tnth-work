export type MemberRole =
  | "HEAD"
  | "ACTING_HEAD"
  | "DEPUTY_INSPECTOR"
  | "DEPUTY"
  | "TEAM_LEAD"
  | "TEAM_DEPUTY"
  | "MEMBER"
  | "COLLABORATOR"
  | "OBSERVER"
  | "CHIEF_SECRETARY"
  | "DEPUTY_SECRETARY";

export type ArchiveBlock = "CONFIDENTIAL" | "TOP_SECRET" | "COUNCIL_MINUTES" | "GENERAL_MINUTES";
export type MeetingType = "COUNCIL" | "TEAM" | "ALL_HANDS";
export type MeetingStatus = "SCHEDULED" | "COMPLETED" | "CANCELLED";
export type MeetingRsvpStatus = "PENDING" | "ATTENDING" | "DECLINED";
export type ChatReactionType = "HEART" | "LIKE" | "HAHA" | "SAD" | "ANGRY";

export type ActivityStatus = "ACTIVE" | "ON_LEAVE" | "INACTIVE";
export type TeamTitle = "MEMBER" | "LEADER" | "DEPUTY_LEADER";

export type UrgencyLevel = "FLASH" | "VERY_URGENT" | "URGENT" | "NORMAL";
export type ImportanceLevel = "KEY" | "NORMAL";
export type ConfidentialityLevel = "NORMAL" | "CONFIDENTIAL" | "TOP_SECRET";
export type CompletionMode = "TASKS_ONLY" | "TASKS_AND_PUBLICATIONS" | "PUBLICATIONS_ONLY";
export type SubmissionMode = "INDIVIDUAL" | "SHARED";

export type MissionStatus =
  | "DRAFT"
  | "ASSIGNED"
  | "IN_PROGRESS"
  | "AWAITING_REVIEW"
  | "AWAITING_PUBLICATION"
  | "COMPLETED"
  | "ON_HOLD"
  | "CANCELLED";

export type TaskStatus =
  | "DRAFT"
  | "ASSIGNED"
  | "IN_PROGRESS"
  | "SUBMITTED"
  | "REVISION_REQUIRED"
  | "COMPLETED"
  | "ON_HOLD"
  | "CANCELLED";

export type AssignmentStatus =
  | "PENDING"
  | "ACCEPTED"
  | "DECLINED"
  | "SUBMITTED"
  | "REVISION_REQUIRED"
  | "COMPLETED"
  | "TRANSFERRED"
  | "CANCELLED";

export type ApprovalType = "REGULATION_AMENDMENT" | "ROLE_PROMOTION_HEAD";
export type ApprovalStatus = "PENDING" | "READY_TO_APPLY" | "APPLIED" | "REJECTED" | "CANCELLED" | "STALE";

export type CouncilItemType = "PERSONNEL_DOSSIER" | "GENERAL_DOCUMENT";
export type CouncilItemStatus = "OPEN_FOR_OPINION" | "RED_ALERT" | "AWAITING_MEETING" | "COMPLETED";
export type CouncilOpinionChoice = "AGREE" | "DISAGREE" | "OTHER" | "COMMENT";

export type InitiativeKind = "IDEA" | "INITIATIVE" | "PRODUCT";
export type GraphicCategory = "LOGO" | "FRAME" | "TEMPLATE" | "BRAND_GUIDELINE" | "FONT" | "ICON" | "OTHER";

export const ROLE_LABELS: Record<MemberRole, { code: string; name: string; full: string }> = {
  HEAD: {
    code: "Bậc 01.01",
    name: "Trưởng Ban Biên tập",
    full: "Bậc 01.01 — Trưởng Ban Biên tập",
  },
  ACTING_HEAD: {
    code: "Bậc 01.02",
    name: "Quyền Trưởng Ban Biên tập",
    full: "Bậc 01.02 — Quyền Trưởng Ban Biên tập",
  },
  DEPUTY_INSPECTOR: {
    code: "Bậc 02.01",
    name: "Phó Trưởng Ban kiêm Tổ trưởng Tổ Thẩm tra - Giám sát",
    full: "Bậc 02.01 — Phó Trưởng Ban kiêm Tổ trưởng Tổ Thẩm tra - Giám sát",
  },
  DEPUTY: {
    code: "Bậc 02.02",
    name: "Phó Trưởng Ban Biên tập",
    full: "Bậc 02.02 — Phó Trưởng Ban Biên tập",
  },
  TEAM_LEAD: {
    code: "Bậc 03.01",
    name: "Tổ trưởng Tổ chuyên môn",
    full: "Bậc 03.01 — Tổ trưởng Tổ chuyên môn",
  },
  TEAM_DEPUTY: {
    code: "Bậc 03.02",
    name: "Tổ phó Tổ chuyên môn",
    full: "Bậc 03.02 — Tổ phó Tổ chuyên môn",
  },
  MEMBER: {
    code: "Bậc 04",
    name: "Thành viên",
    full: "Bậc 04 — Thành viên",
  },
  COLLABORATOR: {
    code: "Bậc 05",
    name: "Cộng tác viên",
    full: "Bậc 05 — Cộng tác viên",
  },
  OBSERVER: {
    code: "Bậc 06",
    name: "Chuyên viên Trung ương Đoàn",
    full: "Bậc 06 — Chuyên viên Trung ương Đoàn",
  },
  CHIEF_SECRETARY: {
    code: "Bậc 07",
    name: "Chánh Thư ký",
    full: "Bậc 07 — Chánh Thư ký",
  },
  DEPUTY_SECRETARY: {
    code: "Bậc 08",
    name: "Phó Chánh Thư ký",
    full: "Bậc 08 — Phó Chánh Thư ký",
  },
};

export const ROLE_SORT_ORDER: Record<MemberRole, number> = {
  HEAD: 1,
  ACTING_HEAD: 2,
  DEPUTY_INSPECTOR: 3,
  DEPUTY: 4,
  TEAM_LEAD: 5,
  TEAM_DEPUTY: 6,
  MEMBER: 7,
  COLLABORATOR: 8,
  OBSERVER: 9,
  CHIEF_SECRETARY: 10,
  DEPUTY_SECRETARY: 11,
};

/**
 * Các cấp bậc cấp Ban / Ngoại lệ / Thư ký không bắt buộc thuộc Tổ chuyên môn:
 * - 01.01 (HEAD), 01.02 (ACTING_HEAD), 02.02 (DEPUTY), 06 (OBSERVER), 07 (CHIEF_SECRETARY), 08 (DEPUTY_SECRETARY)
 */
export const OPTIONAL_TEAM_ROLES: MemberRole[] = [
  "HEAD",
  "ACTING_HEAD",
  "DEPUTY",
  "OBSERVER",
  "CHIEF_SECRETARY",
  "DEPUTY_SECRETARY",
];

export const ARCHIVE_BLOCK_LABELS: Record<ArchiveBlock, { name: string; description: string; accessHint: string }> = {
  CONFIDENTIAL: {
    name: "Khối tài liệu mật",
    description: "Báo cáo ghi nhận dư luận xã hội về trường hợp cụ thể; sản phẩm từ nhiệm vụ Mật được chấp thuận lưu trữ lâu dài.",
    accessHint: "Bậc 01.01 – 03.02, Bậc 07",
  },
  TOP_SECRET: {
    name: "Khối tài liệu tuyệt mật",
    description: "Báo cáo dư luận xã hội về cán bộ Đoàn khu vực Trường học; hồ sơ nhận xét, đánh giá nhân sự; sản phẩm từ nhiệm vụ Tuyệt mật.",
    accessHint: "Bậc 01.01 – 03.02, Bậc 07",
  },
  COUNCIL_MINUTES: {
    name: "Khối biên bản họp Hội đồng điều hành",
    description: "Biên bản cuộc họp và hồ sơ về các tài liệu của Hội đồng điều hành được thông qua trong các buổi họp.",
    accessHint: "Bậc 01.01 – 03.02, Bậc 07",
  },
  GENERAL_MINUTES: {
    name: "Khối biên bản họp Tổ chuyên môn & toàn thể Ban",
    description: "Biên bản cuộc họp các tổ chuyên môn, họp toàn thể Ban Biên tập và tài liệu liên quan.",
    accessHint: "Bậc 01.01 – 05, Bậc 07, Bậc 08",
  },
};

export const MEETING_TYPE_LABELS: Record<MeetingType, { name: string; participantsHint: string; secretaryHint: string }> = {
  COUNCIL: {
    name: "Họp Hội đồng điều hành",
    participantsHint: "Bậc 01.01 – 03.02 và Bậc 07 (Chánh Thư ký)",
    secretaryHint: "Bậc 07 (Chánh Thư ký) cập nhật biên bản PDF",
  },
  TEAM: {
    name: "Họp Tổ chuyên môn",
    participantsHint: "Bậc 03.01, 03.02, 04, 05 của tổ và Bậc 08 (Phó Chánh Thư ký)",
    secretaryHint: "Bậc 08 (Phó Chánh Thư ký) cập nhật biên bản PDF",
  },
  ALL_HANDS: {
    name: "Họp toàn thể Ban Biên tập",
    participantsHint: "Tất cả thành viên đang hoạt động (trừ Bậc 06)",
    secretaryHint: "Bậc 07 hoặc Bậc 08 cập nhật biên bản PDF",
  },
};

export const MEETING_RSVP_LABELS: Record<MeetingRsvpStatus, string> = {
  PENDING: "Chưa xác nhận",
  ATTENDING: "Tham gia",
  DECLINED: "Không tham gia",
};

export const CHAT_REACTION_META: Record<ChatReactionType, { emoji: string; label: string }> = {
  HEART: { emoji: "❤️", label: "Tim" },
  LIKE: { emoji: "👍", label: "Like" },
  HAHA: { emoji: "😂", label: "Haha" },
  SAD: { emoji: "😢", label: "Sad" },
  ANGRY: { emoji: "😡", label: "Phẫn nộ" },
};

export function isTeamOptionalForRole(role: MemberRole): boolean {
  return OPTIONAL_TEAM_ROLES.includes(role);
}

export const TEAM_TITLE_LABELS: Record<TeamTitle, string> = {
  LEADER: "Trưởng Tổ",
  DEPUTY_LEADER: "Phó Tổ",
  MEMBER: "Thành viên tổ",
};

export const ACTIVITY_STATUS_LABELS: Record<ActivityStatus, string> = {
  ACTIVE: "Đang hoạt động",
  ON_LEAVE: "Tạm dừng vì lý do cá nhân",
  INACTIVE: "Đã dừng hoạt động",
};

export const URGENCY_LABELS: Record<UrgencyLevel, string> = {
  FLASH: "Hỏa tốc",
  VERY_URGENT: "Thượng khẩn",
  URGENT: "Khẩn",
  NORMAL: "Thông thường",
};

export const IMPORTANCE_LABELS: Record<ImportanceLevel, string> = {
  KEY: "Trọng tâm",
  NORMAL: "Thông thường",
};

export const CONFIDENTIALITY_LABELS: Record<ConfidentialityLevel, { label: string; hint: string }> = {
  NORMAL: {
    label: "Thông thường",
    hint: "Nhiệm vụ truyền thông, sản xuất nội dung thông thường.",
  },
  CONFIDENTIAL: {
    label: "Mật",
    hint: "VD: Tuyển nhân sự Ban Biên tập; ghi nhận dư luận xã hội trên không gian mạng về một trường hợp cụ thể...",
  },
  TOP_SECRET: {
    label: "Tuyệt mật",
    hint: "VD: Đấu tranh bảo vệ nền tảng tư tưởng của Đảng; ghi nhận dư luận xã hội về cán bộ Đoàn khu vực Trường học...",
  },
};

export const DIRECTIVE_AUTHORITIES = [
  "Ban Bí thư Trung ương Đoàn",
  "Ban Thường vụ Trung ương Đoàn",
  "Bí thư thứ nhất Trung ương Đoàn",
  "Bí thư thường trực Trung ương Đoàn",
  "Ủy viên Ban Thường vụ Trung ương Đoàn phụ trách",
  "Phó Trưởng Ban Công tác Thanh thiếu nhi phụ trách chính",
  "Phó Trưởng Ban Công tác Đoàn",
  "Chuyên viên Trung ương Đoàn phụ trách chính",
] as const;

export const COMPLETION_MODE_LABELS: Record<CompletionMode, string> = {
  TASKS_ONLY: "Hoàn thành khi đủ tất cả task",
  TASKS_AND_PUBLICATIONS: "Hoàn thành khi đủ task và đủ link đăng tải",
  PUBLICATIONS_ONLY: "Hoàn thành theo link đăng tải (ngoại lệ nguồn)",
};

export const MISSION_STATUS_LABELS: Record<MissionStatus, string> = {
  DRAFT: "Nháp",
  ASSIGNED: "Đã giao, chưa thực hiện",
  IN_PROGRESS: "Đang thực hiện",
  AWAITING_REVIEW: "Chờ nghiệm thu",
  AWAITING_PUBLICATION: "Chờ đăng tải",
  COMPLETED: "Đã hoàn thành",
  ON_HOLD: "Tạm hoãn",
  CANCELLED: "Đã hủy",
};

export const TASK_STATUS_LABELS: Record<TaskStatus, string> = {
  DRAFT: "Nháp",
  ASSIGNED: "Đã giao, chưa nhận",
  IN_PROGRESS: "Đang thực hiện",
  SUBMITTED: "Chờ nghiệm thu",
  REVISION_REQUIRED: "Cần chỉnh sửa",
  COMPLETED: "Đã hoàn thành",
  ON_HOLD: "Tạm hoãn",
  CANCELLED: "Đã hủy",
};

export const ASSIGNMENT_STATUS_LABELS: Record<AssignmentStatus, string> = {
  PENDING: "Chờ nhận việc",
  ACCEPTED: "Đang thực hiện",
  DECLINED: "Đã từ chối",
  SUBMITTED: "Đã nộp, chờ duyệt",
  REVISION_REQUIRED: "Cần sửa lại",
  COMPLETED: "Đã hoàn thành",
  TRANSFERRED: "Đã chuyển giao",
  CANCELLED: "Đã hủy",
};

export const APPROVAL_STATUS_LABELS: Record<ApprovalStatus, string> = {
  PENDING: "Đang chờ đồng xác nhận",
  READY_TO_APPLY: "Đủ phiếu, chờ áp dụng",
  APPLIED: "Đã áp dụng",
  REJECTED: "Đã từ chối",
  CANCELLED: "Đã hủy",
  STALE: "Cần lập lại (danh sách cử tri đổi)",
};

export const COUNCIL_STATUS_LABELS: Record<CouncilItemStatus, string> = {
  OPEN_FOR_OPINION: "Đang lấy ý kiến (5 ngày)",
  RED_ALERT: "Cảnh báo đỏ (< 2/3 ý kiến)",
  AWAITING_MEETING: "Chờ cuộc họp Ban điều hành",
  COMPLETED: "Đã kết luận & lưu trữ",
};

export const COUNCIL_OPINION_CHOICE_LABELS: Record<CouncilOpinionChoice, string> = {
  AGREE: "Đồng thuận đề xuất, kiến nghị của Bậc 02.01",
  DISAGREE: "Không đồng thuận đề xuất, kiến nghị của Bậc 02.01",
  OTHER: "Ý kiến khác",
  COMMENT: "Ý kiến góp ý tài liệu",
};

export const INITIATIVE_KIND_LABELS: Record<InitiativeKind, string> = {
  IDEA: "Ý tưởng mới",
  INITIATIVE: "Sáng kiến cải tiến",
  PRODUCT: "Sản phẩm chủ động",
};

export const GRAPHIC_CATEGORY_LABELS: Record<GraphicCategory, string> = {
  LOGO: "Logo & Biểu trưng",
  FRAME: "Khung ảnh / Avatar",
  TEMPLATE: "Template Canva / Slide",
  BRAND_GUIDELINE: "Bộ nhận diện thương hiệu",
  FONT: "Bộ Font chữ chuẩn",
  ICON: "Icon / Vector / Minh họa",
  OTHER: "Tài nguyên đồ họa khác",
};

/**
 * Mức độ khẩn cấp chuẩn hóa theo mục 7.4:
 * - Hỏa tốc: <= 3 giờ (bao gồm < 1 giờ)
 * - Thượng khẩn: > 3 đến 12 giờ
 * - Khẩn: > 12 đến 48 giờ
 * - Thông thường: > 48 giờ
 */
export function suggestUrgency(assignedAt: Date, deadline: Date): UrgencyLevel {
  const diffHours = (deadline.getTime() - assignedAt.getTime()) / (1000 * 60 * 60);
  if (diffHours <= 3) return "FLASH";
  if (diffHours <= 12) return "VERY_URGENT";
  if (diffHours <= 48) return "URGENT";
  return "NORMAL";
}

/** Mốc nhắc deadline mặc định (phút trước hạn) theo mục 9 */
export const DEFAULT_REMINDER_OFFSETS_MINUTES: Record<UrgencyLevel, number[]> = {
  FLASH: [30, 10],
  VERY_URGENT: [120, 30],
  URGENT: [360, 60],
  NORMAL: [1440, 120],
};

/** Ngưỡng SLA tiếp nhận & duyệt (phút) theo mục 10.3 */
export const DEFAULT_SLA_MINUTES: Record<UrgencyLevel, number> = {
  FLASH: 30,
  VERY_URGENT: 120,
  URGENT: 360,
  NORMAL: 1440,
};

export const WEIGHT_OPTIONS = [1, 2, 3, 5, 8] as const;
export const MAX_REVISION_RETURNS = 2;

export const SEED_TEAMS = [
  { code: "NOI_DUNG", name: "Tổ Xây dựng Nội dung", sort_order: 1 },
  { code: "PHONG_VIEN", name: "Tổ Phóng viên – Công tác cơ sở", sort_order: 2 },
  { code: "MEDIA", name: "Tổ Media", sort_order: 3 },
  { code: "KY_THUAT", name: "Tổ Kỹ thuật", sort_order: 4 },
  { code: "CONG_TAC_35", name: "Tổ Công tác 35", sort_order: 5 },
  { code: "VIETGENIUS", name: "Tổ VietGENIUS", sort_order: 6 },
  { code: "THAM_TRA", name: "Tổ Thẩm tra – Giám sát", sort_order: 7 },
] as const;

export const SEED_CHANNELS = [
  { code: "FB_TW_DOAN", name: "Trang cộng đồng Facebook Cổng thông tin Trung ương Đoàn TNCS Hồ Chí Minh", allow_custom_name: false, sort_order: 1 },
  { code: "FB_TNTH", name: "Trang cộng đồng Facebook Thanh niên Trường học", allow_custom_name: false, sort_order: 2 },
  { code: "IG_TNTH", name: "Trang cộng đồng Instagram Thanh niên Trường học", allow_custom_name: false, sort_order: 3 },
  { code: "TIKTOK_TNTH", name: "Trang cộng đồng TikTok Thanh niên Trường học", allow_custom_name: false, sort_order: 4 },
  { code: "FB_ANH_SAO", name: "Trang cộng đồng Facebook Ánh Sao", allow_custom_name: false, sort_order: 5 },
  { code: "WEB_TNTH", name: "Trang web Thanh niên Trường học", allow_custom_name: false, sort_order: 6 },
  { code: "FB_DOI_TTTH", name: "Trang cộng đồng Facebook Đội Công tác Truyền thông Trường học", allow_custom_name: false, sort_order: 7 },
  { code: "OTHER", name: "Khác", allow_custom_name: true, sort_order: 8 },
] as const;
