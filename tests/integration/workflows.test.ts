import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { beforeAll, afterAll, describe, expect, it } from "vitest";
import ExcelJS from "exceljs";
import { execSql, query, resetDbForTests } from "@/server/db";
import { verifyPassword } from "@/server/auth/password";
import {
  createSessionForMember,
  loadActorByMemberId,
  resolveSessionActor,
  type AuthActor,
} from "@/server/auth/session";
import {
  resetMockPortalState,
  setMockPortalAccountStatus,
  setMockPortalSourceDown,
} from "@/server/auth/portal-adapter";
import {
  changeMemberRole,
  changeOwnLocalPassword,
  createLocalMember,
  getMemberDetail,
  getMembersWorkload,
  grantMemberAccess,
  listMembersDirectory,
  resetLocalMemberPassword,
  revokeMemberAccess,
  updateMemberProfile,
  updateMemberTeams,
} from "@/server/members/service";
import {
  concludeCouncilItem,
  createConductReport,
  createCouncilItem,
  evaluateCouncilItemDeadline,
  getCouncilItemDetail,
  listConductReports,
  submitCouncilOpinion,
} from "@/server/governance/service";
import {
  createGraphicAsset,
  createInitiative,
  listGraphicAssets,
  reviewInitiative,
  reviewMetricLog,
  submitMetricLog,
} from "@/server/kpi-extras/service";
import {
  addTaskToMission,
  assignDraftMission,
  assignTaskMembers,
  assignmentAction,
  cancelTask,
  createMission,
  deleteMission,
  deleteTask,
  getMissionDetail,
  getMyWork,
  listMissions,
  missionLifecycleAction,
  moveMissionsToGroup,
  requestDeadlineExtension,
  resolveDeadlineExtension,
  updateMission,
  updateTask,
  updateTaskDependencies,
} from "@/server/missions/workflow";
import {
  generateImportTemplateWorkbook,
  importMissionsFromExcel,
} from "@/server/missions/excel-import";
import { getDashboardSummary } from "@/server/reports/dashboard";
import {
  archiveCompletedMission,
  listArchiveDocuments,
} from "@/server/archive/service";
import {
  createMeeting,
  listMeetings,
  respondMeetingRsvp,
  uploadMeetingMinutes,
} from "@/server/meetings/service";
import {
  createChatGroup,
  listChatGroups,
  listChatMessages,
  sendChatMessage,
  toggleChatReaction,
} from "@/server/chat/service";
import {
  addPublicationLink,
  assertCanAccessFile,
  reviewSubmissionVersion,
  submitTaskProduct,
} from "@/server/submissions/service";
import { saveUploadedFile } from "@/server/storage/local-storage";
import {
  applyApprovalRequest,
  castApprovalVote,
  proposePromoteActingHead,
  proposeRegulationAmendment,
} from "@/server/approvals/service";
import { finalizeKpiPeriod, getKpiReport, reopenKpiPeriod } from "@/server/reports/kpi";
import { detectBottlenecks } from "@/server/reports/bottlenecks";
import { generateReportWorkbook } from "@/server/reports/excel";
import { runScheduledJobs } from "@/server/jobs/runner";
import { SEED_CHANNELS, SEED_TEAMS } from "@/lib/constants";

let head!: AuthActor;
let acting!: AuthActor;
let deputy!: AuthActor;
let leadNd!: AuthActor;
let leadMedia!: AuthActor;
let memNd!: AuthActor;
let memMedia!: AuthActor;
let teamNdId!: string;
let teamMediaId!: string;
let groupAId!: string;
let groupBId!: string;
let channelFbId!: string;

async function setupSeededMemoryDb() {
  process.env.APP_ENV = "test";
  process.env.DATABASE_URL = "pglite://memory";
  process.env.PORTAL_AUTH_MODE = "mock";
  process.env.UPLOAD_DIR = "/tmp/tnth-work-test-uploads";

  await resetDbForTests();
  const migrationsDir = path.resolve(process.cwd(), "db/migrations");
  for (const file of readdirSync(migrationsDir).filter((f) => f.endsWith(".sql")).sort()) {
    const sql = readFileSync(path.join(migrationsDir, file), "utf8");
    await execSql(sql);
  }

  for (const t of SEED_TEAMS) {
    await query("INSERT INTO teams (code, name, sort_order) VALUES ($1, $2, $3)", [t.code, t.name, t.sort_order]);
  }
  for (const c of SEED_CHANNELS) {
    await query(
      "INSERT INTO publication_channels (code, name, allow_custom_name, sort_order) VALUES ($1, $2, $3, $4)",
      [c.code, c.name, c.allow_custom_name, c.sort_order],
    );
  }
  await query("INSERT INTO kpi_policies (version_code, completion_weight, ontime_weight) VALUES ('KPI-V1', 60, 40)");

  const tRows = await query<{ id: string; code: string }>("SELECT id, code FROM teams");
  const tMap = Object.fromEntries(tRows.map((r) => [r.code, r.id]));
  teamNdId = tMap["NOI_DUNG"];
  teamMediaId = tMap["MEDIA"];

  const chRow = await query<{ id: string }>("SELECT id FROM publication_channels WHERE code = 'FB_TNTH'");
  channelFbId = chRow[0].id;

  // Bootstrap HEAD (01.01)
  const hRow = await query<{ id: string }>(
    `INSERT INTO members (member_code, provider, external_account_id, username, display_name, role, access_enabled, activity_status)
     VALUES ('BBT-001', 'tnth', '1001', 'truongban.bbt', 'Nguyễn Minh Quân', 'HEAD', true, 'ACTIVE') RETURNING id`,
  );
  await query("INSERT INTO member_profiles (member_id, full_name) VALUES ($1, 'Nguyễn Minh Quân')", [hRow[0].id]);
  await query("INSERT INTO team_memberships (member_id, team_id, is_primary, team_title) VALUES ($1, $2, true, 'MEMBER')", [
    hRow[0].id,
    teamNdId,
  ]);
  head = (await loadActorByMemberId(hRow[0].id))!;

  // HEAD cấp quyền cho các bậc khác qua service thật
  const rActing = await grantMemberAccess(head, { externalAccountId: "1002", role: "ACTING_HEAD", primaryTeamId: teamNdId });
  const rDep = await grantMemberAccess(head, { externalAccountId: "1003", role: "DEPUTY", primaryTeamId: teamMediaId });
  const rLeadNd = await grantMemberAccess(head, { externalAccountId: "1004", role: "TEAM_LEAD", primaryTeamId: teamNdId, primaryTeamTitle: "LEADER" });
  const rLeadMedia = await grantMemberAccess(head, { externalAccountId: "1005", role: "TEAM_LEAD", primaryTeamId: teamMediaId, primaryTeamTitle: "LEADER" });
  const rMemNd = await grantMemberAccess(head, { externalAccountId: "1007", role: "MEMBER", primaryTeamId: teamNdId });
  const rMemMedia = await grantMemberAccess(head, { externalAccountId: "1008", role: "MEMBER", primaryTeamId: teamMediaId });

  acting = (await loadActorByMemberId(rActing.memberId))!;
  deputy = (await loadActorByMemberId(rDep.memberId))!;
  leadNd = (await loadActorByMemberId(rLeadNd.memberId))!;
  leadMedia = (await loadActorByMemberId(rLeadMedia.memberId))!;
  memNd = (await loadActorByMemberId(rMemNd.memberId))!;
  memMedia = (await loadActorByMemberId(rMemMedia.memberId))!;

  const g1 = await query<{ id: string }>(
    "INSERT INTO task_groups (code, name, sort_order, created_by) VALUES ('G1', 'Khối Truyền thông', 1, $1) RETURNING id",
    [head.memberId],
  );
  const g2 = await query<{ id: string }>(
    "INSERT INTO task_groups (code, name, sort_order, created_by) VALUES ('G2', 'Khối Chuyên đề', 2, $1) RETURNING id",
    [head.memberId],
  );
  groupAId = g1[0].id;
  groupBId = g2[0].id;
}

beforeAll(async () => {
  await setupSeededMemoryDb();
});

afterAll(async () => {
  resetMockPortalState();
  await resetDbForTests();
});

describe("Integration End-to-End theo kịch bản mục 18.3", () => {
  it("Kịch bản 1 & 8: Giao mission 2 task, xem chéo sản phẩm trong cùng mission, chặn xem file mission khác, nộp đúng hạn duyệt trễ vẫn tính KPI đúng hạn", async () => {
    const deadlineFuture = new Date(Date.now() + 24 * 3600_000).toISOString();
    const created = await createMission(head, {
      groupId: groupAId,
      title: "Chiến dịch Truyền thông A+B",
      description: "Test end-to-end",
      ownerId: head.memberId,
      deadline: deadlineFuture,
      completionMode: "TASKS_AND_PUBLICATIONS",
      publicationChannels: [{ channelId: channelFbId, required: true, requiredCount: 1 }],
      tasks: [
        { tempKey: "a", title: "Task Nội dung A", ownerTeamId: teamNdId, deadline: deadlineFuture, weight: 2, assigneeIds: [memNd.memberId] },
        { tempKey: "b", title: "Task Media B", ownerTeamId: teamMediaId, deadline: deadlineFuture, weight: 2, assigneeIds: [memMedia.memberId], predecessorTempKeys: ["a"] },
      ],
    });

    const detail = await getMissionDetail(head, created.id);
    const taskA = detail.tasks[0];
    const taskB = detail.tasks[1];
    const assA = taskA.assignments[0];

    // Thành viên A nhận việc và tải tệp PDF nội bộ lên kho private
    await assignmentAction(memNd, assA.id, "accept", {});
    const uploaded = await saveUploadedFile({
      buffer: Buffer.from("%PDF-1.7\nNoi dung bai viet"),
      originalName: "bai-viet-A.pdf",
      purpose: "SUBMISSION",
      uploaderId: memNd.memberId,
    });

    const sub = await submitTaskProduct(memNd, taskA.id, {
      note: "Đã nộp bài A đúng hạn",
      fileIds: [uploaded.id],
      links: [{ label: "Google Docs A", url: "https://docs.google.com/document/d/demo" }],
    });

    // B cùng mission xem được file của A (yêu cầu gốc!)
    await expect(assertCanAccessFile(memMedia, uploaded.id)).resolves.toBeTruthy();

    // Một thành viên KHÔNG thuộc mission (cấp mới cho 2001) bị từ chối truy cập file nội bộ
    const outsider = await grantMemberAccess(head, { externalAccountId: "2001", role: "MEMBER", primaryTeamId: teamNdId });
    const outsiderActor = (await loadActorByMemberId(outsider.memberId))!;
    await expect(assertCanAccessFile(outsiderActor, uploaded.id)).rejects.toThrow();

    // MEMBER gọi review bị từ chối; người nộp tự duyệt bị từ chối
    await expect(reviewSubmissionVersion(memMedia, sub.versionId, "APPROVED", {})).rejects.toThrow();
    await expect(reviewSubmissionVersion(memNd, sub.versionId, "APPROVED", {})).rejects.toThrow();

    // Trưởng tổ Nội dung nghiệm thu thành công
    await reviewSubmissionVersion(leadNd, sub.versionId, "APPROVED", { note: "Tốt" });

    // Giả lập reviewed_at sau deadline nhưng effective_submitted_at vẫn trước deadline -> KPI vẫn ON_TIME/EARLY
    await query(
      `UPDATE task_assignments SET reviewed_at = evaluation_deadline + interval '48 hours' WHERE id = $1`,
      [assA.id],
    );
    const kpi = await getKpiReport(memNd, { memberId: memNd.memberId });
    const myKpi = kpi.members[0];
    expect(myKpi.ontimeWeight).toBe(2);
    expect(myKpi.counts.lateCompleted).toBe(0);

    // Hoàn thành task B nhưng CHƯA có link đăng tải -> TASKS_AND_PUBLICATIONS chặn chốt mission!
    const assB = taskB.assignments[0];
    await assignmentAction(memMedia, assB.id, "accept", {});
    const subB = await submitTaskProduct(memMedia, taskB.id, { textContent: "Hoàn tất thiết kế B" });
    await reviewSubmissionVersion(leadMedia, subB.versionId, "APPROVED", {});
    await expect(missionLifecycleAction(head, created.id, "complete", {})).rejects.toThrow();

    // Thêm link đăng tải + xác nhận kênh -> chốt mission thành công!
    const afterTasks = await getMissionDetail(head, created.id);
    await addPublicationLink(head, created.id, {
      requirementId: afterTasks.publications[0].id,
      url: "https://facebook.com/tnth/posts/12345",
      confirmChannel: true,
    });
    const completed = await missionLifecycleAction(head, created.id, "complete", {});
    expect(completed.status).toBe("COMPLETED");
  });

  it("Kịch bản 2: TEAM_LEAD giao task cho DEPUTY được phép nhưng không sửa được hồ sơ DEPUTY", async () => {
    const due = new Date(Date.now() + 10 * 3600_000).toISOString();
    const m = await createMission(leadNd, {
      groupId: groupBId,
      title: "Xin ý kiến chỉ đạo Phó Ban",
      description: "Bậc 03 giao việc cho Bậc 02",
      ownerId: leadNd.memberId,
      deadline: due,
      tasks: [{ title: "Phê duyệt khung chủ đề", ownerTeamId: teamNdId, deadline: due, assigneeIds: [deputy.memberId] }],
    });
    expect(m.status).toBe("ASSIGNED");
    await expect(updateMemberProfile(leadNd, deputy.memberId, { hometown: "Hack" })).rejects.toThrow();
  });

  it("Kịch bản 3 & 4: Từ chối 1 người không reset người khác + Chuyển giao + Xung đột version 409", async () => {
    const due = new Date(Date.now() + 30 * 3600_000).toISOString();
    const m = await createMission(head, {
      groupId: groupAId,
      title: "Task 2 người thực hiện",
      description: "Test decline + transfer + version conflict",
      ownerId: head.memberId,
      deadline: due,
      tasks: [
        {
          title: "Sản xuất video",
          ownerTeamId: teamMediaId,
          deadline: due,
          assigneeIds: [memNd.memberId, memMedia.memberId],
        },
      ],
    });

    const detail = await getMissionDetail(head, m.id);
    const assNd = detail.tasks[0].assignments.find((a) => a.memberId === memNd.memberId)!;
    const assMedia = detail.tasks[0].assignments.find((a) => a.memberId === memMedia.memberId)!;

    await assignmentAction(memNd, assNd.id, "accept", {});
    await assignmentAction(memMedia, assMedia.id, "decline", { reason: "Trùng lịch thi học kỳ" });

    const afterDecline = await getMissionDetail(head, m.id);
    expect(afterDecline.tasks[0].assignments.find((a) => a.id === assNd.id)?.status).toBe("ACCEPTED");
    expect(afterDecline.tasks[0].assignments.find((a) => a.id === assMedia.id)?.status).toBe("DECLINED");

    // Version conflict 409 khi hai quản lý sửa đồng thời
    const u1 = await updateMission(head, m.id, { version: 1, title: "Tên mới v2" });
    expect(u1.version).toBe(2);
    await expect(updateMission(deputy, m.id, { version: 1, title: "Ghi đè cũ" })).rejects.toMatchObject({ status: 409 });
  });

  it("Kịch bản 6: PUBLICATIONS_ONLY chốt mission nhưng không tự cộng KPI cho task chưa nghiệm thu", async () => {
    const due = new Date(Date.now() + 12 * 3600_000).toISOString();
    const m = await createMission(head, {
      groupId: groupBId,
      title: "Tin nhanh đăng ngay",
      description: "Hoàn thành theo link đăng tải",
      ownerId: head.memberId,
      deadline: due,
      completionMode: "PUBLICATIONS_ONLY",
      completionModeReason: "Tin thời sự phát nhanh",
      publicationChannels: [{ channelId: channelFbId, required: true, requiredCount: 1 }],
      tasks: [{ title: "Cập nhật ảnh tin nhanh", ownerTeamId: teamMediaId, deadline: due, assigneeIds: [memMedia.memberId] }],
    });

    const d = await getMissionDetail(head, m.id);
    await addPublicationLink(head, m.id, {
      requirementId: d.publications[0].id,
      url: "https://facebook.com/tnth/posts/99999",
      confirmChannel: true,
    });

    const closed = await missionLifecycleAction(head, m.id, "complete", {});
    expect(closed.status).toBe("COMPLETED");

    // Task chưa nghiệm thu vẫn giữ trạng thái ASSIGNED (không tự chuyển COMPLETED)
    const afterClose = await getMissionDetail(head, m.id);
    expect(afterClose.tasks[0].status).toBe("ASSIGNED");
  });

  it("Kịch bản 5: Đồng xác nhận sửa quy chế (01.02 cần 02 + 03) và nâng 01.02 → 01.01 cần 100% Bậc 03", async () => {
    const regProp = await proposeRegulationAmendment(acting, {
      title: "Quy chế v2",
      body: "Nội dung sửa đổi quy chế hoạt động Ban Biên tập phiên bản 2.",
      reason: "Cập nhật quy trình nghiệm thu",
    });

    // Mới có 1 phiếu DEPUTY -> vẫn PENDING
    const v1 = await castApprovalVote(deputy, regProp.approvalId, { decision: "APPROVE" });
    expect(v1.status).toBe("PENDING");
    await expect(applyApprovalRequest(acting, regProp.approvalId)).rejects.toThrow();

    // Phiếu thứ 2 từ TEAM_LEAD -> READY_TO_APPLY -> apply thành công!
    const v2 = await castApprovalVote(leadNd, regProp.approvalId, { decision: "APPROVE" });
    expect(v2.status).toBe("READY_TO_APPLY");
    const applied = await applyApprovalRequest(acting, regProp.approvalId);
    expect(applied.status).toBe("APPLIED");

    // Cho phép nhiều 01.01 (quyết định 02/12/2026): nâng 01.02 → 01.01 KHÔNG bị chặn khi đang có HEAD hiệu lực;
    // đề xuất nâng vẫn cần 100% cả 2 TEAM_LEAD (leadNd + leadMedia)
    const promo = await proposePromoteActingHead(deputy, {
      targetMemberId: acting.memberId,
      reason: "Chuyển giao chức vụ Trưởng Ban",
    });
    expect(promo.requiredTeamLeadCount).toBe(2);

    const pv1 = await castApprovalVote(leadNd, promo.approvalId, { decision: "APPROVE" });
    expect(pv1.status).toBe("PENDING");
    const pv2 = await castApprovalVote(leadMedia, promo.approvalId, { decision: "APPROVE" });
    expect(pv2.status).toBe("READY_TO_APPLY");

    const promoApplied = await applyApprovalRequest(deputy, promo.approvalId);
    expect(promoApplied.status).toBe("APPLIED");

    const promotedActor = await loadActorByMemberId(acting.memberId);
    expect(promotedActor?.role).toBe("HEAD");

    // Khôi phục lại để các test sau chạy bình thường
    await query("UPDATE members SET role = 'ACTING_HEAD' WHERE id = $1", [acting.memberId]);
    await query("UPDATE members SET activity_status = 'ACTIVE', access_enabled = true WHERE id = $1", [head.memberId]);
  });

  it("Kịch bản 7, 9, 10: Revoke phiên tức thời, nguồn lỗi fail-closed, Recurring idempotent, Bottleneck & Excel export", async () => {
    // Session revoke + nguồn khóa tài khoản
    const tok = await createSessionForMember(memMedia.memberId);
    expect(await resolveSessionActor(tok)).not.toBeNull();

    setMockPortalAccountStatus("1008", "LOCKED");
    expect(await resolveSessionActor(tok, { forceRecheck: true })).toBeNull();
    setMockPortalAccountStatus("1008", null);

    // Mất kết nối nguồn + forceRecheck -> fail-closed (503)
    const tokHead = await createSessionForMember(head.memberId);
    setMockPortalSourceDown(true);
    await expect(resolveSessionActor(tokHead, { forceRecheck: true })).rejects.toMatchObject({ status: 503 });
    setMockPortalSourceDown(false);

    // Revoke nội bộ có hiệu lực ngay
    const temp = await grantMemberAccess(head, { externalAccountId: "2002", role: "MEMBER", primaryTeamId: teamNdId });
    const tempTok = await createSessionForMember(temp.memberId);
    await revokeMemberAccess(head, temp.memberId, "Kết thúc công tác");
    expect(await resolveSessionActor(tempTok)).toBeNull();

    // Recurring schedule chạy 2 lần không tạo mission trùng
    const past = new Date(Date.now() - 60_000).toISOString();
    const sched = await query<{ id: string }>(
      `INSERT INTO recurring_schedules (name, group_id, template, frequency, interval_count, run_time, deadline_offset_hours, auto_assign, starts_at, next_run_at, creator_id)
       VALUES ('Lịch test tuần', $1, $2::jsonb, 'WEEKLY', 1, '08:00', 48, false, $3, $3, $4) RETURNING id`,
      [
        groupAId,
        JSON.stringify({
          title: "Báo cáo tuần tự động",
          ownerId: head.memberId,
          tasks: [{ title: "Tổng hợp số liệu", ownerTeamId: teamNdId, weight: 1, assigneeIds: [] }],
        }),
        past,
        head.memberId,
      ],
    );
    const run1 = await runScheduledJobs();
    const run2 = await runScheduledJobs();
    expect(run1.recurringMissionsCreated).toBeGreaterThanOrEqual(1);
    expect(run2.recurringMissionsCreated).toBe(0);
    const createdBySched = await query<{ id: string }>("SELECT id FROM missions WHERE schedule_id = $1", [sched[0].id]);
    expect(createdBySched.length).toBe(1);

    // Bottleneck + KPI finalize + Excel export mở được bằng ExcelJS và các nhiệm vụ cùng khối liên tiếp
    const bots = await detectBottlenecks(head);
    expect(Array.isArray(bots.items)).toBe(true);

    const kpiLive = await getKpiReport(head);
    const fin = await finalizeKpiPeriod(head, kpiLive.period.id, {
      allowPendingReviews: true,
      exceptionReason: "Chốt test integration",
    });
    expect(fin.status).toBe("FINALIZED");

    const xlsx = await generateReportWorkbook(head, { allTime: true });
    expect(xlsx.buffer.length).toBeGreaterThan(1000);
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(xlsx.buffer as unknown as ArrayBuffer);
    expect(wb.getWorksheet("Task & phân công")).toBeDefined();
    expect(wb.getWorksheet("KPI cá nhân")).toBeDefined();
    expect(wb.getWorksheet("Điểm nghẽn")).toBeDefined();
  });

  it("Kịch bản 11: Nhiều kênh đăng tải tùy chỉnh (OTHER), luồng giao 2 cấp qua Tổ trưởng (Bậc 03), tách task và báo cáo tải nhân sự theo phạm vi quyền", async () => {
    const otherCh = await query<{ id: string }>("SELECT id FROM publication_channels WHERE code = 'OTHER'");
    const otherChannelId = otherCh[0].id;
    const deadlineFuture = new Date(Date.now() + 48 * 3600_000).toISOString();

    // 1. Phó Ban (Bậc 02) tạo mission với 2 trang khác tùy chỉnh (kèm 1 bản trùng hoa/thường để test dedupe)
    //    và 2 task: Task 1 giao cho Tổ Nội dung (không chọn mem -> chờ Lead phân công); Task 2 giao trực tiếp cho Lead Nội dung
    const created = await createMission(deputy, {
      groupId: groupAId,
      title: "Chiến dịch phối hợp nhiều trang và giao qua Tổ trưởng",
      description: "Kiểm thử thêm nhiều trang khác + giao 2 cấp qua Bậc 03 + xem tải nhân sự",
      ownerId: deputy.memberId,
      deadline: deadlineFuture,
      completionMode: "TASKS_AND_PUBLICATIONS",
      publicationChannels: [
        { channelId: otherChannelId, customChannelName: "Fanpage Hội Sinh viên Việt Nam", required: true, requiredCount: 1 },
        { channelId: otherChannelId, customChannelName: "YouTube Thanh niên Trường học", required: true, requiredCount: 1 },
        { channelId: otherChannelId, customChannelName: "fanpage hội sinh viên việt nam", required: true, requiredCount: 1 },
      ],
      tasks: [
        { tempKey: "t1", title: "Bài viết tổng hợp (chờ Lead phân công)", ownerTeamId: teamNdId, deadline: deadlineFuture, weight: 2, assigneeIds: [] },
        { tempKey: "t2", title: "Bài phỏng vấn (giao thẳng Lead để chia)", ownerTeamId: teamNdId, deadline: deadlineFuture, weight: 2, assigneeIds: [leadNd.memberId] },
      ],
    });

    const detail = await getMissionDetail(leadNd, created.id);
    // Đúng 2 kênh tùy chỉnh sau dedupe
    expect(detail.publications.length).toBe(2);
    expect(detail.publications.map((p) => p.channelName).sort()).toEqual([
      "Khác: Fanpage Hội Sinh viên Việt Nam",
      "Khác: YouTube Thanh niên Trường học",
    ]);

    const t1 = detail.tasks.find((t) => t.title.includes("chờ Lead phân công"))!;
    const t2 = detail.tasks.find((t) => t.title.includes("giao thẳng Lead"))!;
    expect(t1.canManageTask).toBe(true);
    expect(t1.assignments.length).toBe(0);

    // Lead Nội dung thấy Task 1 trong delegationQueue và có thông báo TASK_AWAITING_DELEGATION; Lead Media KHÔNG thấy
    const myWorkLeadNd = await getMyWork(leadNd);
    expect(myWorkLeadNd.delegationQueue.some((d) => d.taskId === t1.id)).toBe(true);
    const myWorkLeadMedia = await getMyWork(leadMedia);
    expect(myWorkLeadMedia.delegationQueue.some((d) => d.taskId === t1.id)).toBe(false);

    const notifRows = await query<{ event_type: string }>(
      `SELECT event_type FROM notifications WHERE recipient_id = $1 AND target_id = $2`,
      [leadNd.memberId, created.id],
    );
    expect(notifRows.some((n) => n.event_type === "TASK_AWAITING_DELEGATION")).toBe(true);

    // Bảo mật: Lead Media hoặc MEMBER KHÔNG được phân công vào task của Tổ Nội dung
    await expect(assignTaskMembers(leadMedia, t1.id, { memberIds: [memMedia.memberId] })).rejects.toMatchObject({ status: 403 });
    await expect(assignTaskMembers(memNd, t1.id, { memberIds: [memNd.memberId] })).rejects.toMatchObject({ status: 403 });
    // Lead Nội dung cũng KHÔNG được gán mem của Tổ Media vào task của Tổ Nội dung
    await expect(assignTaskMembers(leadNd, t1.id, { memberIds: [memMedia.memberId] })).rejects.toMatchObject({ status: 403 });

    // Lead Nội dung phân công Task 1 cho memNd
    await assignTaskMembers(leadNd, t1.id, { memberIds: [memNd.memberId], note: "Em triển khai nhé" });
    const myWorkLeadNdAfter = await getMyWork(leadNd);
    expect(myWorkLeadNdAfter.delegationQueue.some((d) => d.taskId === t1.id)).toBe(false);

    // Lead Nội dung giao tiếp Task 2 (vốn giao thẳng cho Lead) xuống memNd -> assignment của Lead chuyển TRANSFERRED
    const leadT2Ass = t2.assignments.find((a) => a.memberId === leadNd.memberId)!;
    await assignTaskMembers(leadNd, t2.id, {
      memberIds: [memNd.memberId],
      replaceAssignmentIds: [leadT2Ass.id],
      note: "Giao tiếp từ Tổ trưởng xuống thành viên",
    });
    const detailAfterDelegate = await getMissionDetail(leadNd, created.id);
    const t2After = detailAfterDelegate.tasks.find((t) => t.id === t2.id)!;
    expect(t2After.assignments.find((a) => a.id === leadT2Ass.id)?.status).toBe("TRANSFERRED");
    expect(t2After.assignments.some((a) => a.memberId === memNd.memberId && a.status === "PENDING")).toBe(true);

    // Lead Nội dung tách thêm 1 task mới trong tổ mình; bị chặn nếu cố tách sang Tổ Media
    await expect(
      addTaskToMission(leadNd, created.id, {
        title: "Task sai tổ",
        ownerTeamId: teamMediaId,
        deadline: deadlineFuture,
      }),
    ).rejects.toMatchObject({ status: 403 });

    const splitTask = await addTaskToMission(leadNd, created.id, {
      title: "Rà soát câu chữ trước đăng",
      ownerTeamId: teamNdId,
      deadline: deadlineFuture,
      weight: 1,
      assigneeIds: [memNd.memberId],
    });
    expect(splitTask.code).toMatch(/-T3$/);

    // Kiểm tra báo cáo tải nhân sự (getMembersWorkload) & phân quyền nghiêm ngặt
    await expect(getMembersWorkload(memNd)).rejects.toMatchObject({ status: 403 });

    const workloadForLeadNd = await getMembersWorkload(leadNd);
    const leadVisibleIds = workloadForLeadNd.members.map((m) => m.memberId);
    expect(leadVisibleIds).toContain(memNd.memberId);
    expect(leadVisibleIds).not.toContain(memMedia.memberId);
    expect(leadVisibleIds).not.toContain(head.memberId);

    const memNdWorkload = workloadForLeadNd.members.find((m) => m.memberId === memNd.memberId)!;
    expect(memNdWorkload.counts.pending).toBeGreaterThanOrEqual(3);
    expect(memNdWorkload.activeTasks.length).toBeGreaterThanOrEqual(3);

    const workloadForHead = await getMembersWorkload(head);
    expect(workloadForHead.members.some((m) => m.memberId === memMedia.memberId)).toBe(true);

    // Danh bạ kèm workload ẩn workload của thành viên ngoài tổ đối với TEAM_LEAD
    const dirForLeadNd = await listMembersDirectory(leadNd, { includeWorkload: true });
    const mediaEntry = dirForLeadNd.find((m) => m.id === memMedia.memberId);
    const ndEntry = dirForLeadNd.find((m) => m.id === memNd.memberId);
    expect(mediaEntry?.workload).toBeNull();
    expect(ndEntry?.workload?.activeTotal).toBeGreaterThanOrEqual(3);
  });

  it("Kịch bản 12: Quy trình đăng ký xin dời deadline (duyệt giữ dấu vết / từ chối → chuyển người khác) và Tài khoản nội bộ (provider = local) cho thành viên không thuộc Đoàn trực thuộc", async () => {
    // --- Phần A: Tài khoản nội bộ trực tiếp (VD Tổ VietGENIUS) ---
    const vgTeam = await query<{ id: string }>("SELECT id FROM teams WHERE code = 'VIETGENIUS'");
    const teamVgId = vgTeam[0].id;

    // Không phải Bậc 01.01 (HEAD) không được tạo tài khoản nội bộ
    await expect(
      createLocalMember(deputy, {
        username: "khongduoc.tao",
        displayName: "Người Test",
        password: "Password@123",
        role: "MEMBER",
        primaryTeamId: teamVgId,
      }),
    ).rejects.toMatchObject({ status: 403 });

    // Bậc 01.01 tạo tài khoản nội bộ cho anh Trung Việt (Tổ VietGENIUS)
    const localCreated = await createLocalMember(head, {
      username: "trungviet.vg",
      displayName: "Nguyễn Trung Việt",
      password: "InitPassword@2026",
      email: "trungviet@example.com",
      currentOrg: "Cộng tác viên chuyên môn Tổ VietGENIUS",
      role: "MEMBER",
      primaryTeamId: teamVgId,
    });
    expect(localCreated.username).toBe("trungviet.vg");

    // Trùng username bị chặn 409
    await expect(
      createLocalMember(head, {
        username: "TRUNGVIET.VG",
        displayName: "Trùng tên",
        password: "InitPassword@2026",
        role: "MEMBER",
        primaryTeamId: teamVgId,
      }),
    ).rejects.toMatchObject({ status: 409 });

    // Mật khẩu băm scrypt xác minh chính xác
    const credRow = await query<{ password_hash: string }>(
      "SELECT password_hash FROM local_credentials WHERE member_id = $1",
      [localCreated.memberId],
    );
    expect(verifyPassword("InitPassword@2026", credRow[0].password_hash)).toBe(true);
    expect(verifyPassword("WrongPassword", credRow[0].password_hash)).toBe(false);

    // Phiên tài khoản nội bộ vẫn hoạt động ngay cả khi cổng thông tin ngoài mất kết nối (không bị portal recheck)
    const localToken = await createSessionForMember(localCreated.memberId);
    setMockPortalSourceDown(true);
    const localActor = await resolveSessionActor(localToken, { forceRecheck: true });
    expect(localActor).not.toBeNull();
    expect(localActor?.provider).toBe("local");
    setMockPortalSourceDown(false);

    // Thành viên nội bộ tự đổi mật khẩu
    await changeOwnLocalPassword(localActor!, "InitPassword@2026", "NewStrongPw@2026");
    const credAfterChange = await query<{ password_hash: string; must_change_password: boolean }>(
      "SELECT password_hash, must_change_password FROM local_credentials WHERE member_id = $1",
      [localCreated.memberId],
    );
    expect(verifyPassword("NewStrongPw@2026", credAfterChange[0].password_hash)).toBe(true);
    expect(credAfterChange[0].must_change_password).toBe(false);

    // HEAD đặt lại mật khẩu -> thu hồi ngay phiên cũ
    await resetLocalMemberPassword(head, localCreated.memberId, "ResetPw@2026");
    expect(await resolveSessionActor(localToken)).toBeNull();

    // --- Phần B: Quy trình xin dời deadline (Duyệt lưu dấu vết + Từ chối rồi chuyển giao) ---
    const deadline24h = new Date(Date.now() + 24 * 3600_000).toISOString();
    const deadline72h = new Date(Date.now() + 72 * 3600_000).toISOString();
    const deadline48h = new Date(Date.now() + 48 * 3600_000).toISOString();

    const mission = await createMission(deputy, {
      groupId: groupAId,
      title: "Nhiệm vụ kiểm thử đăng ký xin dời deadline",
      description: "Kiểm thử cả 2 nhánh: duyệt dời có dấu vết và từ chối để chuyển người khác",
      ownerId: deputy.memberId,
      deadline: deadline72h,
      tasks: [
        { tempKey: "e1", title: "Task xin dời được duyệt", ownerTeamId: teamNdId, deadline: deadline24h, weight: 2, assigneeIds: [memNd.memberId] },
        { tempKey: "e2", title: "Task xin dời bị từ chối", ownerTeamId: teamNdId, deadline: deadline24h, weight: 2, assigneeIds: [memNd.memberId] },
      ],
    });

    const mDetail = await getMissionDetail(leadNd, mission.id);
    const ass1 = mDetail.tasks[0].assignments[0];
    const ass2 = mDetail.tasks[1].assignments[0];
    const originalDeadline1 = ass1.originalDeadline;

    // 1. Mem gửi đơn xin dời Task 1 -> hiện trong extensionQueue của Lead Nội dung (không hiện ở Lead Media)
    const ext1 = await requestDeadlineExtension(memNd, ass1.id, {
      requestedDeadline: deadline48h,
      reason: "Trùng lịch thi giữa kỳ ở trường, xin dời thêm 24 giờ",
    });
    expect(ext1.status).toBe("PENDING");

    // Chặn gửi đơn trùng khi đã có đơn PENDING
    await expect(
      requestDeadlineExtension(memNd, ass1.id, {
        requestedDeadline: deadline72h,
        reason: "Gửi trùng lần hai",
      }),
    ).rejects.toMatchObject({ status: 409 });

    const leadNdWork = await getMyWork(leadNd);
    expect(leadNdWork.extensionQueue.some((e) => e.id === ext1.id)).toBe(true);
    const leadMediaWork = await getMyWork(leadMedia);
    expect(leadMediaWork.extensionQueue.some((e) => e.id === ext1.id)).toBe(false);

    // Chặn tự duyệt và chặn trưởng tổ khác duyệt
    await expect(resolveDeadlineExtension(memNd, ext1.id, "approve", {})).rejects.toMatchObject({ status: 403 });
    await expect(resolveDeadlineExtension(leadMedia, ext1.id, "approve", {})).rejects.toMatchObject({ status: 403 });

    // Lead Nội dung duyệt dời hạn -> giữ nguyên originalDeadline, cập nhật evaluationDeadline, bật cờ dấu vết & lưu deadline_history
    await resolveDeadlineExtension(leadNd, ext1.id, "approve", {
      approvedDeadline: deadline48h,
      note: "Đồng ý gia hạn 24h",
    });
    const afterApprove = await getMissionDetail(leadNd, mission.id);
    const ass1After = afterApprove.tasks[0].assignments[0];
    expect(ass1After.originalDeadline).toBe(originalDeadline1);
    expect(ass1After.evaluationDeadline).toBe(deadline48h);
    expect(ass1After.lateAgainstOriginalDeadline).toBe(true);
    expect(ass1After.extensionCount).toBe(1);
    expect(afterApprove.deadlineHistory.some((h) => h.assignmentId === ass1.id && h.approvedException)).toBe(true);

    // 2. Mem gửi đơn xin dời Task 2 -> Lead từ chối rồi chuyển giao cho thành viên khác trong tổ
    const ext2 = await requestDeadlineExtension(memNd, ass2.id, {
      requestedDeadline: deadline48h,
      reason: "Em bận đột xuất không kịp làm tối nay",
    });
    const rej = await resolveDeadlineExtension(leadNd, ext2.id, "reject", {
      note: "Bài cần lên sóng gấp, tổ sẽ phân người khác hỗ trợ",
    });
    expect(rej.status).toBe("REJECTED");

    // Sau khi từ chối, Lead chuyển giao Task 2 cho chính lead hoặc 1 mem khác trong tổ
    const memNd2 = await createLocalMember(head, {
      username: "ctv.noidung2",
      displayName: "Trần CTV Nội Dung",
      password: "Password@2026",
      role: "MEMBER",
      primaryTeamId: teamNdId,
    });
    await assignmentAction(leadNd, ass2.id, "transfer", {
      newMemberId: memNd2.memberId,
      reason: "Từ chối xin dời hạn — phân người khác kịp tiến độ",
    });

    const afterRejectTransfer = await getMissionDetail(leadNd, mission.id);
    expect(afterRejectTransfer.extensionRequests.find((e) => e.id === ext2.id)?.status).toBe("REJECTED");
    expect(afterRejectTransfer.tasks[1].assignments.some((a) => a.memberId === memNd2.memberId && a.status === "PENDING")).toBe(true);
  });

  it("Kịch bản 13: Toàn bộ luồng V2 (9 bậc, 03.02 cấp 05, trả lại tối đa 2 lần, Bậc 06 bảo mật, Thẩm tra ẩn danh, HĐĐH 5 ngày 2/3 & cảnh báo đỏ, Sáng kiến/Số liệu/KPI cộng, Kho Đồ họa)", async () => {
    const teamThamTraRes = await query<{ id: string }>(`SELECT id FROM teams WHERE code = 'THAM_TRA'`);
    const teamThamTraId = teamThamTraRes[0].id;

    // 1. Tạo các vai trò V2: 02.01 (DEPUTY_INSPECTOR), 03.02 (TEAM_DEPUTY), 04 Tổ Thẩm tra, 06 (OBSERVER)
    const inspCreated = await createLocalMember(head, {
      username: "phoban.thamtra",
      displayName: "Phó Ban Thẩm Tra",
      password: "Password@2026",
      role: "DEPUTY_INSPECTOR",
      primaryTeamId: teamThamTraId,
      primaryTeamTitle: "LEADER",
    });
    const tdCreated = await createLocalMember(head, {
      username: "topho.noidung",
      displayName: "Tổ Phó Nội Dung",
      password: "Password@2026",
      role: "TEAM_DEPUTY",
      primaryTeamId: teamNdId,
      primaryTeamTitle: "DEPUTY_LEADER",
    });
    const inspMemCreated = await createLocalMember(head, {
      username: "mem.thamtra",
      displayName: "Thành Viên Thẩm Tra",
      password: "Password@2026",
      role: "MEMBER",
      primaryTeamId: teamThamTraId,
    });
    const obsCreated = await createLocalMember(head, {
      username: "chuyenvien.tw",
      displayName: "Chuyên Viên TW Đoàn",
      password: "Password@2026",
      role: "OBSERVER",
      primaryTeamId: teamNdId,
    });

    const inspector = (await loadActorByMemberId(inspCreated.memberId))!;
    const teamDeputy = (await loadActorByMemberId(tdCreated.memberId))!;
    const inspMem = (await loadActorByMemberId(inspMemCreated.memberId))!;
    const observer = (await loadActorByMemberId(obsCreated.memberId))!;

    // 2. Bậc 03.02 cấp tài khoản Bậc 05 (COLLABORATOR) trong tổ mình OK, cấm cấp Bậc 04 hoặc tổ khác
    const ctvCreated = await createLocalMember(teamDeputy, {
      username: "ctv.moi.nd",
      displayName: "Cộng Tác Viên Nội Dung",
      password: "Password@2026",
      role: "COLLABORATOR",
      primaryTeamId: teamNdId,
    });
    await expect(
      createLocalMember(teamDeputy, {
        username: "mem.cam",
        displayName: "Cấm Cấp Bậc 04",
        password: "Password@2026",
        role: "MEMBER",
        primaryTeamId: teamNdId,
      }),
    ).rejects.toThrow();

    // Bậc 03.01 chuyển CTV (05) lên Thành viên (04) trong tổ mình
    await changeMemberRole(leadNd, ctvCreated.memberId, "MEMBER", "CTV hoàn thành xuất sắc thử việc");
    const promotedCtv = await loadActorByMemberId(ctvCreated.memberId);
    expect(promotedCtv?.role).toBe("MEMBER");

    // Hồ sơ thành viên mới: Đoàn viên / Đảng viên / Chức vụ Đoàn - Hội - Đội
    await updateMemberProfile(memNd, memNd.memberId, {
      isUnionMember: true,
      unionJoinedOn: "2020-03-26",
      isPartyMember: true,
      partyProbationaryOn: "2024-05-19",
      partyOfficialOn: "2025-05-19",
      youthUnionPosition: "Ủy viên BCH Đoàn trường",
    });
    const memDetail = await getMemberDetail(head, memNd.memberId);
    expect(memDetail.profile?.isUnionMember).toBe(true);
    expect(memDetail.profile?.isPartyMember).toBe(true);
    expect(memDetail.profile?.partyOfficialOn).toBe("2025-05-19");
    expect(memDetail.profile?.youthUnionPosition).toBe("Ủy viên BCH Đoàn trường");

    // 3. Nhiệm vụ V2 (chỉ đạo + Tuyệt mật) + Quy tắc trả lại tối đa 2 lần + Quyền Bậc 06 (OBSERVER)
    const due = new Date(Date.now() + 24 * 3600_000).toISOString();
    const mV2 = await createMission(head, {
      groupId: groupAId,
      title: "Nhiệm vụ V2 Tuyệt mật & Kiểm thử trả lại 2 lần",
      description: "Kiểm thử toàn diện V2",
      directiveAuthorities: ["Ban Bí thư Trung ương Đoàn", "Bí thư thứ nhất Trung ương Đoàn"],
      confidentiality: "TOP_SECRET",
      ownerId: head.memberId,
      deadline: due,
      tasks: [
        {
          tempKey: "tv2",
          title: "Biên tập sản phẩm V2",
          ownerTeamId: teamNdId,
          weight: 2,
          deadline: due,
          assigneeIds: [memNd.memberId],
        },
      ],
    });
    // Bậc 06 bị chặn xem nhiệm vụ chưa hoàn thành & bị chặn xem danh bạ/KPI
    await expect(getMissionDetail(observer, mV2.id)).rejects.toThrow();
    await expect(listMembersDirectory(observer)).rejects.toThrow();
    await expect(getKpiReport(observer)).rejects.toThrow();

    const mV2Detail = await getMissionDetail(leadNd, mV2.id);
    const taskV2 = mV2Detail.tasks[0];
    await assignmentAction(memNd, taskV2.assignments[0].id, "accept", {});

    // Nộp lần 1 -> Trả sửa lần 1
    const sub1 = await submitTaskProduct(memNd, taskV2.id, { note: "Bản 1", textContent: "Nội dung bản 1" });
    await reviewSubmissionVersion(leadNd, sub1.versionId, "REVISION_REQUIRED", { note: "Cần sửa bố cục" });
    const afterRev1 = await getMissionDetail(leadNd, mV2.id);
    expect(afterRev1.tasks[0].assignments[0].revisionCount).toBe(1);
    expect(afterRev1.tasks[0].assignments[0].needsReassignment).toBe(false);

    // Nộp lần 2 -> Trả sửa lần 2 -> Kích hoạt cảnh báo vượt 2 lần trả lại (needsReassignment = true)
    const sub2 = await submitTaskProduct(memNd, taskV2.id, { note: "Bản 2", textContent: "Nội dung bản 2" });
    await reviewSubmissionVersion(leadNd, sub2.versionId, "REVISION_REQUIRED", { note: "Vẫn chưa đạt, cần phân công lại" });
    const afterRev2 = await getMissionDetail(leadNd, mV2.id);
    expect(afterRev2.tasks[0].assignments[0].revisionCount).toBe(2);
    expect(afterRev2.tasks[0].assignments[0].needsReassignment).toBe(true);

    // Nộp bản đạt & hoàn thành nhiệm vụ -> Bậc 06 xem được kết quả đã duyệt nhưng KHÔNG thấy thông tin nội bộ
    const sub3 = await submitTaskProduct(memNd, taskV2.id, { note: "Bản hoàn thiện", textContent: "Nội dung hoàn thiện cuối cùng" });
    await reviewSubmissionVersion(leadNd, sub3.versionId, "APPROVED", { note: "Đạt chuẩn" });
    await missionLifecycleAction(head, mV2.id, "complete", {});

    const obsView = await getMissionDetail(observer, mV2.id);
    expect(obsView.observerMode).toBe(true);
    expect(obsView.confidentiality).toBe("TOP_SECRET");
    expect(obsView.directiveAuthorities).toContain("Ban Bí thư Trung ương Đoàn");
    expect(obsView.tasks[0].assignments).toHaveLength(0);
    expect(obsView.tasks[0].submissions).toHaveLength(1);
    expect(obsView.tasks[0].submissions[0].state).toBe("APPROVED");
    expect(obsView.comments).toHaveLength(0);
    expect(obsView.activities).toHaveLength(0);

    // 4. Phiếu ghi nhận thái độ bảo mật (Tổ Thẩm tra) + Trình Hồ sơ nhân sự ra HĐĐH
    const rep = await createConductReport(inspMem, {
      subjectMemberId: memMedia.memberId,
      issueSummary: "Chậm phản hồi tin nhắn điều phối chiến dịch nhiều lần",
      evidenceText: "Ảnh chụp lịch sử nhóm làm việc ngày 25/11",
      proposedSolution: "Nhắc nhở trực tiếp và theo dõi thêm 02 tuần",
    });

    // Chính người gửi (04 Tổ Thẩm tra) & Phó Ban thường (02.02) KHÔNG được xem lại phiếu đã gửi
    const inspMemList = await listConductReports(inspMem);
    expect(inspMemList.canViewAll).toBe(false);
    expect(inspMemList.reports).toHaveLength(0);
    expect(inspMemList.mySubmittedCount).toBeGreaterThanOrEqual(1);

    const deputyList = await listConductReports(deputy);
    expect(deputyList.canViewAll).toBe(false);
    expect(deputyList.reports).toHaveLength(0);

    // Bậc 02.01 xem đầy đủ tên người gửi & trình hồ sơ nhân sự ra HĐĐH
    const inspView = await listConductReports(inspector);
    expect(inspView.canViewAll).toBe(true);
    expect(inspView.reports.find((r) => r.id === rep.id)?.reporterName).toBe("Thành Viên Thẩm Tra");

    const dossier = await createCouncilItem(inspector, {
      itemType: "PERSONNEL_DOSSIER",
      title: "Hồ sơ nhân sự kiểm điểm thái độ làm việc",
      subjectMemberId: memMedia.memberId,
      inspectorProposal: "Đề xuất nhắc nhở rút kinh nghiệm cấp tổ",
      conductReportIds: [rep.id],
    });

    // 5. Góp ý mù & Ẩn danh trên HĐĐH + Cảnh báo đỏ quá 5 ngày (< 2/3) + Tự khóa khi >= 2/3 + Kết luận
    const depBeforeVote = await getCouncilItemDetail(deputy, dossier.id);
    expect(depBeforeVote.canViewOthersOpinions).toBe(false);
    expect(depBeforeVote.opinions).toHaveLength(0);
    // Ẩn danh tuyệt đối người gửi phiếu đối với 02.02!
    expect(depBeforeVote.linkedReports[0].reporterName).toBeNull();

    // 02.02 góp ý -> được mở xem ý kiến khác
    await submitCouncilOpinion(deputy, dossier.id, { choice: "AGREE", opinionText: "Đồng ý phương án nhắc nhở" });
    const depAfterVote = await getCouncilItemDetail(deputy, dossier.id);
    expect(depAfterVote.canViewOthersOpinions).toBe(true);
    expect(depAfterVote.opinions).toHaveLength(1);

    // Giả lập đã quá 5 ngày khi mới có 1 phiếu (< 2/3) -> RED_ALERT + danh sách thiếu đích danh cho 01.01-02.02
    await query(`UPDATE council_items SET opinion_deadline = now() - interval '1 hour' WHERE id = $1`, [dossier.id]);
    const evalRed = await evaluateCouncilItemDeadline(dossier.id);
    expect(evalRed.status).toBe("RED_ALERT");
    const headRedDetail = await getCouncilItemDetail(head, dossier.id);
    expect(headRedDetail.status).toBe("RED_ALERT");
    expect(headRedDetail.missingVoters.length).toBeGreaterThan(0);
    const leadRedDetail = await getCouncilItemDetail(leadNd, dossier.id);
    expect(leadRedDetail.missingVoters).toHaveLength(0);

    // Các thành viên HĐĐH còn lại góp ý đủ >= 2/3 -> tự khóa sang AWAITING_MEETING
    for (const voter of [head, acting, inspector, leadNd, leadMedia, teamDeputy]) {
      const cur = await getCouncilItemDetail(voter, dossier.id);
      if (cur.canSubmitOpinion && !cur.hasMyOpinion) {
        await submitCouncilOpinion(voter, dossier.id, { choice: "AGREE", opinionText: "Thống nhất đề xuất của 02.01" });
      }
    }
    const afterQuorum = await getCouncilItemDetail(head, dossier.id);
    expect(afterQuorum.status).toBe("AWAITING_MEETING");

    // 02.02 không được chốt kết luận; 02.01 chốt kết luận thành công -> COMPLETED
    await expect(concludeCouncilItem(deputy, dossier.id, "Cấm 02.02 chốt")).rejects.toThrow();
    await concludeCouncilItem(inspector, dossier.id, "Hội đồng điều hành thống nhất nhắc nhở rút kinh nghiệm cấp tổ.");
    const concluded = await getCouncilItemDetail(head, dossier.id);
    expect(concluded.status).toBe("COMPLETED");

    // 6. Sáng kiến chủ động, Số liệu KPI & Kho Đồ họa
    const ini = await createInitiative(memNd, {
      kind: "INITIATIVE",
      title: "Bộ mẫu bài đăng nhanh sự kiện trường học",
      description: "Giảm 50% thời gian thiết kế tin nóng",
      participantIds: [memMedia.memberId],
    });
    await reviewInitiative(leadNd, ini.id, { decision: "APPROVED", pointsLead: 2, pointsParticipant: 1, reviewNote: "Rất thực tế" });

    const mlog = await submitMetricLog(memNd, {
      title: "Duyệt tin bài cơ sở",
      metricUnit: "bài viết",
      quantity: 5,
      pointsPerUnit: 0.5,
    });
    expect(mlog.computedPoints).toBe(2.5);
    await reviewMetricLog(leadNd, mlog.id, "APPROVED");

    const graphic = await createGraphicAsset(leadNd, {
      title: "Logo Ban Biên tập TNTH chuẩn 2026",
      category: "LOGO",
      externalUrl: "https://drive.google.com/file/d/logo-tnth",
      tags: ["logo", "brand"],
    });
    expect(graphic.id).toBeTruthy();
    const graphicsForMem = await listGraphicAssets(memNd);
    expect(graphicsForMem.some((g) => g.id === graphic.id)).toBe(true);
    await expect(listGraphicAssets(observer)).rejects.toThrow();

    // Kiểm tra điểm cộng KPI V2 tự động phản ánh vào báo cáo KPI tháng (mở lại kỳ nếu Kịch bản trước đã chốt)
    const preKpi = await getKpiReport(head);
    if (preKpi.period.status === "FINALIZED") {
      await reopenKpiPeriod(head, preKpi.period.id, "Mở lại kỳ để cập nhật điểm cộng KPI V2");
    }
    const kpiV2 = await getKpiReport(head);
    const memNdKpi = kpiV2.members.find((m) => m.memberId === memNd.memberId)!;
    expect(memNdKpi.bonus.initiativePoints).toBe(2);
    expect(memNdKpi.bonus.metricPoints).toBe(2.5);
    const inspMemKpi = kpiV2.members.find((m) => m.memberId === inspMem.memberId)!;
    expect(inspMemKpi.bonus.conductReports).toBe(1);
    const inspectorKpi = kpiV2.members.find((m) => m.memberId === inspector.memberId)!;
    expect(inspectorKpi.bonus.councilSubmissions).toBe(1);
    expect(inspectorKpi.bonus.councilConclusions).toBe(1);
  });

  it("Kịch bản 14: Cấp Ban (01.01/01.02/02.02) không bắt buộc chọn tổ, chuyển tổ chính + thêm tổ phụ, lưu ngày hồ sơ chính xác, và task chạy song song / liên tiếp", async () => {
    // 1. Tạo Phó Ban 02.02 không thuộc tổ nào -> thành công; tạo MEMBER không tổ -> bị chặn 400
    const depNoTeam = await createLocalMember(head, {
      username: "phoban.khongto",
      displayName: "Phó Ban Cấp Ban",
      password: "Password@2026",
      role: "DEPUTY",
      primaryTeamId: null,
    });
    const depNoTeamDetail = await getMemberDetail(head, depNoTeam.memberId);
    expect(depNoTeamDetail.teams).toEqual([]);

    await expect(
      createLocalMember(head, {
        username: "mem.khongto",
        displayName: "Thành Viên Thiếu Tổ",
        password: "Password@2026",
        role: "MEMBER",
        primaryTeamId: null,
      }),
    ).rejects.toMatchObject({ status: 400, code: "PRIMARY_TEAM_REQUIRED" });

    // 2. Chuyển tổ chính & thêm tổ phụ cho thành viên; cho phép xóa sạch tổ với 01.01/02.02 nhưng cấm với MEMBER
    await updateMemberTeams(head, memNd.memberId, [
      { teamId: teamMediaId, isPrimary: true, teamTitle: "MEMBER" },
      { teamId: teamNdId, isPrimary: false, teamTitle: "MEMBER" },
    ]);
    const afterTeamSwap = await getMemberDetail(head, memNd.memberId);
    expect(afterTeamSwap.teams.find((t) => t.isPrimary)?.id).toBe(teamMediaId);
    expect(afterTeamSwap.teams.filter((t) => !t.isPrimary).map((t) => t.id)).toEqual([teamNdId]);

    await expect(updateMemberTeams(head, memNd.memberId, [])).rejects.toMatchObject({
      status: 400,
      code: "INVALID_PRIMARY_TEAM",
    });

    // Khôi phục memNd về Tổ Nội dung + thêm Tổ Media làm tổ phụ
    await updateMemberTeams(head, memNd.memberId, [
      { teamId: teamNdId, isPrimary: true, teamTitle: "MEMBER" },
      { teamId: teamMediaId, isPrimary: false, teamTitle: "MEMBER" },
    ]);

    // HEAD được phép bỏ hết tổ (Cấp Ban không thuộc tổ)
    await updateMemberTeams(head, deputy.memberId, []);
    const depCleared = await getMemberDetail(head, deputy.memberId);
    expect(depCleared.teams).toEqual([]);

    // 3. Lưu ngày tháng trên hồ sơ thành viên phải trả đúng ngày đã khai (không bị lệch múi giờ)
    const savedProfile = await updateMemberProfile(head, depNoTeam.memberId, {
      dob: "2001-05-15",
      joinedOn: "2026-12-02",
      isUnionMember: true,
      unionJoinedOn: "2017-03-26",
      isPartyMember: true,
      partyProbationaryOn: "2024-05-19",
      partyOfficialOn: "2025-05-19",
    });
    expect(savedProfile.profile?.dob).toBe("2001-05-15");
    expect(savedProfile.profile?.joinedOn).toBe("2026-12-02");
    expect(savedProfile.profile?.unionJoinedOn).toBe("2017-03-26");
    expect(savedProfile.profile?.partyProbationaryOn).toBe("2024-05-19");
    expect(savedProfile.profile?.partyOfficialOn).toBe("2025-05-19");

    // 4. Task chạy liên tiếp vs song song: chặn nộp trước khi task tiền nhiệm xong, mở khóa & báo TASK_UNBLOCKED khi xong, cho phép chuyển sang song song
    const due = new Date(Date.now() + 24 * 3600_000).toISOString();
    const seqMission = await createMission(head, {
      groupId: groupAId,
      title: "Nhiệm vụ kiểm thử chạy liên tiếp & song song",
      description: "Task 2 chạy liên tiếp sau Task 1; Task 3 tách thêm rồi chuyển song song",
      ownerId: head.memberId,
      deadline: due,
      tasks: [
        { tempKey: "s1", title: "Bước 1: Viết nội dung", ownerTeamId: teamNdId, deadline: due, assigneeIds: [memNd.memberId] },
        { tempKey: "s2", title: "Bước 2: Thiết kế theo bài viết", ownerTeamId: teamMediaId, deadline: due, assigneeIds: [memMedia.memberId], predecessorTempKeys: ["s1"] },
      ],
    });

    const seqDetail = await getMissionDetail(head, seqMission.id);
    const tStep1 = seqDetail.tasks[0];
    const tStep2 = seqDetail.tasks[1];
    expect(tStep1.isBlocked).toBe(false);
    expect(tStep2.isBlocked).toBe(true);

    // Bước 2 nhận việc rồi thử nộp sớm khi Bước 1 chưa hoàn thành -> bị chặn 409 TASK_BLOCKED_BY_PREDECESSOR
    await assignmentAction(memMedia, tStep2.assignments[0].id, "accept", {});
    await expect(
      submitTaskProduct(memMedia, tStep2.id, { textContent: "Nộp sớm trước khi có nội dung" }),
    ).rejects.toMatchObject({ status: 409, code: "TASK_BLOCKED_BY_PREDECESSOR" });

    // Hoàn thành & nghiệm thu Bước 1 -> Bước 2 tự mở khóa và gửi thông báo TASK_UNBLOCKED cho memMedia
    await assignmentAction(memNd, tStep1.assignments[0].id, "accept", {});
    const sub1 = await submitTaskProduct(memNd, tStep1.id, { textContent: "Đã hoàn thiện bài viết Bước 1" });
    await reviewSubmissionVersion(leadNd, sub1.versionId, "APPROVED", { note: "Đạt" });

    const afterStep1 = await getMissionDetail(head, seqMission.id);
    expect(afterStep1.tasks[1].isBlocked).toBe(false);

    const unblockedNotifs = await query<{ event_type: string }>(
      `SELECT event_type FROM notifications WHERE recipient_id = $1 AND target_id = $2 AND event_type = 'TASK_UNBLOCKED'`,
      [memMedia.memberId, seqMission.id],
    );
    expect(unblockedNotifs.length).toBe(1);

    // Tách thêm Task 3 phụ thuộc Task 2 -> đang bị khóa -> quản lý chuyển sang song song -> nộp được ngay!
    const tStep3 = await addTaskToMission(head, seqMission.id, {
      title: "Bước 3: Chuẩn bị caption đăng bài",
      ownerTeamId: teamNdId,
      deadline: due,
      assigneeIds: [memNd.memberId],
      predecessorTaskIds: [tStep2.id],
    });
    const withStep3 = await getMissionDetail(head, seqMission.id);
    const step3Obj = withStep3.tasks.find((t) => t.id === tStep3.id)!;
    expect(step3Obj.isBlocked).toBe(true);

    await assignmentAction(memNd, step3Obj.assignments[0].id, "accept", {});
    await expect(
      submitTaskProduct(memNd, tStep3.id, { textContent: "Nộp khi đang liên tiếp" }),
    ).rejects.toMatchObject({ status: 409, code: "TASK_BLOCKED_BY_PREDECESSOR" });

    // Chuyển Task 3 sang chạy song song (bỏ phụ thuộc) -> nộp thành công!
    await updateTaskDependencies(head, tStep3.id, []);
    const sub3 = await submitTaskProduct(memNd, tStep3.id, { textContent: "Nộp sau khi chuyển sang chạy song song" });
    expect(sub3.state).toBe("SUBMITTED");
  });

  it("Kịch bản 15 (V3): 11 bậc (07/08), Tổ Thẩm tra độc lập, 6 trường hồ sơ mới, Lịch họp + RSVP + Biên bản PDF + KPI Thư ký, Kho tài liệu 4 khối & Nhóm chat nội bộ", async () => {
    // 1. Tạo Bậc 07 (Chánh Thư ký) và Bậc 08 (Phó Chánh Thư ký) không cần chọn tổ
    const chiefSecCreated = await createLocalMember(head, {
      username: "chanh.thuky",
      displayName: "Chánh Thư Ký Bậc 07",
      password: "Password@2026",
      role: "CHIEF_SECRETARY",
      primaryTeamId: null,
    });
    const deputySecCreated = await createLocalMember(head, {
      username: "pho.thuky",
      displayName: "Phó Chánh Thư Ký Bậc 08",
      password: "Password@2026",
      role: "DEPUTY_SECRETARY",
      primaryTeamId: null,
    });
    const chiefSec = (await loadActorByMemberId(chiefSecCreated.memberId))!;
    const deputySec = (await loadActorByMemberId(deputySecCreated.memberId))!;
    expect(chiefSec.role).toBe("CHIEF_SECRETARY");
    expect(deputySec.role).toBe("DEPUTY_SECRETARY");

    // 2. Quy tắc độc lập Tổ Thẩm tra – Giám sát đối với Bậc 04 (MEMBER): cấm kiêm nhiệm thêm tổ khác
    const thamTraRow = await query<{ id: string }>(`SELECT id FROM teams WHERE code = 'THAM_TRA'`);
    const teamThamTraId = thamTraRow[0].id;
    const inspMemRow = await query<{ id: string }>(
      `SELECT m.id FROM members m
       JOIN team_memberships tm ON tm.member_id = m.id AND tm.team_id = $1 AND tm.effective_to IS NULL
       WHERE m.role = 'MEMBER' LIMIT 1`,
      [teamThamTraId],
    );
    const inspMemId = inspMemRow[0].id;
    await expect(
      updateMemberTeams(head, inspMemId, [
        { teamId: teamThamTraId, isPrimary: true, teamTitle: "MEMBER" },
        { teamId: teamNdId, isPrimary: false, teamTitle: "MEMBER" },
      ]),
    ).rejects.toMatchObject({ status: 400, code: "THAM_TRA_EXCLUSIVE_TEAM" });

    // 3. Lưu & đọc lại đầy đủ 6 trường hồ sơ thành viên V3
    const profV3 = await updateMemberProfile(head, chiefSec.memberId, {
      generalEducationLevel: "12/12",
      professionalQualification: "Cử nhân Luật Kinh tế",
      politicalTheoryLevel: "Trung cấp",
      foreignLanguages: [
        { kind: "CERTIFICATE", language: "Tiếng Anh", certificateType: "IELTS", score: "7.5", level: "C1 / Bậc 5", issuedDate: "2025-08-10" },
        { kind: "DEGREE", language: "Tiếng Nhật", level: "Cử nhân", issuedPlace: "ĐH Ngoại ngữ", issuedDate: "2025-06-20" },
      ],
      itCertificates: [{ certificateType: "IC3 Spark & MOS Expert", score: "950/1000", issuedPlace: "IIG Việt Nam", issuedDate: "2025-05-15" }],
      trainingCertificates: [
        { kind: "CHUNG_CHI", courseName: "Bồi dưỡng nghiệp vụ công tác Đoàn", issuer: "Học viện Thanh thiếu niên VN", issuedDate: "2026-03-26" },
      ],
    });
    expect(profV3.profile?.generalEducationLevel).toBe("12/12");
    expect(profV3.profile?.professionalQualification).toBe("Cử nhân Luật Kinh tế");
    expect(profV3.profile?.politicalTheoryLevel).toBe("Trung cấp");
    expect(profV3.profile?.foreignLanguages).toHaveLength(2);
    expect(profV3.profile?.itCertificates).toHaveLength(1);
    expect(profV3.profile?.trainingCertificates).toHaveLength(1);

    // 4. Lịch họp trực tuyến: tạo họp HĐĐH, họp Tổ, họp Toàn Ban; kiểm tra thành phần, RSVP, nộp biên bản PDF & KPI Thư ký
    const meetingTime = new Date(Date.now() + 2 * 3600_000).toISOString();
    const minutesDue = new Date(Date.now() + 26 * 3600_000).toISOString();

    const councilMt = await createMeeting(head, {
      title: "Họp Hội đồng điều hành định kỳ tháng 12",
      meetingType: "COUNCIL",
      scheduledAt: meetingTime,
      minutesDueAt: minutesDue,
      agenda: "Thống nhất kế hoạch tuyên truyền cuối năm",
      meetingUrl: "https://meet.google.com/abc-defg-hij",
    });

    // 03.01 không được tạo họp HĐĐH, nhưng được tạo họp Tổ của mình
    await expect(
      createMeeting(leadNd, { title: "Trái thẩm quyền", meetingType: "COUNCIL", scheduledAt: meetingTime }),
    ).rejects.toMatchObject({ status: 403 });

    const teamMt = await createMeeting(leadNd, {
      title: "Họp giao ban Tổ Xây dựng Nội dung",
      meetingType: "TEAM",
      teamId: teamNdId,
      scheduledAt: meetingTime,
      minutesDueAt: minutesDue,
    });

    const allHandsMt = await createMeeting(head, {
      title: "Họp toàn thể Ban Biên tập",
      meetingType: "ALL_HANDS",
      scheduledAt: meetingTime,
      minutesDueAt: minutesDue,
    });

    // Kiểm tra thành phần tham dự tự động: Bậc 07 trong COUNCIL, Bậc 08 trong TEAM, Bậc 06 (OBSERVER) bị loại khỏi ALL_HANDS
    const obsRow = await query<{ id: string }>(`SELECT id FROM members WHERE role = 'OBSERVER' LIMIT 1`);
    const observer = (await loadActorByMemberId(obsRow[0].id))!;

    const chiefMeetings = await listMeetings(chiefSec);
    expect(chiefMeetings.some((m) => m.id === councilMt.id)).toBe(true);
    expect(chiefMeetings.some((m) => m.id === allHandsMt.id)).toBe(true);

    const depSecMeetings = await listMeetings(deputySec);
    expect(depSecMeetings.some((m) => m.id === teamMt.id)).toBe(true);
    expect(depSecMeetings.some((m) => m.id === allHandsMt.id)).toBe(true);

    await expect(listMeetings(observer)).rejects.toMatchObject({ status: 403 });
    const allHandsParts = await query<{ member_id: string }>(
      `SELECT member_id FROM meeting_participants WHERE meeting_id = $1`,
      [allHandsMt.id],
    );
    expect(allHandsParts.some((p) => p.member_id === observer.memberId)).toBe(false);

    // RSVP: báo vắng không lý do bị chặn; có lý do thì chấp nhận; tham gia thì chấp nhận
    await expect(respondMeetingRsvp(chiefSec, councilMt.id, { status: "DECLINED", reason: "" })).rejects.toMatchObject({
      status: 400,
      code: "REASON_REQUIRED",
    });
    await respondMeetingRsvp(chiefSec, councilMt.id, { status: "ATTENDING" });
    await respondMeetingRsvp(memNd, teamMt.id, { status: "DECLINED", reason: "Bận lịch thi học kỳ tại trường" });

    // Tạo bản ghi file PDF giả lập cho biên bản cuộc họp
    const pdf1 = await query<{ id: string }>(
      `INSERT INTO files (private_storage_key, original_name, safe_mime, size_bytes, sha256, uploader_id, purpose, state)
       VALUES ('test/council-minutes.pdf', 'bien-ban-hddh.pdf', 'application/pdf', 1024, 'sha-c1', $1, 'MEETING_MINUTES', 'ACTIVE')
       RETURNING id`,
      [chiefSec.memberId],
    );
    const pdf2 = await query<{ id: string }>(
      `INSERT INTO files (private_storage_key, original_name, safe_mime, size_bytes, sha256, uploader_id, purpose, state)
       VALUES ('test/team-minutes.pdf', 'bien-ban-to.pdf', 'application/pdf', 1024, 'sha-t1', $1, 'MEETING_MINUTES', 'ACTIVE')
       RETURNING id`,
      [deputySec.memberId],
    );
    const nonPdf = await query<{ id: string }>(
      `INSERT INTO files (private_storage_key, original_name, safe_mime, size_bytes, sha256, uploader_id, purpose, state)
       VALUES ('test/notes.txt', 'notes.txt', 'text/plain', 120, 'sha-txt', $1, 'MEETING_MINUTES', 'ACTIVE')
       RETURNING id`,
      [chiefSec.memberId],
    );

    // Chặn sai cấp bậc thư ký & chặn file không phải PDF
    await expect(uploadMeetingMinutes(deputySec, councilMt.id, { fileId: pdf1[0].id })).rejects.toMatchObject({ status: 403 });
    await expect(uploadMeetingMinutes(chiefSec, teamMt.id, { fileId: pdf2[0].id })).rejects.toMatchObject({ status: 403 });
    await expect(uploadMeetingMinutes(chiefSec, councilMt.id, { fileId: nonPdf[0].id })).rejects.toMatchObject({
      status: 415,
      code: "INVALID_MINUTES_TYPE",
    });

    // Nộp biên bản PDF đúng thẩm quyền -> tự động hoàn thành cuộc họp + tự lưu Kho tài liệu + ghi nhận +1 KPI đúng hạn
    const upCouncil = await uploadMeetingMinutes(chiefSec, councilMt.id, { fileId: pdf1[0].id, note: "Đã thông qua 100%" });
    expect(upCouncil.status).toBe("COMPLETED");
    expect(upCouncil.minutesOnTime).toBe(true);

    const upTeam = await uploadMeetingMinutes(deputySec, teamMt.id, { fileId: pdf2[0].id });
    expect(upTeam.status).toBe("COMPLETED");
    expect(upTeam.minutesOnTime).toBe(true);

    const kpiV3 = await getKpiReport(head);
    const chiefKpi = kpiV3.members.find((m) => m.memberId === chiefSec.memberId)!;
    const depSecKpi = kpiV3.members.find((m) => m.memberId === deputySec.memberId)!;
    expect(chiefKpi.bonus.meetingMinutesOntime).toBe(1);
    expect(depSecKpi.bonus.meetingMinutesOntime).toBe(1);

    // 5. Kho tài liệu lưu trữ 4 khối: kiểm tra phân tầng bảo mật (07 xem cả 4 khối; 08 chỉ xem GENERAL_MINUTES; 06 bị chặn)
    const headArchive = await listArchiveDocuments(head);
    expect(headArchive.allowedBlocks).toEqual(["CONFIDENTIAL", "TOP_SECRET", "COUNCIL_MINUTES", "GENERAL_MINUTES"]);
    expect(headArchive.items.some((d) => d.id === upCouncil.archiveDocId && d.block === "COUNCIL_MINUTES")).toBe(true);
    expect(headArchive.items.some((d) => d.id === upTeam.archiveDocId && d.block === "GENERAL_MINUTES")).toBe(true);

    const chiefArchive = await listArchiveDocuments(chiefSec);
    expect(chiefArchive.allowedBlocks).toEqual(["CONFIDENTIAL", "TOP_SECRET", "COUNCIL_MINUTES", "GENERAL_MINUTES"]);
    // Hồ sơ nhân sự đã chốt ở Kịch bản 13 tự động lưu sang khối TOP_SECRET
    expect(chiefArchive.items.some((d) => d.block === "TOP_SECRET" && d.sourceType === "COUNCIL_ITEM")).toBe(true);

    const depSecArchive = await listArchiveDocuments(deputySec);
    expect(depSecArchive.allowedBlocks).toEqual(["GENERAL_MINUTES"]);
    expect(depSecArchive.items.every((d) => d.block === "GENERAL_MINUTES")).toBe(true);
    await expect(listArchiveDocuments(deputySec, { block: "TOP_SECRET" })).rejects.toMatchObject({ status: 403 });
    await expect(listArchiveDocuments(observer)).rejects.toMatchObject({ status: 403 });

    // Lưu nhiệm vụ đã hoàn thành từ Kịch bản 13 vào Kho tài liệu
    const completedMissionRow = await query<{ id: string }>(
      `SELECT id FROM missions WHERE status = 'COMPLETED' ORDER BY created_at DESC LIMIT 1`,
    );
    const archivedMission = await archiveCompletedMission(head, completedMissionRow[0].id, { block: "CONFIDENTIAL" });
    expect(archivedMission.block).toBe("CONFIDENTIAL");

    // Kiểm tra Chánh Thư ký (07) tải được tệp SUBMISSION đã lưu vào Khối Mật; Phó Chánh Thư ký (08) vẫn bị chặn 403
    const archivedSubFile = await query<{ id: string }>(
      `INSERT INTO files (private_storage_key, original_name, safe_mime, size_bytes, sha256, uploader_id, purpose, state)
       VALUES ('test/archived-sub.pdf', 'san-pham-mat.pdf', 'application/pdf', 512, 'sha-archsub1', $1, 'SUBMISSION', 'ACTIVE')
       RETURNING id`,
      [head.memberId],
    );
    await query(
      `UPDATE archive_documents SET file_ids = $1::jsonb WHERE id = $2`,
      [JSON.stringify([archivedSubFile[0].id]), archivedMission.id],
    );
    await expect(assertCanAccessFile(chiefSec, archivedSubFile[0].id)).resolves.toMatchObject({ id: archivedSubFile[0].id });
    await expect(assertCanAccessFile(deputySec, archivedSubFile[0].id)).rejects.toMatchObject({ status: 403 });

    // 6. Nhóm chat công việc nội bộ: 03.01 tạo nhóm có cả Bậc 06 (OBSERVER), nhắn tin + đính kèm tệp + 5 biểu cảm + cách ly ngoài nhóm
    await expect(createChatGroup(memNd, { name: "Không đủ quyền", memberIds: [] })).rejects.toMatchObject({ status: 403 });
    await expect(createChatGroup(observer, { name: "06 không được tạo", memberIds: [] })).rejects.toMatchObject({ status: 403 });

    const chatGroup = await createChatGroup(leadNd, {
      name: "Nhóm điều phối sự kiện thanh niên",
      description: "Phối hợp với Chuyên viên TW Đoàn và Chánh Thư ký",
      memberIds: [observer.memberId, chiefSec.memberId],
    });

    const obsGroups = await listChatGroups(observer);
    expect(obsGroups.some((g) => g.id === chatGroup.id)).toBe(true);

    // Bậc 06 gửi tin nhắn kèm tệp đính kèm CHAT_ATTACHMENT và thả 5 biểu cảm
    const chatFile = await query<{ id: string }>(
      `INSERT INTO files (private_storage_key, original_name, safe_mime, size_bytes, sha256, uploader_id, purpose, state)
       VALUES ('test/chat-doc.pdf', 'thong-bao-tw.pdf', 'application/pdf', 512, 'sha-chat1', $1, 'CHAT_ATTACHMENT', 'ACTIVE')
       RETURNING id`,
      [observer.memberId],
    );
    const msg = await sendChatMessage(observer, chatGroup.id, {
      body: "Đề nghị Ban Biên tập cập nhật tiến độ tin bài chiều nay nhé!",
      fileIds: [chatFile[0].id],
    });

    for (const rType of ["HEART", "LIKE", "HAHA", "SAD", "ANGRY"] as const) {
      const toggled = await toggleChatReaction(chiefSec, msg.id, rType);
      expect(toggled.active).toBe(true);
    }

    const thread = await listChatMessages(chiefSec, chatGroup.id);
    const savedMsg = thread.find((m) => m.id === msg.id)!;
    expect(savedMsg.reactions).toHaveLength(5);
    expect(savedMsg.attachments[0]?.id).toBe(chatFile[0].id);

    // Thành viên trong nhóm (07 & 06) tải được tệp CHAT_ATTACHMENT; người ngoài nhóm (memMedia) bị chặn hoàn toàn!
    await expect(assertCanAccessFile(chiefSec, chatFile[0].id)).resolves.toMatchObject({ id: chatFile[0].id });
    await expect(assertCanAccessFile(observer, chatFile[0].id)).resolves.toMatchObject({ id: chatFile[0].id });
    await expect(assertCanAccessFile(memMedia, chatFile[0].id)).rejects.toMatchObject({ status: 403 });
    await expect(listChatMessages(memMedia, chatGroup.id)).rejects.toMatchObject({ status: 403 });
    await expect(sendChatMessage(memMedia, chatGroup.id, { body: "Xen ngang" })).rejects.toMatchObject({ status: 403 });
  });

  it("Kịch bản 16: Chống lỗi 02.01 giao 3 tổ bị rơi về Tổ Thẩm tra, và hỗ trợ Hủy/Xóa task lỗi + Xóa vĩnh viễn nhiệm vụ đã hủy", async () => {
    const inspRow = await query<{ id: string }>(`SELECT id FROM members WHERE role = 'DEPUTY_INSPECTOR' LIMIT 1`);
    const inspector = (await loadActorByMemberId(inspRow[0].id))!;
    const thamTraRow = await query<{ id: string }>(`SELECT id FROM teams WHERE code = 'THAM_TRA'`);
    const teamThamTraId = thamTraRow[0].id;
    const vgRow = await query<{ id: string }>(`SELECT id FROM teams WHERE code = 'VIETGENIUS'`);
    const teamVgId = vgRow[0]?.id ?? teamMediaId;
    const due = new Date(Date.now() + 24 * 3600_000).toISOString();

    // 1. Gọi createMission với tasks rỗng (không truyền teamIds) PHẢI báo lỗi 400 TASKS_REQUIRED thay vì tự rơi về Tổ Thẩm tra của 02.01
    await expect(
      createMission(inspector, {
        groupId: groupAId,
        title: "Nhiệm vụ thiếu danh sách task",
        description: "Kiểm tra không tự fallback về Tổ Thẩm tra – Giám sát",
        ownerId: inspector.memberId,
        deadline: due,
        tasks: [],
      }),
    ).rejects.toMatchObject({ status: 400, code: "TASKS_REQUIRED" });

    // 2. 02.01 giao 3 task cho các tổ khác (không chọn Tổ Thẩm tra) -> mission chỉ chứa đúng các tổ được giao
    const multiMission = await createMission(inspector, {
      groupId: groupAId,
      title: "Chiến dịch phối hợp liên tổ",
      description: "02.01 giao việc cho 3 tổ chuyên môn khác, không giao Tổ Thẩm tra",
      ownerId: inspector.memberId,
      deadline: due,
      tasks: [
        { tempKey: "m1", title: "Chiến dịch phối hợp liên tổ — Tổ Xây dựng Nội dung", ownerTeamId: teamNdId, deadline: due, assigneeIds: [memNd.memberId] },
        { tempKey: "m2", title: "Chiến dịch phối hợp liên tổ — Tổ Media", ownerTeamId: teamMediaId, deadline: due, assigneeIds: [memMedia.memberId] },
        { tempKey: "m3", title: "Chiến dịch phối hợp liên tổ — Tổ VietGENIUS", ownerTeamId: teamVgId, deadline: due, assigneeIds: [] },
      ],
    });

    const multiDetail = await getMissionDetail(inspector, multiMission.id);
    expect(multiDetail.tasks).toHaveLength(3);
    expect(multiDetail.teams.some((t) => t.id === teamThamTraId)).toBe(false);
    expect(multiDetail.tasks.some((t) => t.ownerTeamId === teamThamTraId)).toBe(false);

    // 3. Chặn xóa task đang mở; sau khi hủy task -> xóa sạch task & đồng bộ mission_teams
    const task3 = multiDetail.tasks[2];
    await expect(deleteTask(head, task3.id)).rejects.toMatchObject({
      status: 409,
      code: "TASK_MUST_BE_CANCELLED_OR_DRAFT",
    });

    await cancelTask(head, task3.id, "Giao nhầm đầu việc cần loại bỏ");
    await deleteTask(head, task3.id, "Xóa task đã hủy cho gọn danh sách");

    const afterTaskDel = await getMissionDetail(head, multiMission.id);
    expect(afterTaskDel.tasks).toHaveLength(2);
    expect(afterTaskDel.tasks.some((t) => t.id === task3.id)).toBe(false);

    // 4. Chặn xóa nhiệm vụ đang mở; sau khi hủy nhiệm vụ -> HEAD xóa vĩnh viễn thành công & còn audit_logs
    await expect(deleteMission(head, multiMission.id)).rejects.toMatchObject({
      status: 409,
      code: "MISSION_MUST_BE_CANCELLED_OR_DRAFT",
    });

    await missionLifecycleAction(head, multiMission.id, "cancel", { reason: "Nhiệm vụ thử nghiệm có lỗi cần xóa" });
    const cancelledDetail = await getMissionDetail(head, multiMission.id);
    expect(cancelledDetail.permissions.canDelete).toBe(true);

    const delRes = await deleteMission(head, multiMission.id, "Xóa nhiệm vụ lỗi sau khi đã hủy");
    expect(delRes.deleted).toBe(true);

    await expect(getMissionDetail(head, multiMission.id)).rejects.toMatchObject({
      status: 404,
      code: "MISSION_NOT_FOUND",
    });

    const auditRows = await query<{ action: string }>(
      `SELECT action FROM audit_logs WHERE target_type = 'MISSION' AND target_id = $1 AND action = 'MISSION_DELETED'`,
      [multiMission.id],
    );
    expect(auditRows).toHaveLength(1);
  });

  it("Kịch bản 17: Lưu nháp nhiệm vụ -> chỉnh sửa đầy đủ thông tin nhiệm vụ & task (kể cả đổi tổ, đổi deadline không cần lý do) -> công bố giao nhiệm vụ", async () => {
    const due1 = new Date(Date.now() + 24 * 3600_000).toISOString();
    const due2 = new Date(Date.now() + 72 * 3600_000).toISOString();

    const draft = await createMission(head, {
      groupId: groupAId,
      title: "Bản nháp công bố danh hiệu Học sinh 3 tốt",
      description: "abc",
      ownerId: head.memberId,
      deadline: due1,
      saveAsDraft: true,
      tasks: [
        { tempKey: "d1", title: "Nháp task ban đầu", ownerTeamId: teamNdId, deadline: due1, weight: 1, assigneeIds: [memNd.memberId] },
      ],
    });

    const beforeEdit = await getMissionDetail(head, draft.id);
    expect(beforeEdit.status).toBe("DRAFT");
    expect(beforeEdit.tasks[0].status).toBe("DRAFT");

    // Sửa thông tin nhiệm vụ nháp (đổi tên, mô tả, bảo mật, chỉ đạo, deadline mới mà không cần deadlineReason)
    await updateMission(head, draft.id, {
      version: beforeEdit.version,
      title: "Công bố kết quả xét danh hiệu Học sinh 3 tốt cấp Trung ương",
      description: "Biên tập tin bài, bộ ảnh chúc mừng và đăng tải đồng loạt theo chỉ đạo",
      expectedOutcome: "01 bài tổng hợp + 05 ảnh chúc mừng",
      confidentiality: "CONFIDENTIAL",
      importance: "KEY",
      directiveAuthorities: ["Phó Trưởng Ban Công tác Thanh thiếu nhi phụ trách chính"],
      deadline: due2,
    });

    // Sửa trực tiếp task nháp: đổi tên, đổi tổ từ Nội dung -> Media, đổi trọng số, đổi sản phẩm yêu cầu & deadline
    const taskId = beforeEdit.tasks[0].id;
    await updateTask(head, taskId, {
      title: "Thiết kế bộ ấn phẩm chúc mừng Học sinh 3 tốt",
      deliverable: "Bộ 05 ảnh PNG + file Canva",
      ownerTeamId: teamMediaId,
      weight: 3,
      deadline: due2,
    });

    const afterEdit = await getMissionDetail(head, draft.id);
    expect(afterEdit.title).toBe("Công bố kết quả xét danh hiệu Học sinh 3 tốt cấp Trung ương");
    expect(afterEdit.confidentiality).toBe("CONFIDENTIAL");
    expect(afterEdit.importance).toBe("KEY");
    expect(afterEdit.teams.map((t) => t.id)).toEqual([teamMediaId]);
    expect(afterEdit.tasks[0].title).toBe("Thiết kế bộ ấn phẩm chúc mừng Học sinh 3 tốt");
    expect(afterEdit.tasks[0].ownerTeamId).toBe(teamMediaId);
    expect(afterEdit.tasks[0].weight).toBe(3);
    expect(afterEdit.tasks[0].deliverable).toBe("Bộ 05 ảnh PNG + file Canva");

    // Công bố (Giao nhiệm vụ ngay) từ bản nháp sau khi đã hoàn thiện
    const published = await assignDraftMission(head, draft.id);
    expect(published.status).toBe("ASSIGNED");
    const afterPublish = await getMissionDetail(head, draft.id);
    expect(afterPublish.status).toBe("ASSIGNED");
    expect(afterPublish.tasks[0].status).toBe("ASSIGNED");
  });

  it("Kịch bản 18: Avatar ở header, Chờ đăng tải không tính trễ hạn, file feedback khi trả sản phẩm, tách khối nhiệm vụ hàng loạt & nạp Excel", async () => {
    // 1. Upload avatar & cập nhật profile -> loadActorByMemberId trả về avatarFileId để header hiển thị ảnh
    const pngBytes = Buffer.from([
      0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d,
      0x49, 0x48, 0x44, 0x52, 0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01,
      0x08, 0x06, 0x00, 0x00, 0x00, 0x1f, 0x15, 0xc4, 0x89,
    ]);
    const avtFile = await saveUploadedFile({
      buffer: pngBytes,
      originalName: "avatar-head.png",
      purpose: "AVATAR",
      uploaderId: head.memberId,
    });
    await updateMemberProfile(head, head.memberId, { avatarFileId: avtFile.id });
    const reloadedHead = (await loadActorByMemberId(head.memberId))!;
    expect(reloadedHead.avatarFileId).toBe(avtFile.id);

    // 2. File feedback khi trả lại sản phẩm (REVISION_REQUIRED) + kiểm tra quyền tải file
    const futureDue = new Date(Date.now() + 3600_000).toISOString();
    const mFb = await createMission(head, {
      groupId: groupAId,
      title: "Nhiệm vụ kiểm thử feedback & chờ đăng tải",
      description: "Kiểm tra đính kèm tệp nhận xét và loại trừ Chờ đăng tải khỏi trễ hạn",
      ownerId: head.memberId,
      deadline: futureDue,
      completionMode: "TASKS_AND_PUBLICATIONS",
      publicationChannels: [{ channelId: channelFbId, required: true, requiredCount: 1 }],
      tasks: [
        { tempKey: "fb1", title: "Bài viết cần góp ý", ownerTeamId: teamNdId, deadline: futureDue, assigneeIds: [memNd.memberId] },
      ],
    });

    const dFb0 = await getMissionDetail(head, mFb.id);
    const tFb = dFb0.tasks[0];
    await assignmentAction(memNd, tFb.assignments[0].id, "accept", {});
    const subV1 = await submitTaskProduct(memNd, tFb.id, { textContent: "Bản nháp lần 1" });

    const fbPdf = await saveUploadedFile({
      buffer: Buffer.from("%PDF-1.7\nNhan xet sua bai chi tiet"),
      originalName: "nhan-xet-sua-bai.pdf",
      purpose: "REVIEW_FEEDBACK",
      uploaderId: leadNd.memberId,
    });

    await reviewSubmissionVersion(leadNd, subV1.versionId, "REVISION_REQUIRED", {
      note: "Chỉnh lại bố cục theo file góp ý đính kèm",
      feedbackFileIds: [fbPdf.id],
    });

    const dFb1 = await getMissionDetail(memNd, mFb.id);
    const v1Review = dFb1.tasks[0].submissions[0].review;
    expect(v1Review?.decision).toBe("REVISION_REQUIRED");
    expect(v1Review?.feedbackFiles.map((f) => f.id)).toEqual([fbPdf.id]);

    // Người thực hiện tải được file feedback, nhưng Bậc 06 (OBSERVER) bị chặn
    const canDownload = await assertCanAccessFile(memNd, fbPdf.id);
    expect(canDownload.id).toBe(fbPdf.id);
    const obsRow = await query<{ id: string }>(`SELECT id FROM members WHERE role = 'OBSERVER' LIMIT 1`);
    const obsActor = (await loadActorByMemberId(obsRow[0].id))!;
    await expect(assertCanAccessFile(obsActor, fbPdf.id)).rejects.toMatchObject({
      status: 403,
      code: "FILE_ACCESS_DENIED",
    });

    // 3. Nộp lại & duyệt -> chuyển sang AWAITING_PUBLICATION, giả lập đã qua hạn vẫn KHÔNG tính là trễ hạn!
    const subV2 = await submitTaskProduct(memNd, tFb.id, { textContent: "Bản hoàn thiện lần 2" });
    await reviewSubmissionVersion(leadNd, subV2.versionId, "APPROVED", { note: "Đạt yêu cầu" });
    await query(`UPDATE missions SET deadline_current = now() - interval '2 hours' WHERE id = $1`, [mFb.id]);

    const dAwaitPub = await getMissionDetail(head, mFb.id);
    expect(dAwaitPub.status).toBe("AWAITING_PUBLICATION");
    expect(dAwaitPub.isOverdue).toBe(false);

    const overdueList = await listMissions(head, { overdueOnly: true, limit: 100 });
    expect(overdueList.some((m) => m.id === mFb.id)).toBe(false);
    const allList = await listMissions(head, { search: "kiểm thử feedback", limit: 10 });
    expect(allList.find((m) => m.id === mFb.id)?.isOverdue).toBe(false);

    const dash = await getDashboardSummary(head);
    expect(dash.missions.overdue).toBe(overdueList.length);

    // 4. Tạo nhiệm vụ KHÔNG gán khối riêng -> tự vào khối "Nhiệm vụ lẻ", rồi tách/chuyển nhiều nhiệm vụ sang khối mới tạo trực tiếp
    const mSplit2 = await createMission(head, {
      groupId: null,
      title: "Nhiệm vụ lẻ cần tách sang khối chuyên đề",
      description: "Kiểm tra tạo nhiệm vụ không chọn khối (tự vào Nhiệm vụ lẻ) rồi tách thành khối riêng",
      ownerId: head.memberId,
      deadline: new Date(Date.now() + 48 * 3600_000).toISOString(),
      tasks: [
        { tempKey: "sp1", title: "Đầu việc tách khối", ownerTeamId: teamNdId, deadline: new Date(Date.now() + 48 * 3600_000).toISOString(), assigneeIds: [memNd.memberId] },
      ],
    });
    const mSplit2Initial = await getMissionDetail(head, mSplit2.id);
    expect(mSplit2Initial.groupName).toBe("Nhiệm vụ lẻ");

    const moved = await moveMissionsToGroup(head, {
      missionIds: [mFb.id, mSplit2.id],
      newGroupName: "Khối Chuyên đề Độc lập 2026",
    });
    expect(moved.createdNewGroup).toBe(true);
    expect(moved.movedCount).toBe(2);
    expect(moved.groupName).toBe("Khối Chuyên đề Độc lập 2026");

    const afterMove1 = await getMissionDetail(head, mFb.id);
    const afterMove2 = await getMissionDetail(head, mSplit2.id);
    expect(afterMove1.groupId).toBe(moved.groupId);
    expect(afterMove2.groupId).toBe(moved.groupId);

    // 5. Tải file Excel mẫu -> dryRun xem trước -> nạp chính thức vào DB (tự tạo khối mới)
    const templateBuf = await generateImportTemplateWorkbook();
    expect(templateBuf.length).toBeGreaterThan(1000);

    const previewRes = await importMissionsFromExcel(head, templateBuf, { dryRun: true });
    expect(previewRes.dryRun).toBe(true);
    if (previewRes.dryRun) {
      expect(previewRes.validCount).toBe(2);
      expect(previewRes.errorCount).toBe(0);
      expect(previewRes.newGroupNames).toContain("Chiến dịch Học sinh 3 tốt");
    }

    const importRes = await importMissionsFromExcel(head, templateBuf, { dryRun: false });
    expect(importRes.dryRun).toBe(false);
    if (!importRes.dryRun) {
      expect(importRes.createdCount).toBe(2);
      expect(importRes.groupsCreated).toBeGreaterThanOrEqual(1);
    }

    const importedList = await listMissions(head, { search: "Bộ ảnh truyền thông ngày 26/03", limit: 10 });
    expect(importedList).toHaveLength(1);
    expect(importedList[0].status).toBe("COMPLETED");
    expect(importedList[0].isOverdue).toBe(false);
  });
});
