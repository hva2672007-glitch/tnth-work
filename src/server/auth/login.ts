import { writeAudit } from "@/server/audit/service";
import { verifyPassword } from "@/server/auth/password";
import { toPortalStatus } from "@/server/auth/portal-adapter";
import { verifyPortalPassword } from "@/server/auth/portal-password";
import { clearAttempts, consumeAttempt, releaseAttempt } from "@/server/auth/rate-limit";
import { getConfig } from "@/server/config";
import { query, queryOne } from "@/server/db";
import { AppError } from "@/server/errors";

const WINDOW_MS = 15 * 60_000;
/** Khớp giới hạn của cổng thông tin để web này không thành đường dò mật khẩu vòng */
const MAX_PER_ACCOUNT = 10;
const MAX_PER_IP = 50;

export interface LoginSuccess {
  memberId: string;
  displayName: string;
  role: string;
  mustChangePassword: boolean;
  source: "local" | "tnth";
}

interface MemberRow {
  id: string;
  display_name: string;
  role: string;
  access_enabled: boolean;
  activity_status: string;
}

async function denyRevoked(memberId: string): Promise<never> {
  await writeAudit({
    actorId: memberId,
    action: "AUTH_LOGIN_DENIED_REVOKED",
    targetType: "MEMBER",
    targetId: memberId,
  });
  throw new AppError(
    403,
    "ACCESS_REVOKED",
    "Tài khoản của bạn hiện đã bị tạm khóa hoặc thu hồi quyền truy cập. Vui lòng liên hệ Trưởng Ban Biên tập.",
  );
}

/** Tài khoản nội bộ của riêng web này (bảng local_credentials). Null nếu sai tên hoặc mật khẩu. */
async function tryLocal(identifier: string, password: string): Promise<LoginSuccess | null> {
  const row = await queryOne<MemberRow & { password_hash: string; must_change_password: boolean }>(
    `SELECT m.id, m.display_name, m.role, m.access_enabled, m.activity_status,
            lc.password_hash, lc.must_change_password
     FROM members m
     JOIN local_credentials lc ON lc.member_id = m.id
     WHERE m.provider = 'local' AND lower(m.username) = $1 AND m.archived_at IS NULL`,
    [identifier],
  );
  if (!row || !verifyPassword(password, row.password_hash)) return null;
  if (!row.access_enabled || row.activity_status === "INACTIVE") await denyRevoked(row.id);
  return {
    memberId: row.id,
    displayName: row.display_name,
    role: row.role,
    mustChangePassword: row.must_change_password,
    source: "local",
  };
}

/** Tài khoản dùng chung với cổng thông tin. Mật khẩu đúng vẫn cần được cấp quyền trong web này. */
async function tryShared(identifier: string, password: string): Promise<LoginSuccess | null> {
  const accounts = await query<{ id: string; password_hash: string; status: string }>(
    `SELECT id, password_hash, status FROM portal_accounts
     WHERE lower(username) = $1 OR lower(email) = $1
     LIMIT 2`,
    [identifier],
  );
  for (const account of accounts) {
    if (!(await verifyPortalPassword(password, account.password_hash ?? ""))) continue;

    if (toPortalStatus(account.status) !== "ACTIVE") {
      await writeAudit({
        actorId: null,
        action: "AUTH_LOGIN_DENIED_PORTAL_STATUS",
        targetType: "PORTAL_ACCOUNT",
        targetId: account.id,
        safeDiff: { status: account.status },
      });
      throw new AppError(
        403,
        "PORTAL_ACCOUNT_NOT_ACTIVE",
        "Tài khoản trên cổng thông tin chưa được kích hoạt hoặc đã bị khóa.",
      );
    }

    const member = await queryOne<MemberRow>(
      `SELECT id, display_name, role, access_enabled, activity_status FROM members
       WHERE provider = 'tnth' AND external_account_id = $1 AND archived_at IS NULL`,
      [account.id],
    );
    if (!member) {
      await writeAudit({
        actorId: null,
        action: "AUTH_LOGIN_DENIED_NO_ACCESS",
        targetType: "PORTAL_ACCOUNT",
        targetId: account.id,
      });
      throw new AppError(
        403,
        "ACCESS_NOT_GRANTED",
        "Bạn chưa được cấp quyền truy cập Web Phân công Ban Biên tập. Vui lòng liên hệ Trưởng Ban Biên tập.",
      );
    }
    if (!member.access_enabled || member.activity_status === "INACTIVE") await denyRevoked(member.id);
    return {
      memberId: member.id,
      displayName: member.display_name,
      role: member.role,
      mustChangePassword: false,
      source: "tnth",
    };
  }
  return null;
}

export async function authenticateWithPassword(
  rawIdentifier: string,
  password: string,
  clientIp: string | null,
): Promise<LoginSuccess> {
  const identifier = rawIdentifier.trim().toLowerCase();
  const accountKey = `account:${identifier}`;
  const ipKey = clientIp ? `ip:${clientIp}` : null;

  const wait =
    (ipKey ? consumeAttempt(ipKey, MAX_PER_IP, WINDOW_MS) : 0) ||
    consumeAttempt(accountKey, MAX_PER_ACCOUNT, WINDOW_MS);
  if (wait > 0) {
    throw new AppError(
      429,
      "TOO_MANY_ATTEMPTS",
      `Đăng nhập sai quá nhiều lần. Vui lòng thử lại sau ${Math.ceil(wait / 60)} phút.`,
    );
  }

  const result =
    (await tryLocal(identifier, password)) ??
    (getConfig().portalAuthMode === "shared" ? await tryShared(identifier, password) : null);

  if (!result) {
    await writeAudit({
      actorId: null,
      action: "AUTH_LOGIN_FAILED",
      targetType: "LOGIN",
      targetId: identifier.slice(0, 120),
    });
    throw new AppError(401, "INVALID_CREDENTIALS", "Tên đăng nhập hoặc mật khẩu không đúng.");
  }

  clearAttempts(accountKey);
  if (ipKey) releaseAttempt(ipKey);
  await query(`UPDATE members SET identity_checked_at = now(), updated_at = now() WHERE id = $1`, [result.memberId]);
  return result;
}
