import { createHash } from "node:crypto";
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { NextRequest } from "next/server";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { POST } from "@/app/api/v1/files/route";
import { createSessionForMember, SESSION_COOKIE_NAME } from "@/server/auth/session";
import { execSql, query, resetDbForTests } from "@/server/db";

let uploadDir!: string;
let cookie!: string;

const PDF = (body: string) => Buffer.from(`%PDF-1.7\n${body}`);
const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(64, 1)]);

function upload(parts: Array<[string, string | File]>) {
  const form = new FormData();
  for (const [name, value] of parts) form.append(name, value);
  return POST(
    new NextRequest("https://work.test/api/v1/files", {
      method: "POST",
      body: form,
      headers: { cookie: `${SESSION_COOKIE_NAME}=${cookie}` },
    }),
  );
}

function file(content: Buffer, name: string) {
  return new File([new Uint8Array(content)], name);
}

function incomingLeft(): string[] {
  const dir = path.join(uploadDir, ".incoming");
  return existsSync(dir) ? readdirSync(dir) : [];
}

async function fileCount(): Promise<number> {
  const rows = await query<{ c: string }>("SELECT count(*)::text AS c FROM files");
  return Number(rows[0].c);
}

beforeAll(async () => {
  process.env.APP_ENV = "test";
  process.env.DATABASE_URL = "pglite://memory";
  process.env.PORTAL_AUTH_MODE = "mock";
  uploadDir = mkdtempSync(path.join(os.tmpdir(), "tnth-work-upload-"));
  process.env.UPLOAD_DIR = uploadDir;

  await resetDbForTests();
  const dir = path.resolve(process.cwd(), "db/migrations");
  for (const f of readdirSync(dir).filter((x) => x.endsWith(".sql")).sort()) {
    await execSql(readFileSync(path.join(dir, f), "utf8"));
  }
  // Tài khoản nội bộ: không tái kiểm tra trạng thái với cổng thông tin
  const m = await query<{ id: string }>(
    `INSERT INTO members (member_code, provider, external_account_id, username, display_name, role)
     VALUES ('BBT-090', 'local', 'local:uploader', 'uploader', 'Người tải', 'MEMBER') RETURNING id`,
  );
  cookie = await createSessionForMember(m[0].id);
});

beforeEach(() => {
  delete process.env.MAX_UPLOAD_BYTES;
  delete process.env.MAX_AVATAR_BYTES;
  delete process.env.MAX_SUBMISSION_BYTES;
  delete process.env.MAX_SUBMISSION_FILES;
});

afterAll(async () => {
  await resetDbForTests();
  rmSync(uploadDir, { recursive: true, force: true });
});

describe("Tải tệp theo luồng (POST /api/v1/files)", () => {
  it("lưu nhiều tệp, giữ tên tiếng Việt, mục đích gửi sau tệp vẫn được áp dụng", async () => {
    const pdf = PDF("Bài viết số 1");
    const res = await upload([
      ["files", file(pdf, "Bài viết – Tổ Nội dung.pdf")],
      ["files", file(PNG, "anh.png")],
      ["purpose", "mission_attachment"],
    ]);
    expect(res.status).toBe(201);
    const body = (await res.json()) as {
      data: { files: Array<{ id: string; originalName: string; sizeBytes: number; sha256: string; purpose: string }> };
    };
    expect(body.data.files).toHaveLength(2);
    const [a, b] = body.data.files;
    expect(a.originalName).toBe("Bài viết – Tổ Nội dung.pdf");
    expect(a.sizeBytes).toBe(pdf.length);
    expect(a.sha256).toBe(createHash("sha256").update(pdf).digest("hex"));
    expect(a.purpose).toBe("MISSION_ATTACHMENT");
    expect(b.originalName).toBe("anh.png");

    const rows = await query<{ private_storage_key: string }>("SELECT private_storage_key FROM files WHERE id = $1", [a.id]);
    const stored = path.join(uploadDir, rows[0].private_storage_key);
    expect(rows[0].private_storage_key).toMatch(/^mission_attachment\/\d{4}\/\d{2}\/[0-9a-f-]+\.pdf$/);
    expect(readFileSync(stored).equals(pdf)).toBe(true);
    expect(incomingLeft()).toEqual([]);
  });

  it("tệp vượt giới hạn: báo 413, không lưu gì, không để lại tệp tạm", async () => {
    process.env.MAX_UPLOAD_BYTES = "1024";
    const before = await fileCount();
    const res = await upload([["files", file(PDF("x".repeat(5000)), "lon.pdf")]]);
    expect(res.status).toBe(413);
    expect(((await res.json()) as { error: { code: string } }).error.code).toBe("FILE_TOO_LARGE");
    expect(await fileCount()).toBe(before);
    expect(incomingLeft()).toEqual([]);
  });

  it("tổng dung lượng vượt giới hạn: báo 413 và hủy cả các tệp đã nhận trước đó", async () => {
    process.env.MAX_SUBMISSION_BYTES = "3000";
    const before = await fileCount();
    const res = await upload([
      ["files", file(PDF("a".repeat(2000)), "a.pdf")],
      ["files", file(PDF("b".repeat(2000)), "b.pdf")],
    ]);
    expect(res.status).toBe(413);
    expect(((await res.json()) as { error: { code: string } }).error.code).toBe("SUBMISSION_TOO_LARGE");
    expect(await fileCount()).toBe(before);
    expect(incomingLeft()).toEqual([]);
  });

  it("đuôi bị cấm và nội dung giả mạo đuôi đều bị từ chối", async () => {
    const before = await fileCount();
    const html = await upload([["files", file(Buffer.from("<script>alert(1)</script>"), "trang.html")]]);
    expect(html.status).toBe(415);
    const fake = await upload([
      ["files", file(PDF("hop le"), "that.pdf")],
      ["files", file(Buffer.from("khong phai pdf"), "gia.pdf")],
    ]);
    expect(fake.status).toBe(415);
    expect(((await fake.json()) as { error: { code: string } }).error.code).toBe("INVALID_MAGIC_BYTES");
    expect(await fileCount()).toBe(before);
    expect(incomingLeft()).toEqual([]);
  });

  it("ảnh đại diện áp giới hạn riêng; quá số tệp cho phép bị chặn", async () => {
    process.env.MAX_AVATAR_BYTES = "32";
    const avatar = await upload([["purpose", "AVATAR"], ["file", file(PNG, "avatar.png")]]);
    expect(avatar.status).toBe(413);

    process.env.MAX_SUBMISSION_FILES = "2";
    const many = await upload([
      ["files", file(PDF("1"), "1.pdf")],
      ["files", file(PDF("2"), "2.pdf")],
      ["files", file(PDF("3"), "3.pdf")],
    ]);
    expect(many.status).toBe(400);
    expect(((await many.json()) as { error: { code: string } }).error.code).toBe("TOO_MANY_FILES");
    expect(incomingLeft()).toEqual([]);
  });

  it("không có tệp hoặc không phải multipart thì báo 400", async () => {
    const none = await upload([["purpose", "SUBMISSION"]]);
    expect(none.status).toBe(400);
    const json = await POST(
      new NextRequest("https://work.test/api/v1/files", {
        method: "POST",
        body: JSON.stringify({ a: 1 }),
        headers: { cookie: `${SESSION_COOKIE_NAME}=${cookie}`, "content-type": "application/json" },
      }),
    );
    expect(json.status).toBe(400);
  });
});
