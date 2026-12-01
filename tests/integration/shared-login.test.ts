import { randomBytes, scryptSync } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { authenticateWithPassword } from "@/server/auth/login";
import { getPortalProvider } from "@/server/auth/portal-adapter";
import { resetRateLimits } from "@/server/auth/rate-limit";
import { createSessionForMember, loadActorByMemberId, resolveSessionActor, type AuthActor } from "@/server/auth/session";
import { execSql, query, resetDbForTests } from "@/server/db";
import { createLocalMember, grantMemberAccess } from "@/server/members/service";

/** Cùng định dạng mật khẩu của cổng thông tin */
function portalHash(password: string): string {
  const salt = randomBytes(16);
  const key = scryptSync(password, salt, 64, { N: 16384, r: 8, p: 1 });
  return `scrypt:16384:8:1:${salt.toString("hex")}:${key.toString("hex")}`;
}

let head!: AuthActor;
let teamId!: string;

beforeAll(async () => {
  process.env.APP_ENV = "test";
  process.env.DATABASE_URL = "pglite://memory";
  process.env.PORTAL_AUTH_MODE = "shared";

  await resetDbForTests();
  const dir = path.resolve(process.cwd(), "db/migrations");
  for (const file of readdirSync(dir).filter((f) => f.endsWith(".sql")).sort()) {
    await execSql(readFileSync(path.join(dir, file), "utf8"));
  }
  // Bảng thay cho view work.portal_accounts của production
  await execSql(`CREATE TABLE portal_accounts (
    id TEXT PRIMARY KEY, username TEXT, email TEXT, password_hash TEXT, status TEXT, display_name TEXT)`);
  const accounts = [
    ["11", "Nguoi.Moi", "Moi@Example.vn", "ACTIVE", "Người Mới"],
    ["12", "bi.khoa", "khoa@example.vn", "DISABLED", "Bị Khóa"],
  ];
  for (const [id, username, email, status, name] of accounts) {
    await query("INSERT INTO portal_accounts VALUES ($1, $2, $3, $4, $5, $6)", [
      id, username, email, portalHash("matkhau-dung"), status, name,
    ]);
  }

  const team = await query<{ id: string }>(
    "INSERT INTO teams (code, name, sort_order) VALUES ('NOI_DUNG', 'Tổ Nội dung', 1) RETURNING id",
  );
  teamId = team[0].id;
  const admin = await query<{ id: string }>(
    `INSERT INTO members (member_code, provider, external_account_id, username, display_name, role)
     VALUES ('BBT-001', 'local', 'local:admin.bbt', 'admin.bbt', 'Quản trị', 'HEAD') RETURNING id`,
  );
  head = (await loadActorByMemberId(admin[0].id))!;
});

beforeEach(() => resetRateLimits());
afterAll(async () => {
  await resetDbForTests();
});

describe("Đăng nhập bằng tài khoản dùng chung", () => {
  it("mật khẩu đúng nhưng chưa cấp quyền thì bị chặn", async () => {
    await expect(authenticateWithPassword("nguoi.moi", "matkhau-dung", null)).rejects.toMatchObject({
      code: "ACCESS_NOT_GRANTED",
    });
  });

  it("tìm theo email, cấp quyền, đăng nhập bằng tên hoặc email", async () => {
    const found = await getPortalProvider().searchAccounts("moi@example");
    expect(found.items.map((i) => i.externalAccountId)).toEqual(["11"]);
    expect((await getPortalProvider().searchAccounts("%")).items).toHaveLength(0);

    const granted = await grantMemberAccess(head, { externalAccountId: "11", role: "MEMBER", primaryTeamId: teamId });
    for (const identifier of ["NGUOI.MOI", "moi@example.vn"]) {
      const ok = await authenticateWithPassword(identifier, "matkhau-dung", null);
      expect(ok).toMatchObject({ memberId: granted.memberId, source: "tnth" });
    }
    await expect(authenticateWithPassword("nguoi.moi", "sai", null)).rejects.toMatchObject({
      code: "INVALID_CREDENTIALS",
    });
  });

  it("tài khoản bị vô hiệu ở cổng thì không đăng nhập được", async () => {
    await expect(authenticateWithPassword("bi.khoa", "matkhau-dung", null)).rejects.toMatchObject({
      code: "PORTAL_ACCOUNT_NOT_ACTIVE",
    });
  });

  it("khóa ở cổng làm mất phiên đang mở", async () => {
    const ok = await authenticateWithPassword("nguoi.moi", "matkhau-dung", null);
    const token = await createSessionForMember(ok.memberId);
    expect(await resolveSessionActor(token)).not.toBeNull();
    await query("UPDATE portal_accounts SET status = 'DISABLED' WHERE id = '11'");
    expect(await resolveSessionActor(token, { forceRecheck: true })).toBeNull();
    await query("UPDATE portal_accounts SET status = 'ACTIVE' WHERE id = '11'");
  });

  it("chặn sau 10 lần sai, kể cả khi sau đó nhập đúng", async () => {
    for (let i = 0; i < 10; i++) {
      await expect(authenticateWithPassword("nguoi.moi", "sai", "1.2.3.4")).rejects.toMatchObject({ status: 401 });
    }
    await expect(authenticateWithPassword("nguoi.moi", "matkhau-dung", "1.2.3.4")).rejects.toMatchObject({
      status: 429,
    });
  });

  it("không cho tạo tài khoản nội bộ trùng tên tài khoản cổng", async () => {
    await expect(
      createLocalMember(head, {
        username: "nguoi.moi",
        displayName: "Trùng Tên",
        password: "matkhau-tam-123",
        role: "MEMBER",
        primaryTeamId: teamId,
      }),
    ).rejects.toMatchObject({ code: "USERNAME_EXISTS" });
  });
});
