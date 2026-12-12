import { describe, expect, it } from "vitest";
import {
  can,
  canAccessArchiveBlock,
  canAssignToMember,
  canChangeMemberRole,
  canUploadMeetingMinutesForType,
} from "@/server/authorization/policy";
import type { AuthActor } from "@/server/auth/session";
import { isTeamOptionalForRole, suggestUrgency } from "@/lib/constants";
import { classifyTimeliness, computeNextOccurrence } from "@/lib/date";
import { computeKpiFromAssignments } from "@/server/reports/kpi";
import { assertNoDependencyCycle } from "@/server/missions/workflow";
import { evaluateApprovalVotes } from "@/server/approvals/service";
import { sanitizeExcelCell } from "@/server/reports/excel";
import { validateFileBuffer } from "@/server/storage/local-storage";
import {
  formatAcademicAchievement,
  formatEducationPreview,
  formatYouthAchievement,
  parseEducationRecord,
  parseSocialRecord,
} from "@/lib/profile-formatters";

function makeActor(overrides: Partial<AuthActor>): AuthActor {
  return {
    memberId: "m-1",
    memberCode: "BBT-001",
    provider: "tnth",
    externalAccountId: "1001",
    username: "user",
    displayName: "User",
    role: "MEMBER",
    accessEnabled: true,
    activityStatus: "ACTIVE",
    identityCheckedAt: new Date().toISOString(),
    roleVersion: 1,
    memberships: [],
    leadTeamIds: [],
    teamIds: ["team-a"],
    ...overrides,
  };
}

describe("Phân quyền 5 cấp bậc (ROLE-01 .. ROLE-05)", () => {
  const head = makeActor({ memberId: "head", role: "HEAD" });
  const acting = makeActor({ memberId: "acting", role: "ACTING_HEAD" });
  const deputy = makeActor({ memberId: "deputy", role: "DEPUTY" });
  const leadA = makeActor({ memberId: "leadA", role: "TEAM_LEAD", leadTeamIds: ["team-a"], teamIds: ["team-a"] });
  const memA = makeActor({ memberId: "memA", role: "MEMBER", teamIds: ["team-a"] });

  it("01.01 cấp quyền mọi bậc (kể cả 01.01), thu hồi 01.01 khác/02/03/04; 01.02 chỉ xem danh sách người khác", () => {
    expect(can(head, "member.access.grant", { grantRole: "ACTING_HEAD" })).toBe(true);
    expect(can(head, "member.access.grant", { grantRole: "HEAD" })).toBe(true);
    expect(can(head, "member.access.revoke", { targetMemberId: "deputy", targetRole: "DEPUTY" })).toBe(true);
    expect(can(head, "member.access.revoke", { targetMemberId: "acting", targetRole: "ACTING_HEAD" })).toBe(false);
    expect(can(head, "member.access.revoke", { targetMemberId: "head2", targetRole: "HEAD" })).toBe(true);
    expect(can(head, "member.access.revoke", { targetMemberId: "head", targetRole: "HEAD" })).toBe(false);
    expect(canChangeMemberRole(head, { targetMemberId: "acting", targetRole: "ACTING_HEAD", targetTeamIds: [] }, "HEAD")).toBe(true);
    expect(canChangeMemberRole(head, { targetMemberId: "head2", targetRole: "HEAD", targetTeamIds: [] }, "DEPUTY")).toBe(true);
    expect(canChangeMemberRole(head, { targetMemberId: "head", targetRole: "HEAD", targetTeamIds: [] }, "DEPUTY")).toBe(false);

    expect(can(acting, "member.profile.view", { targetMemberId: "memA", targetRole: "MEMBER" })).toBe(true);
    expect(can(acting, "member.profile.edit", { targetMemberId: "memA", targetRole: "MEMBER" })).toBe(false);
    expect(can(acting, "member.profile.edit", { targetMemberId: "acting", targetRole: "ACTING_HEAD" })).toBe(true);
    expect(can(acting, "group.manage")).toBe(false);
  });

  it("01.01 và 02 thêm/bỏ khối; 01.02, 03, 04 không có quyền mặc định", () => {
    expect(can(head, "group.manage")).toBe(true);
    expect(can(deputy, "group.manage")).toBe(true);
    expect(can(acting, "group.manage")).toBe(false);
    expect(can(leadA, "group.manage")).toBe(false);
    expect(can(memA, "group.manage")).toBe(false);
  });

  it("03 có ngoại lệ giao việc cho 01/02 nhưng không xem/sửa hồ sơ cấp trên và không giao tổ khác", () => {
    expect(canAssignToMember(leadA, { memberId: "deputy", role: "DEPUTY", teamIds: ["team-b"] })).toBe(true);
    expect(canAssignToMember(leadA, { memberId: "head", role: "HEAD", teamIds: ["team-b"] })).toBe(true);
    expect(canAssignToMember(leadA, { memberId: "memA", role: "MEMBER", teamIds: ["team-a"] })).toBe(true);
    expect(canAssignToMember(leadA, { memberId: "memB", role: "MEMBER", teamIds: ["team-b"] })).toBe(false);

    expect(can(leadA, "member.profile.view", { targetMemberId: "deputy", targetRole: "DEPUTY", targetTeamIds: ["team-a"] })).toBe(false);
    expect(can(leadA, "member.profile.edit", { targetMemberId: "deputy", targetRole: "DEPUTY", targetTeamIds: ["team-a"] })).toBe(false);
    expect(can(leadA, "member.access.revoke", { targetMemberId: "memA", targetRole: "MEMBER", targetTeamIds: ["team-a"] })).toBe(true);
    expect(can(leadA, "member.access.revoke", { targetMemberId: "memB", targetRole: "MEMBER", targetTeamIds: ["team-b"] })).toBe(false);
  });

  it("chặn tự nghiệm thu sản phẩm của chính mình kể cả với HEAD/TEAM_LEAD", () => {
    expect(can(head, "task.review", { ownerTeamId: "team-a", taskSubmitterId: "head" })).toBe(false);
    expect(can(leadA, "task.review", { ownerTeamId: "team-a", taskSubmitterId: "leadA" })).toBe(false);
    expect(can(leadA, "task.review", { ownerTeamId: "team-a", taskSubmitterId: "memA" })).toBe(true);
    expect(can(memA, "task.review", { ownerTeamId: "team-a", taskSubmitterId: "leadA" })).toBe(false);
  });

  it("Phân quyền 9 cấp bậc V2: 02.01 Thẩm tra, 03.02 cấp Bậc 05, 04 Tổ Thẩm tra, 06 Ngoại lệ", () => {
    const inspector = makeActor({ memberId: "insp", role: "DEPUTY_INSPECTOR" });
    const teamDeputy = makeActor({ memberId: "tdA", role: "TEAM_DEPUTY", leadTeamIds: ["team-a"], teamIds: ["team-a"] });
    const inspectorMem = makeActor({
      memberId: "imem",
      role: "MEMBER",
      teamIds: ["team-tt"],
      memberships: [{ teamId: "team-tt", teamCode: "THAM_TRA", teamName: "Tổ Thẩm tra – Giám sát", isPrimary: true, teamTitle: "MEMBER" }],
    });
    const collab = makeActor({ memberId: "ctvA", role: "COLLABORATOR", teamIds: ["team-a"] });
    const observer = makeActor({ memberId: "obs", role: "OBSERVER", teamIds: [] });

    // 03.02 chỉ được cấp quyền Bậc 05 (COLLABORATOR)
    expect(can(teamDeputy, "member.access.grant", { grantRole: "COLLABORATOR" })).toBe(true);
    expect(can(teamDeputy, "member.access.grant", { grantRole: "MEMBER" })).toBe(false);

    // Quyền chuyển bậc (hạ cấp / nâng 05->04)
    expect(canChangeMemberRole(leadA, { targetMemberId: "ctvA", targetRole: "COLLABORATOR", targetTeamIds: ["team-a"] }, "MEMBER")).toBe(true);
    expect(canChangeMemberRole(leadA, { targetMemberId: "ctvB", targetRole: "COLLABORATOR", targetTeamIds: ["team-b"] }, "MEMBER")).toBe(false);
    expect(canChangeMemberRole(inspector, { targetMemberId: "tdA", targetRole: "TEAM_DEPUTY", targetTeamIds: ["team-a"] }, "MEMBER")).toBe(true);
    expect(canChangeMemberRole(deputy, { targetMemberId: "tdA", targetRole: "TEAM_DEPUTY", targetTeamIds: ["team-a"] }, "MEMBER")).toBe(false);

    // Quyền Ghi nhận thái độ & Hội đồng điều hành
    expect(can(inspector, "conduct.view_all")).toBe(true);
    expect(can(inspector, "council.conclude")).toBe(true);
    expect(can(deputy, "conduct.view_all")).toBe(false);
    expect(can(deputy, "council.conclude")).toBe(false);
    expect(can(inspectorMem, "conduct.create")).toBe(true);
    expect(can(inspectorMem, "council.access")).toBe(false);
    expect(can(memA, "conduct.create")).toBe(false);

    // Bậc 06 (OBSERVER) chỉ được xem mission COMPLETED, cấm toàn bộ chức năng nội bộ
    expect(can(observer, "mission.view", { missionStatus: "COMPLETED" })).toBe(true);
    expect(can(observer, "mission.view", { missionStatus: "IN_PROGRESS" })).toBe(false);
    expect(can(observer, "member.directory.view")).toBe(false);
    expect(can(observer, "council.access")).toBe(false);
    expect(can(observer, "graphics.view")).toBe(false);
    expect(canAssignToMember(head, { memberId: "obs", role: "OBSERVER", teamIds: [] })).toBe(false);
    expect(can(collab, "initiative.submit")).toBe(true);
  });
});

describe("Độ khẩn cấp, thời gian theo phút & lịch định kỳ", () => {
  it("phân loại đúng ranh giới 3h / 12h / 48h (TASK-02)", () => {
    const t0 = new Date("2026-11-25T08:00:00+07:00");
    expect(suggestUrgency(t0, new Date(t0.getTime() + 45 * 60_000))).toBe("FLASH");
    expect(suggestUrgency(t0, new Date(t0.getTime() + 3 * 3600_000))).toBe("FLASH");
    expect(suggestUrgency(t0, new Date(t0.getTime() + 3.1 * 3600_000))).toBe("VERY_URGENT");
    expect(suggestUrgency(t0, new Date(t0.getTime() + 12 * 3600_000))).toBe("VERY_URGENT");
    expect(suggestUrgency(t0, new Date(t0.getTime() + 48 * 3600_000))).toBe("URGENT");
    expect(suggestUrgency(t0, new Date(t0.getTime() + 49 * 3600_000))).toBe("NORMAL");
  });

  it("phân loại trước/đúng/trễ hạn chính xác theo phút UTC (KPI-01)", () => {
    expect(classifyTimeliness("2026-11-25T10:00:59Z", "2026-11-25T10:00:00Z")).toBe("ON_TIME");
    expect(classifyTimeliness("2026-11-25T09:59:59Z", "2026-11-25T10:00:00Z")).toBe("EARLY");
    expect(classifyTimeliness("2026-11-25T10:01:00Z", "2026-11-25T10:00:00Z")).toBe("LATE");
  });

  it("lịch định kỳ tháng kẹp ngày 31 về cuối tháng 2 (RECUR-01)", () => {
    const next = computeNextOccurrence({
      frequency: "MONTHLY",
      intervalCount: 1,
      dayOfMonth: 31,
      runTime: "08:00",
      from: new Date("2026-01-31T08:00:00+07:00"),
    });
    expect(next.toISOString()).toBe(new Date("2026-02-28T08:00:00+07:00").toISOString());
  });
});

describe("Công thức KPI 60/40 (KPI-01 .. KPI-03)", () => {
  it("tính đúng ví dụ 72 điểm từ đặc tả mục 10.2", () => {
    // Tổng 10 điểm khối lượng, hoàn thành 8 (6 đúng/trước hạn, 2 trễ), 2 chưa hoàn thành
    const res = computeKpiFromAssignments([
      {
        assignmentId: "a1", taskId: "t1", taskCode: "T1", taskTitle: "Task 1", missionCode: "M1",
        status: "COMPLETED", weight: 6,
        originalDeadline: "2026-11-20T10:00:00Z", evaluationDeadline: "2026-11-20T10:00:00Z",
        effectiveSubmittedAt: "2026-11-20T09:00:00Z", reviewedAt: "2026-11-21T10:00:00Z", // duyệt trễ nhưng nộp sớm!
        exclusionReason: null, lateAgainstOriginalDeadline: false,
      },
      {
        assignmentId: "a2", taskId: "t2", taskCode: "T2", taskTitle: "Task 2", missionCode: "M1",
        status: "COMPLETED", weight: 2,
        originalDeadline: "2026-11-20T10:00:00Z", evaluationDeadline: "2026-11-20T10:00:00Z",
        effectiveSubmittedAt: "2026-11-20T11:00:00Z", reviewedAt: "2026-11-20T12:00:00Z",
        exclusionReason: null, lateAgainstOriginalDeadline: true,
      },
      {
        assignmentId: "a3", taskId: "t3", taskCode: "T3", taskTitle: "Task 3", missionCode: "M1",
        status: "ACCEPTED", weight: 2,
        originalDeadline: "2026-11-20T10:00:00Z", evaluationDeadline: "2026-11-20T10:00:00Z",
        effectiveSubmittedAt: null, reviewedAt: null,
        exclusionReason: null, lateAgainstOriginalDeadline: false,
      },
    ]);

    expect(res.eligibleWeight).toBe(10);
    expect(res.completedWeight).toBe(8);
    expect(res.ontimeWeight).toBe(6);
    expect(res.completionRate).toBe(80);
    expect(res.ontimeRate).toBe(75);
    expect(res.score).toBe(72);
  });

  it("không giao việc trả N/A (null), không phạt từ chối", () => {
    const res = computeKpiFromAssignments([
      {
        assignmentId: "a1", taskId: "t1", taskCode: "T1", taskTitle: "T", missionCode: "M1",
        status: "DECLINED", weight: 3,
        originalDeadline: "2026-11-20T10:00:00Z", evaluationDeadline: "2026-11-20T10:00:00Z",
        effectiveSubmittedAt: null, reviewedAt: null,
        exclusionReason: null, lateAgainstOriginalDeadline: false,
      },
    ]);
    expect(res.eligibleWeight).toBe(0);
    expect(res.score).toBeNull();
    expect(res.counts.declined).toBe(1);
  });
});

describe("Đồ thị phụ thuộc, Đồng xác nhận, Excel & Bảo mật tệp", () => {
  it("chặn chu trình phụ thuộc task (TASK-06)", () => {
    expect(() => assertNoDependencyCycle([["t1", "t2"], ["t2", "t3"]])).not.toThrow();
    expect(() => assertNoDependencyCycle([["t1", "t2"], ["t2", "t1"]])).toThrow();
    expect(() => assertNoDependencyCycle([["t1", "t1"]])).toThrow();
  });

  it("đánh giá đồng xác nhận: danh sách rỗng không auto duyệt, cần đủ nhóm riêng biệt (REG-01..03)", () => {
    const emptyRes = evaluateApprovalVotes({
      policy: { requiredGroups: { TEAM_LEAD: "ALL" }, requireDistinctVotersAcrossGroups: true },
      eligibleVoters: [],
      votes: [],
    });
    expect(emptyRes.status).toBe("PENDING");

    const actingReg = evaluateApprovalVotes({
      policy: { requiredGroups: { DEPUTY: "ANY_ONE", TEAM_LEAD: "ANY_ONE" }, requireDistinctVotersAcrossGroups: true },
      eligibleVoters: [
        { memberId: "dep1", requiredGroup: "DEPUTY" },
        { memberId: "lead1", requiredGroup: "TEAM_LEAD" },
      ],
      votes: [{ memberId: "dep1", decision: "APPROVE" }],
    });
    expect(actingReg.status).toBe("PENDING");

    const actingRegDone = evaluateApprovalVotes({
      policy: { requiredGroups: { DEPUTY: "ANY_ONE", TEAM_LEAD: "ANY_ONE" }, requireDistinctVotersAcrossGroups: true },
      eligibleVoters: [
        { memberId: "dep1", requiredGroup: "DEPUTY" },
        { memberId: "lead1", requiredGroup: "TEAM_LEAD" },
      ],
      votes: [
        { memberId: "dep1", decision: "APPROVE" },
        { memberId: "lead1", decision: "APPROVE" },
      ],
    });
    expect(actingRegDone.status).toBe("READY_TO_APPLY");
  });

  it("chống Excel Formula Injection (EXCEL-02)", () => {
    expect(sanitizeExcelCell("=SUM(A1:A5)")).toBe("'=SUM(A1:A5)");
    expect(sanitizeExcelCell("+cmd|' /C calc'!A0")).toBe("'+cmd|' /C calc'!A0");
    expect(sanitizeExcelCell("-2+3")).toBe("'-2+3");
    expect(sanitizeExcelCell("@IMPORT")).toBe("'@IMPORT");
    expect(sanitizeExcelCell("Bài viết 20/11")).toBe("Bài viết 20/11");
  });

  it("chặn tệp thực thi/SVG và kiểm tra magic bytes (SUB-04)", () => {
    expect(() => validateFileBuffer(Buffer.from("<svg></svg>"), "hack.svg", "SUBMISSION")).toThrow();
    expect(() => validateFileBuffer(Buffer.from("echo hi"), "run.sh", "SUBMISSION")).toThrow();
    expect(() => validateFileBuffer(Buffer.from("not a pdf"), "fake.pdf", "SUBMISSION")).toThrow();
    expect(() => validateFileBuffer(Buffer.from("%PDF-1.7\ncontent"), "ok.pdf", "SUBMISSION")).not.toThrow();
  });

  it("định dạng chuẩn hồ sơ thành viên: Quá trình học tập/công tác, Mạng xã hội và mẫu cú pháp thành tích", () => {
    const parsedEdu = parseEducationRecord({ period: "2021-2025", school: "ĐH Ngoại thương", major: "Kinh tế" });
    expect(parsedEdu).toEqual({ fromYear: "2021", toYear: "2025", place: "ĐH Ngoại thương", detail: "Kinh tế" });
    expect(formatEducationPreview(parsedEdu)).toBe("Từ 2021 đến 2025: ĐH Ngoại thương (Kinh tế)");

    expect(parseSocialRecord({ platform: "locket", handle: "@minh.locket" })).toEqual({
      platform: "Locket",
      customPlatform: "",
      handle: "@minh.locket",
    });

    const youthLine = formatYouthAchievement({
      kind: "COMMENDATION",
      awardType: "Giấy khen",
      content: "công tác Đoàn và phong trào thanh niên trường học",
      schoolYear: "2025 - 2026",
      level: "Xã, Phường",
      docType: "Quyết định",
      docNumber: "66",
      issuer: "BTV Đoàn phường",
      issueDate: "2026-07-28",
    });
    expect(youthLine).toContain("Được tặng Giấy khen có thành tích xuất sắc");
    expect(youthLine).toContain("(Quyết định số 66 do BTV Đoàn phường cấp ngày 28/07/2026)");

    const journalLine = formatAcademicAchievement({
      kind: "JOURNAL",
      prize: "",
      scope: "",
      field: "",
      title: "Chuyển đổi số giáo dục",
      level: "",
      schoolYear: "",
      authorRole: "Tác giả chính",
      venue: "Tạp chí Giáo dục",
      issueOrCode: "Số 12",
      yearOrDate: "2026",
      docType: "",
      docNumber: "",
      issuer: "",
      issueDate: "",
    });
    expect(journalLine).toBe(
      'Bài đăng tạp chí chuyên ngành: "Chuyển đổi số giáo dục", Vai trò: Tác giả chính, đăng trên Tạp chí Giáo dục (Số 12), năm 2026',
    );

    // Kiểm tra phrasing thông minh cho Huy chương Vàng / Giải Tư / Triển vọng và không lặp chữ "cấp"
    const medalLine = formatAcademicAchievement({
      kind: "COMPETITION",
      prize: "Huy chương Vàng",
      scope: "Cá nhân",
      field: "Tin học",
      title: "Olympic Tin học Sinh viên",
      level: "Quốc gia",
      schoolYear: "2025 - 2026",
      authorRole: "",
      venue: "",
      issueOrCode: "",
      yearOrDate: "",
      docType: "Giấy chứng nhận",
      docNumber: "12/CN",
      issuer: "Hội Tin học VN",
      issueDate: "2026-04-10",
    });
    expect(medalLine).toContain('Đạt Huy chương Vàng (Cá nhân) lĩnh vực Tin học tại cuộc thi "Olympic Tin học Sinh viên" cấp Quốc gia');

    const fourthPrizeLine = formatAcademicAchievement({
      kind: "COMPETITION",
      prize: "Tư",
      scope: "Đội tuyển",
      field: "Toán học",
      title: "HSG Thành phố",
      level: "cấp Tỉnh, Thành phố",
      schoolYear: "2025 - 2026",
      authorRole: "",
      venue: "",
      issueOrCode: "",
      yearOrDate: "",
      docType: "",
      docNumber: "",
      issuer: "",
      issueDate: "",
    });
    expect(fourthPrizeLine).toContain('Đạt giải Tư (Đội tuyển) lĩnh vực Toán học tại cuộc thi "HSG Thành phố" cấp Tỉnh, Thành phố');
    expect(fourthPrizeLine).not.toContain("cấp cấp");

    const prospectLine = formatAcademicAchievement({
      kind: "COMPETITION",
      prize: "Triển vọng",
      scope: "Nhóm",
      field: "",
      title: "Nghiên cứu khoa học trẻ",
      level: "Bộ, Ngành",
      schoolYear: "2026",
      authorRole: "",
      venue: "",
      issueOrCode: "",
      yearOrDate: "",
      docType: "",
      docNumber: "",
      issuer: "",
      issueDate: "",
    });
    expect(prospectLine).toContain('Đạt giải Triển vọng (Nhóm) tại cuộc thi "Nghiên cứu khoa học trẻ" cấp Bộ, Ngành');

    // Kiểm tra round-trip giai đoạn học tập chỉ có "Từ ..." hoặc "Đến ..." không bị lặp chữ
    expect(parseEducationRecord({ period: "Từ 2021", school: "ĐH Bách khoa", major: "" })).toEqual({
      fromYear: "2021",
      toYear: "",
      place: "ĐH Bách khoa",
      detail: "",
    });
    expect(parseEducationRecord({ period: "Đến 2025", school: "THPT Chuyên", major: "" })).toEqual({
      fromYear: "",
      toYear: "2025",
      place: "THPT Chuyên",
      detail: "",
    });

    // Kiểm tra cấp bậc cấp Ban (01.01, 01.02, 02.02, 06, 07, 08) không bắt buộc chọn tổ
    expect(isTeamOptionalForRole("HEAD")).toBe(true);
    expect(isTeamOptionalForRole("ACTING_HEAD")).toBe(true);
    expect(isTeamOptionalForRole("DEPUTY")).toBe(true);
    expect(isTeamOptionalForRole("OBSERVER")).toBe(true);
    expect(isTeamOptionalForRole("CHIEF_SECRETARY")).toBe(true);
    expect(isTeamOptionalForRole("DEPUTY_SECRETARY")).toBe(true);
    expect(isTeamOptionalForRole("DEPUTY_INSPECTOR")).toBe(false);
    expect(isTeamOptionalForRole("TEAM_LEAD")).toBe(false);
    expect(isTeamOptionalForRole("MEMBER")).toBe(false);
  });

  it("Phân quyền 11 cấp bậc V3: Thư ký (07/08), Kho tài liệu 4 khối, Lịch họp & Nhóm chat", () => {
    const head = makeActor({ memberId: "head", role: "HEAD", teamIds: [] });
    const leadA = makeActor({ memberId: "leadA", role: "TEAM_LEAD", leadTeamIds: ["team-a"], teamIds: ["team-a"] });
    const memA = makeActor({ memberId: "memA", role: "MEMBER", teamIds: ["team-a"] });
    const observer = makeActor({ memberId: "obs", role: "OBSERVER", teamIds: [] });
    const chiefSec = makeActor({ memberId: "sec7", role: "CHIEF_SECRETARY", teamIds: [] });
    const deputySec = makeActor({ memberId: "sec8", role: "DEPUTY_SECRETARY", teamIds: [] });

    // Kho tài liệu 4 khối
    expect(canAccessArchiveBlock("HEAD", "TOP_SECRET")).toBe(true);
    expect(canAccessArchiveBlock("CHIEF_SECRETARY", "TOP_SECRET")).toBe(true);
    expect(canAccessArchiveBlock("CHIEF_SECRETARY", "CONFIDENTIAL")).toBe(true);
    expect(canAccessArchiveBlock("CHIEF_SECRETARY", "COUNCIL_MINUTES")).toBe(true);
    expect(canAccessArchiveBlock("CHIEF_SECRETARY", "GENERAL_MINUTES")).toBe(true);

    expect(canAccessArchiveBlock("DEPUTY_SECRETARY", "TOP_SECRET")).toBe(false);
    expect(canAccessArchiveBlock("DEPUTY_SECRETARY", "CONFIDENTIAL")).toBe(false);
    expect(canAccessArchiveBlock("DEPUTY_SECRETARY", "COUNCIL_MINUTES")).toBe(false);
    expect(canAccessArchiveBlock("DEPUTY_SECRETARY", "GENERAL_MINUTES")).toBe(true);

    expect(canAccessArchiveBlock("TEAM_LEAD", "COUNCIL_MINUTES")).toBe(true);
    expect(canAccessArchiveBlock("TEAM_LEAD", "CONFIDENTIAL")).toBe(true);
    expect(canAccessArchiveBlock("TEAM_LEAD", "TOP_SECRET")).toBe(true);
    expect(canAccessArchiveBlock("MEMBER", "CONFIDENTIAL")).toBe(false);
    expect(canAccessArchiveBlock("MEMBER", "GENERAL_MINUTES")).toBe(true);
    expect(canAccessArchiveBlock("OBSERVER", "GENERAL_MINUTES")).toBe(false);

    // Quyền tải biên bản cuộc họp PDF của Bậc 07 & Bậc 08
    expect(canUploadMeetingMinutesForType("CHIEF_SECRETARY", "COUNCIL")).toBe(true);
    expect(canUploadMeetingMinutesForType("CHIEF_SECRETARY", "ALL_HANDS")).toBe(true);
    expect(canUploadMeetingMinutesForType("CHIEF_SECRETARY", "TEAM")).toBe(false);
    expect(canUploadMeetingMinutesForType("DEPUTY_SECRETARY", "TEAM")).toBe(true);
    expect(canUploadMeetingMinutesForType("DEPUTY_SECRETARY", "ALL_HANDS")).toBe(true);
    expect(canUploadMeetingMinutesForType("DEPUTY_SECRETARY", "COUNCIL")).toBe(false);

    // Quyền tạo lịch họp
    expect(can(head, "meeting.create", { meetingType: "COUNCIL" })).toBe(true);
    expect(can(head, "meeting.create", { meetingType: "ALL_HANDS" })).toBe(true);
    expect(can(leadA, "meeting.create", { meetingType: "TEAM", meetingTeamId: "team-a" })).toBe(true);
    expect(can(leadA, "meeting.create", { meetingType: "TEAM", meetingTeamId: "team-b" })).toBe(false);
    expect(can(leadA, "meeting.create", { meetingType: "COUNCIL" })).toBe(false);
    expect(can(observer, "meeting.view")).toBe(false);

    // Quyền Nhóm chat: 01.01-03.02 tạo nhóm; tất cả 11 bậc (kể cả 06, 07, 08) truy cập nhóm mình tham gia
    expect(can(head, "chat.create_group")).toBe(true);
    expect(can(leadA, "chat.create_group")).toBe(true);
    expect(can(memA, "chat.create_group")).toBe(false);
    expect(can(chiefSec, "chat.create_group")).toBe(false);
    expect(can(deputySec, "chat.create_group")).toBe(false);
    expect(can(observer, "chat.create_group")).toBe(false);
    expect(can(observer, "chat.access")).toBe(true);
    expect(can(chiefSec, "chat.access")).toBe(true);
    expect(can(deputySec, "chat.access")).toBe(true);

    // Biên bản cuộc họp bắt buộc PDF
    expect(() => validateFileBuffer(Buffer.from("plain text"), "notes.txt", "MEETING_MINUTES")).toThrow();
    expect(() => validateFileBuffer(Buffer.from("%PDF-1.7\nminutes"), "bien-ban.pdf", "MEETING_MINUTES")).not.toThrow();
  });
});
