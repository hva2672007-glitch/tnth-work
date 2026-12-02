import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { execSql, query, resetDbForTests } from "@/server/db";
import { runScheduledJobs } from "@/server/jobs/runner";
import { deliverPendingEmails, type MailMessage, type MailTransport } from "@/server/notifications/email";
import { createNotification } from "@/server/notifications/service";

let portalMember!: string;
let localMember!: string;
let noEmailMember!: string;
let revokedMember!: string;

class FakeTransport implements MailTransport {
  sent: MailMessage[] = [];
  failWith: string | null = null;
  async sendMail(message: MailMessage) {
    if (this.failWith) throw new Error(this.failWith);
    this.sent.push(message);
    return { messageId: `fake-${this.sent.length}` };
  }
}

async function addMember(code: string, provider: string, externalId: string, name: string, email = "", enabled = true) {
  const rows = await query<{ id: string }>(
    `INSERT INTO members (member_code, provider, external_account_id, username, display_name, role, access_enabled)
     VALUES ($1, $2, $3, $4, $5, 'MEMBER', $6) RETURNING id`,
    [code, provider, externalId, code.toLowerCase(), name, enabled],
  );
  await query("INSERT INTO member_profiles (member_id, full_name, email) VALUES ($1, $2, $3)", [rows[0].id, name, email]);
  return rows[0].id;
}

async function notify(recipientId: string, eventType = "TASK_ASSIGNED", title = "Bạn được giao task T-01") {
  await createNotification({
    recipientId,
    eventType,
    targetType: "MISSION",
    title,
    message: "Task <b>Viết bài</b> (NV-01) cần bạn thực hiện.",
    link: "/missions/abc",
  });
  const rows = await query<{ id: string }>(
    "SELECT id FROM notifications WHERE recipient_id = $1 ORDER BY created_at DESC LIMIT 1",
    [recipientId],
  );
  return rows[0].id;
}

async function emailState(id: string) {
  const rows = await query<{ email_status: string; email_attempts: number; email_error: string | null }>(
    "SELECT email_status, email_attempts, email_error FROM notifications WHERE id = $1",
    [id],
  );
  return rows[0];
}

beforeAll(async () => {
  process.env.APP_ENV = "test";
  process.env.DATABASE_URL = "pglite://memory";
  process.env.PORTAL_AUTH_MODE = "shared";
  process.env.APP_URL = "https://work.example.vn";
  process.env.MAIL_FROM = "Ban Biên tập <lienhe@example.vn>";

  await resetDbForTests();
  const dir = path.resolve(process.cwd(), "db/migrations");
  for (const f of readdirSync(dir).filter((x) => x.endsWith(".sql")).sort()) {
    await execSql(readFileSync(path.join(dir, f), "utf8"));
  }
  await execSql(`CREATE TABLE portal_accounts (
    id TEXT PRIMARY KEY, username TEXT, email TEXT, password_hash TEXT, status TEXT, display_name TEXT)`);
  await query("INSERT INTO portal_accounts VALUES ('77', 'cong.vien', 'congvien@example.vn', 'x', 'ACTIVE', 'Cổng Viên')");

  // Tài khoản cổng: ưu tiên email đăng nhập của cổng, không dùng email hồ sơ
  portalMember = await addMember("BBT-101", "tnth", "77", "Cổng Viên", "hoso@example.vn");
  localMember = await addMember("BBT-102", "local", "local:noi.bo", "Nội Bộ", "noibo@example.vn");
  noEmailMember = await addMember("BBT-103", "local", "local:khong.email", "Không Email");
  revokedMember = await addMember("BBT-104", "local", "local:bi.thu.hoi", "Bị Thu Hồi", "thuhoi@example.vn", false);
});

beforeEach(async () => {
  await query("DELETE FROM notifications");
});

afterAll(async () => {
  await resetDbForTests();
});

describe("Gửi thông báo qua email", () => {
  it("chỉ thông báo cần hành động mới vào hàng chờ email", async () => {
    const assigned = await notify(localMember, "TASK_ASSIGNED");
    const completed = await notify(localMember, "MISSION_COMPLETED");
    expect((await emailState(assigned)).email_status).toBe("PENDING");
    expect((await emailState(completed)).email_status).toBe("NONE");
  });

  it("gửi đúng người, đúng địa chỉ, link tuyệt đối, nội dung được escape", async () => {
    const a = await notify(portalMember);
    const b = await notify(localMember);
    const c = await notify(noEmailMember);
    const d = await notify(revokedMember);
    const read = await notify(localMember, "DEADLINE_APPROACHING", "Sắp đến hạn");
    await query("UPDATE notifications SET read_at = now() WHERE id = $1", [read]);

    const mail = new FakeTransport();
    const report = await deliverPendingEmails(mail);
    expect(report).toMatchObject({ enabled: true, sent: 2, skipped: 3, retrying: 0, failed: 0 });

    expect(mail.sent.map((m) => m.to).sort()).toEqual(["congvien@example.vn", "noibo@example.vn"]);
    const first = mail.sent.find((m) => m.to === "congvien@example.vn")!;
    expect(first.from).toBe("Ban Biên tập <lienhe@example.vn>");
    expect(first.subject).toBe("[BBT TNTH] Bạn được giao task T-01");
    expect(first.text).toContain("https://work.example.vn/missions/abc");
    expect(first.html).toContain("&lt;b&gt;Viết bài&lt;/b&gt;");
    expect(first.html).not.toContain("<b>Viết bài");

    expect((await emailState(a)).email_status).toBe("SENT");
    expect((await emailState(b)).email_status).toBe("SENT");
    expect(await emailState(c)).toMatchObject({ email_status: "SKIPPED", email_error: "NO_EMAIL" });
    expect(await emailState(d)).toMatchObject({ email_status: "SKIPPED", email_error: "MEMBER_INACTIVE" });
    expect(await emailState(read)).toMatchObject({ email_status: "SKIPPED", email_error: "READ_ON_WEB" });

    // Không gửi lại lần hai
    const again = await deliverPendingEmails(mail);
    expect(again.sent).toBe(0);
    expect(mail.sent).toHaveLength(2);
  });

  it("lỗi máy chủ thư: chờ rồi thử lại, quá 5 lần thì dừng", async () => {
    const id = await notify(localMember);
    const mail = new FakeTransport();
    mail.failWith = "421 Service not available";

    const r1 = await deliverPendingEmails(mail);
    expect(r1).toMatchObject({ retrying: 1, lastError: "421 Service not available" });
    expect(await emailState(id)).toMatchObject({ email_status: "PENDING", email_attempts: 1 });

    // Chưa hết thời gian chờ thì không thử lại
    await deliverPendingEmails(mail);
    expect((await emailState(id)).email_attempts).toBe(1);

    // Đến lượt thử thứ 5 vẫn lỗi → FAILED
    await query(
      "UPDATE notifications SET email_attempts = 4, email_last_attempt_at = now() - interval '2 hours' WHERE id = $1",
      [id],
    );
    const r2 = await deliverPendingEmails(mail);
    expect(r2.failed).toBe(1);
    expect((await emailState(id)).email_status).toBe("FAILED");

    // Máy chủ thư hồi phục: thông báo mới gửi bình thường
    mail.failWith = null;
    await notify(localMember);
    expect((await deliverPendingEmails(mail)).sent).toBe(1);
  });

  it("chưa cấu hình SMTP thì giữ hàng chờ; quá 12 giờ thì bỏ", async () => {
    const id = await notify(localMember);
    const off = await deliverPendingEmails(null);
    expect(off.enabled).toBe(false);
    expect((await emailState(id)).email_status).toBe("PENDING");

    await query("UPDATE notifications SET created_at = now() - interval '13 hours' WHERE id = $1", [id]);
    const r = await deliverPendingEmails(new FakeTransport());
    expect(r.expired).toBe(1);
    expect((await emailState(id)).email_status).toBe("EXPIRED");
  });

  it("lượt chạy bị dừng giữa chừng: thư SENDING được nhận lại sau 10 phút", async () => {
    const id = await notify(localMember);
    await query(
      "UPDATE notifications SET email_status = 'SENDING', email_attempts = 1, email_last_attempt_at = now() - interval '11 minutes' WHERE id = $1",
      [id],
    );
    const mail = new FakeTransport();
    expect((await deliverPendingEmails(mail)).sent).toBe(1);
    expect((await emailState(id)).email_status).toBe("SENT");
  });

  it("tác vụ định kỳ gửi email trong cùng lượt chạy", async () => {
    await notify(localMember, "DEADLINE_OVERDUE", "Quá hạn nộp sản phẩm (T-01)");
    const mail = new FakeTransport();
    const report = await runScheduledJobs(new Date(), { mailTransport: mail });
    expect(report.emailsSent).toBe(1);
    expect(report.errors).toEqual([]);
    expect(mail.sent[0].subject).toBe("[BBT TNTH] Quá hạn nộp sản phẩm (T-01)");
  });
});
