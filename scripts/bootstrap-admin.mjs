#!/usr/bin/env node
// Tạo tài khoản quản trị đầu tiên (nội bộ, bậc 01.01) — chạy một lần khi chưa có Trưởng Ban.
// Cách dùng: ALLOW_HEAD_BOOTSTRAP=true node scripts/bootstrap-admin.mjs <tên-đăng-nhập> "<Họ tên>"
// Mật khẩu tạm lấy từ ADMIN_PASSWORD, nếu không đặt thì sinh ngẫu nhiên và in ra một lần.
import { randomBytes, scryptSync } from "node:crypto";

if (process.env.ALLOW_HEAD_BOOTSTRAP !== "true") {
  console.error("Từ chối chạy: đặt ALLOW_HEAD_BOOTSTRAP=true cho riêng lần chạy này.");
  process.exit(1);
}

const [, , rawUsername, displayName] = process.argv;
const username = (rawUsername ?? "").trim().toLowerCase();
if (!/^[a-z0-9._-]{4,40}$/.test(username) || !displayName?.trim()) {
  console.error('Cách dùng: node scripts/bootstrap-admin.mjs <tên-đăng-nhập> "<Họ tên>"');
  process.exit(1);
}
const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl?.startsWith("postgres")) {
  console.error("Thiếu DATABASE_URL PostgreSQL.");
  process.exit(1);
}

const generated = !process.env.ADMIN_PASSWORD;
const password = process.env.ADMIN_PASSWORD || randomBytes(12).toString("base64url");
if (password.length < 8) {
  console.error("Mật khẩu cần tối thiểu 8 ký tự.");
  process.exit(1);
}
// Cùng định dạng với src/server/auth/password.ts
const salt = randomBytes(16).toString("hex");
const passwordHash = `scrypt$${salt}$${scryptSync(password, salt, 64).toString("hex")}`;

async function main() {
  const pg = await import("pg");
  const client = new pg.default.Client({ connectionString: databaseUrl });
  await client.connect();
  try {
    await client.query("BEGIN");
    const head = await client.query(
      `SELECT username FROM members
       WHERE role = 'HEAD' AND access_enabled = true AND archived_at IS NULL AND activity_status <> 'INACTIVE'`,
    );
    if (head.rows[0]) throw new Error(`Đã có Trưởng Ban hiệu lực (${head.rows[0].username}).`);

    const hasView = await client.query("SELECT to_regclass('portal_accounts') AS r");
    if (hasView.rows[0].r) {
      const taken = await client.query(
        "SELECT 1 FROM portal_accounts WHERE lower(username) = $1 OR lower(email) = $1",
        [username],
      );
      if (taken.rows[0]) throw new Error(`"${username}" đã là tài khoản trên cổng thông tin, hãy chọn tên khác.`);
    }

    const count = await client.query("SELECT count(*)::int AS c FROM members");
    const memberCode = `BBT-${String(count.rows[0].c + 1).padStart(3, "0")}`;
    const inserted = await client.query(
      `INSERT INTO members (member_code, provider, external_account_id, username, display_name, role)
       VALUES ($1, 'local', $2, $3, $4, 'HEAD') RETURNING id`,
      [memberCode, `local:${username}`, username, displayName.trim()],
    );
    const id = inserted.rows[0].id;
    await client.query(
      "INSERT INTO local_credentials (member_id, password_hash, must_change_password) VALUES ($1, $2, true)",
      [id, passwordHash],
    );
    await client.query(
      "INSERT INTO member_profiles (member_id, full_name, joined_on) VALUES ($1, $2, CURRENT_DATE)",
      [id, displayName.trim()],
    );
    await client.query(
      `INSERT INTO member_role_history (member_id, old_role, new_role, reason)
       VALUES ($1, NULL, 'HEAD', 'Khởi tạo tài khoản quản trị đầu tiên')`,
      [id],
    );
    await client.query(
      `INSERT INTO audit_logs (actor_id, action, target_type, target_id, safe_diff)
       VALUES ($1, 'ADMIN_BOOTSTRAPPED', 'MEMBER', $2, $3::jsonb)`,
      [id, id, JSON.stringify({ username })],
    );
    await client.query("COMMIT");
    console.log(`Đã tạo tài khoản quản trị "${username}" (${memberCode}).`);
    if (generated) console.log(`Mật khẩu tạm (chỉ hiện một lần): ${password}`);
    console.log("Đăng nhập rồi đổi mật khẩu ngay trong mục Cài đặt.");
  } catch (err) {
    await client.query("ROLLBACK").catch(() => {});
    throw err;
  } finally {
    await client.end();
  }
}

main().catch((err) => {
  console.error("Lỗi:", err.message);
  process.exit(1);
});
