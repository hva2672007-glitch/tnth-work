import nodemailer from "nodemailer";
import { getConfig } from "@/server/config";
import { query } from "@/server/db";

/**
 * Gửi email cho các thông báo quan trọng (EMAIL_EVENT_TYPES) qua SMTP dùng chung với cổng thông tin
 * (SMTP_HOST/PORT/USER/PASS, MAIL_FROM — cùng hộp thư lienhe@ mà web chính đang dùng).
 *
 * Không gửi ngay trong request: thông báo được đánh dấu PENDING, tác vụ định kỳ mỗi phút gửi theo lô.
 * Nhờ vậy SMTP chậm/lỗi không làm chậm thao tác giao việc, và lỗi tạm thời được gửi lại tự động.
 */

const BATCH_SIZE = 40;
const MAX_ATTEMPTS = 5;
/** Thông báo cũ hơn mức này không gửi email nữa (vd SMTP hỏng cả ngày rồi mới sửa) */
const EXPIRE_HOURS = 12;
/** Lượt chạy bị dừng giữa chừng để lại SENDING: sau khoảng này lượt khác nhận lại */
const STALE_SENDING_MINUTES = 10;

export interface MailMessage {
  from: string;
  to: string;
  subject: string;
  text: string;
  html: string;
}

export interface MailTransport {
  sendMail(message: MailMessage): Promise<unknown>;
  verify?(): Promise<unknown>;
  close?(): void;
}

export interface EmailDeliveryReport {
  enabled: boolean;
  sent: number;
  skipped: number;
  retrying: number;
  failed: number;
  expired: number;
  lastError: string | null;
}

export function emailConfigured(): boolean {
  if ((process.env.EMAIL_NOTIFICATIONS ?? "on").toLowerCase() === "off") return false;
  return Boolean(process.env.SMTP_HOST && process.env.SMTP_USER && process.env.SMTP_PASS);
}

export function mailFrom(): string {
  return process.env.MAIL_FROM?.trim() || process.env.SMTP_USER || "";
}

export function createSmtpTransport(): MailTransport | null {
  if (!emailConfigured()) return null;
  const port = Number(process.env.SMTP_PORT ?? 465);
  return nodemailer.createTransport({
    host: process.env.SMTP_HOST,
    port,
    secure: port === 465,
    auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS },
    // Một kết nối dùng lại cho cả lô; không để lượt chạy treo vì máy chủ thư
    pool: true,
    maxConnections: 1,
    connectionTimeout: 10_000,
    greetingTimeout: 10_000,
    socketTimeout: 30_000,
  });
}

function escapeHtml(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
}

/** Đường dẫn trong thông báo luôn là đường dẫn nội bộ của web; chặn mọi URL ngoài. */
function absoluteLink(link: string): string {
  const appUrl = getConfig().appUrl.replace(/\/+$/, "");
  const safePath = link.startsWith("/") && !link.startsWith("//") ? link : "/";
  return `${appUrl}${safePath}`;
}

export function buildNotificationEmail(input: {
  to: string;
  recipientName: string;
  title: string;
  message: string;
  link: string;
}): MailMessage {
  const url = absoluteLink(input.link);
  const footer =
    "Email tự động từ Web Phân công Ban Biên tập Thanh niên Trường học. Vui lòng không trả lời email này.";
  const text = [
    `Chào ${input.recipientName},`,
    "",
    input.title,
    input.message,
    "",
    `Xem chi tiết: ${url}`,
    "",
    "—",
    footer,
  ].join("\n");
  const html = `<!doctype html><html><body style="margin:0;padding:24px;background:#f1f5f9;font-family:Arial,Helvetica,sans-serif;color:#0f172a">
<div style="max-width:560px;margin:0 auto;background:#ffffff;border-radius:8px;padding:24px;border:1px solid #e2e8f0">
<p style="margin:0 0 12px">Chào ${escapeHtml(input.recipientName)},</p>
<p style="margin:0 0 8px;font-size:16px;font-weight:bold">${escapeHtml(input.title)}</p>
<p style="margin:0 0 20px;line-height:1.5">${escapeHtml(input.message)}</p>
<p style="margin:0 0 20px"><a href="${escapeHtml(url)}" style="display:inline-block;background:#2563eb;color:#ffffff;text-decoration:none;padding:10px 18px;border-radius:6px;font-weight:bold">Xem chi tiết</a></p>
<p style="margin:0;font-size:12px;color:#64748b">${escapeHtml(footer)}</p>
</div></body></html>`;
  return {
    from: mailFrom(),
    to: input.to,
    subject: `[BBT TNTH] ${input.title}`,
    text,
    html,
  };
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

interface ClaimedRow {
  id: string;
  email_attempts: number;
  title: string;
  message: string;
  link: string;
  read_at: Date | null;
  display_name: string;
  provider: string;
  external_account_id: string;
  access_enabled: boolean;
  activity_status: string;
  archived_at: Date | null;
  profile_email: string;
}

/** Email nhận: tài khoản cổng thông tin dùng email đăng nhập của cổng; tài khoản nội bộ dùng email hồ sơ. */
async function resolveRecipientEmails(rows: ClaimedRow[]): Promise<Map<string, string>> {
  const result = new Map<string, string>();
  const portalIds = [
    ...new Set(rows.filter((r) => r.provider === "tnth").map((r) => r.external_account_id)),
  ];
  const portalEmails = new Map<string, string>();
  if (portalIds.length > 0 && getConfig().portalAuthMode === "shared") {
    const accounts = await query<{ id: string; email: string | null }>(
      `SELECT id, email FROM portal_accounts WHERE id = ANY($1::text[])`,
      [portalIds],
    );
    for (const a of accounts) if (a.email) portalEmails.set(a.id, a.email.trim());
  }
  for (const r of rows) {
    const candidates = [
      r.provider === "tnth" ? portalEmails.get(r.external_account_id) : undefined,
      r.profile_email?.trim(),
    ];
    const email = candidates.find((e) => e && EMAIL_RE.test(e));
    if (email) result.set(r.id, email);
  }
  return result;
}

async function finish(
  id: string,
  status: "SENT" | "SKIPPED" | "PENDING" | "FAILED",
  error: string | null,
): Promise<void> {
  await query(
    `UPDATE notifications
     SET email_status = $2,
         email_error = $3,
         email_sent_at = CASE WHEN $2 = 'SENT' THEN now() ELSE email_sent_at END
     WHERE id = $1`,
    [id, status, error],
  );
}

/**
 * Gửi một lô email đang chờ. An toàn khi hai lượt chạy chồng nhau (nhận việc bằng FOR UPDATE SKIP LOCKED).
 * Lỗi gửi được thử lại với thời gian chờ tăng dần (2, 4, 8, 16 phút), quá 5 lần thì FAILED.
 */
export async function deliverPendingEmails(transport?: MailTransport | null): Promise<EmailDeliveryReport> {
  const report: EmailDeliveryReport = {
    enabled: false,
    sent: 0,
    skipped: 0,
    retrying: 0,
    failed: 0,
    expired: 0,
    lastError: null,
  };

  const expired = await query<{ id: string }>(
    `UPDATE notifications SET email_status = 'EXPIRED'
     WHERE email_status IN ('PENDING', 'SENDING')
       AND created_at < now() - ($1 || ' hours')::interval
     RETURNING id`,
    [String(EXPIRE_HOURS)],
  );
  report.expired = expired.length;

  const mailer = transport === undefined ? createSmtpTransport() : transport;
  if (!mailer) return report;
  report.enabled = true;

  try {
    const claimed = await query<{ id: string }>(
      `UPDATE notifications
       SET email_status = 'SENDING', email_attempts = email_attempts + 1, email_last_attempt_at = now()
       WHERE id IN (
         SELECT id FROM notifications
         WHERE (email_status = 'PENDING'
                AND (email_last_attempt_at IS NULL
                     OR email_last_attempt_at < now() - make_interval(mins => LEAST(60, power(2, email_attempts)::int))))
            OR (email_status = 'SENDING'
                AND email_last_attempt_at < now() - ($2 || ' minutes')::interval)
         ORDER BY created_at
         LIMIT $1
         FOR UPDATE SKIP LOCKED
       )
       RETURNING id`,
      [BATCH_SIZE, String(STALE_SENDING_MINUTES)],
    );
    if (claimed.length === 0) return report;

    const rows = await query<ClaimedRow>(
      `SELECT n.id, n.email_attempts, n.title, n.message, n.link, n.read_at,
              m.display_name, m.provider, m.external_account_id, m.access_enabled, m.activity_status, m.archived_at,
              COALESCE(mp.email, '') AS profile_email
       FROM notifications n
       JOIN members m ON m.id = n.recipient_id
       LEFT JOIN member_profiles mp ON mp.member_id = m.id
       WHERE n.id = ANY($1::uuid[])
       ORDER BY n.created_at`,
      [claimed.map((c) => c.id)],
    );
    const emails = await resolveRecipientEmails(rows);

    for (const row of rows) {
      if (row.archived_at || !row.access_enabled || row.activity_status === "INACTIVE") {
        await finish(row.id, "SKIPPED", "MEMBER_INACTIVE");
        report.skipped++;
        continue;
      }
      if (row.read_at) {
        await finish(row.id, "SKIPPED", "READ_ON_WEB");
        report.skipped++;
        continue;
      }
      const to = emails.get(row.id);
      if (!to) {
        await finish(row.id, "SKIPPED", "NO_EMAIL");
        report.skipped++;
        continue;
      }
      try {
        await mailer.sendMail(
          buildNotificationEmail({
            to,
            recipientName: row.display_name,
            title: row.title,
            message: row.message,
            link: row.link,
          }),
        );
        await finish(row.id, "SENT", null);
        report.sent++;
      } catch (err) {
        const message = (err instanceof Error ? err.message : String(err)).slice(0, 500);
        report.lastError = message;
        if (row.email_attempts >= MAX_ATTEMPTS) {
          await finish(row.id, "FAILED", message);
          report.failed++;
        } else {
          await finish(row.id, "PENDING", message);
          report.retrying++;
        }
      }
    }
    return report;
  } finally {
    if (transport === undefined) mailer.close?.();
  }
}

/** Kiểm tra cấu hình SMTP (đăng nhập máy chủ thư, không gửi thư). */
export async function verifySmtp(): Promise<void> {
  const mailer = createSmtpTransport();
  if (!mailer) throw new Error("SMTP_NOT_CONFIGURED — thiếu SMTP_HOST/SMTP_USER/SMTP_PASS hoặc EMAIL_NOTIFICATIONS=off");
  try {
    await mailer.verify?.();
  } finally {
    mailer.close?.();
  }
}

/** Gửi một email thử tới địa chỉ chỉ định (dùng khi vận hành: `node scripts/jobs.cjs --test-email <địa chỉ>`). */
export async function sendTestEmail(to: string): Promise<void> {
  if (!EMAIL_RE.test(to)) throw new Error("Địa chỉ email không hợp lệ.");
  const mailer = createSmtpTransport();
  if (!mailer) throw new Error("SMTP_NOT_CONFIGURED — thiếu SMTP_HOST/SMTP_USER/SMTP_PASS hoặc EMAIL_NOTIFICATIONS=off");
  try {
    await mailer.sendMail(
      buildNotificationEmail({
        to,
        recipientName: "bạn",
        title: "Email thử nghiệm",
        message: "Nếu bạn nhận được email này, Web Phân công đã gửi thông báo qua email thành công.",
        link: "/notifications",
      }),
    );
  } finally {
    mailer.close?.();
  }
}
