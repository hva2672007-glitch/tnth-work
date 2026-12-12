import { createHash, randomUUID } from "node:crypto";
import { createReadStream, createWriteStream, type ReadStream } from "node:fs";
import { mkdir, readdir, rename, stat, unlink } from "node:fs/promises";
import path from "node:path";
import { Readable, Transform } from "node:stream";
import { pipeline } from "node:stream/promises";
import { getConfig } from "@/server/config";
import { query, queryOne } from "@/server/db";
import { AppError } from "@/server/errors";

export type FilePurpose =
  | "AVATAR"
  | "SUBMISSION"
  | "MISSION_ATTACHMENT"
  | "COMMENT"
  | "REGULATION"
  | "CONDUCT_EVIDENCE"
  | "COUNCIL_DOCUMENT"
  | "INITIATIVE"
  | "GRAPHIC_ASSET"
  | "MEETING_ATTACHMENT"
  | "MEETING_MINUTES"
  | "DOCUMENT_ARCHIVE"
  | "CHAT_ATTACHMENT"
  | "REVIEW_FEEDBACK";

export interface StorageAdapter {
  open(storageKey: string): Promise<{ stream: ReadStream; sizeBytes: number }>;
  delete(storageKey: string): Promise<void>;
  stat(storageKey: string): Promise<{ exists: boolean; sizeBytes: number }>;
}

const ALLOWED_EXTENSIONS: Record<string, { mime: string; inlineAllowed: boolean }> = {
  png: { mime: "image/png", inlineAllowed: true },
  jpg: { mime: "image/jpeg", inlineAllowed: true },
  jpeg: { mime: "image/jpeg", inlineAllowed: true },
  webp: { mime: "image/webp", inlineAllowed: true },
  pdf: { mime: "application/pdf", inlineAllowed: true },
  doc: { mime: "application/msword", inlineAllowed: false },
  docx: { mime: "application/vnd.openxmlformats-officedocument.wordprocessingml.document", inlineAllowed: false },
  xls: { mime: "application/vnd.ms-excel", inlineAllowed: false },
  xlsx: { mime: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", inlineAllowed: false },
  ppt: { mime: "application/vnd.ms-powerpoint", inlineAllowed: false },
  pptx: { mime: "application/vnd.openxmlformats-officedocument.presentationml.presentation", inlineAllowed: false },
  mp4: { mime: "video/mp4", inlineAllowed: true },
  m4v: { mime: "video/x-m4v", inlineAllowed: true },
  mov: { mime: "video/quicktime", inlineAllowed: true },
  zip: { mime: "application/zip", inlineAllowed: false },
  txt: { mime: "text/plain; charset=utf-8", inlineAllowed: false },
  csv: { mime: "text/csv; charset=utf-8", inlineAllowed: false },
};

const AVATAR_EXTENSIONS = new Set(["png", "jpg", "jpeg", "webp"]);

const FORBIDDEN_EXTENSIONS = new Set([
  "exe", "bat", "cmd", "sh", "bash", "zsh", "ps1", "msi", "dll", "so", "dylib",
  "js", "mjs", "cjs", "ts", "jsx", "tsx", "html", "htm", "svg", "php", "py", "rb", "pl", "jar",
]);

function startsWithBytes(buf: Buffer, bytes: number[], offset = 0): boolean {
  return buf.length >= offset + bytes.length && bytes.every((b, i) => buf[offset + i] === b);
}

export function sanitizeFilename(rawName: string): string {
  const base = path.basename(rawName || "file").replace(/[\u0000-\u001f<>:"/\\|?*]+/g, "_").trim();
  return base.slice(0, 180) || "file";
}

export function sanitizeRelativePath(rawPath?: string | null): string | null {
  if (!rawPath) return null;
  const normalized = rawPath.replace(/\\/g, "/").replace(/^\/+/, "");
  const segments = normalized
    .split("/")
    .filter((s) => s && s !== "." && s !== "..")
    .map((s) => sanitizeFilename(s));
  return segments.length > 0 ? segments.join("/").slice(0, 400) : null;
}

/** Số byte đầu tệp giữ lại để kiểm tra chữ ký (magic bytes) và dữ liệu nhị phân trong TXT/CSV. */
export const FILE_HEAD_BYTES = 4096;

function sizeLimitFor(purpose: FilePurpose): number {
  const cfg = getConfig();
  return purpose === "AVATAR" ? cfg.maxAvatarBytes : cfg.maxUploadBytes;
}

function fileTooLarge(limit: number): AppError {
  return new AppError(
    413,
    "FILE_TOO_LARGE",
    `Tệp vượt quá giới hạn dung lượng (${Math.round(limit / (1024 * 1024))} MB).`,
  );
}

/** Kiểm tra đuôi tệp theo danh sách cho phép (chạy được ngay khi biết tên, trước khi nhận nội dung). */
export function validateFileName(
  originalName: string,
  purpose: FilePurpose,
): { ext: string; safeMime: string; inlineAllowed: boolean } {
  const clean = sanitizeFilename(originalName);
  const match = clean.toLowerCase().match(/\.([a-z0-9]{1,8})$/);
  const ext = match ? match[1] : "";

  if (!ext || FORBIDDEN_EXTENSIONS.has(ext) || !(ext in ALLOWED_EXTENSIONS)) {
    throw new AppError(
      415,
      "UNSUPPORTED_FILE_TYPE",
      "Định dạng tệp không được phép tải lên. Hỗ trợ ảnh (PNG/JPG/WebP), PDF, Office (DOCX/XLSX/PPTX), video (MP4/MOV), ZIP, TXT/CSV.",
    );
  }

  if (purpose === "AVATAR" && !AVATAR_EXTENSIONS.has(ext)) {
    throw new AppError(415, "INVALID_AVATAR_TYPE", "Ảnh đại diện chỉ hỗ trợ PNG, JPG, JPEG hoặc WebP.");
  }

  if (purpose === "MEETING_MINUTES" && ext !== "pdf") {
    throw new AppError(415, "INVALID_MINUTES_TYPE", "Biên bản cuộc họp bắt buộc định dạng PDF (.pdf).");
  }

  const meta = ALLOWED_EXTENSIONS[ext];
  return { ext, safeMime: meta.mime, inlineAllowed: meta.inlineAllowed };
}

/** Kiểm tra magic bytes trên phần đầu tệp để chống giả mạo đuôi tệp. */
export function validateFileHead(head: Buffer, ext: string): void {
  if (ext === "png" && !startsWithBytes(head, [0x89, 0x50, 0x4e, 0x47])) {
    throw new AppError(415, "INVALID_MAGIC_BYTES", "Nội dung tệp không khớp định dạng PNG.");
  }
  if ((ext === "jpg" || ext === "jpeg") && !startsWithBytes(head, [0xff, 0xd8, 0xff])) {
    throw new AppError(415, "INVALID_MAGIC_BYTES", "Nội dung tệp không khớp định dạng JPEG.");
  }
  if (ext === "webp" && !(startsWithBytes(head, [0x52, 0x49, 0x46, 0x46]) && startsWithBytes(head, [0x57, 0x45, 0x42, 0x50], 8))) {
    throw new AppError(415, "INVALID_MAGIC_BYTES", "Nội dung tệp không khớp định dạng WebP.");
  }
  if (ext === "pdf" && !startsWithBytes(head, [0x25, 0x50, 0x44, 0x46, 0x2d])) {
    throw new AppError(415, "INVALID_MAGIC_BYTES", "Nội dung tệp không khớp định dạng PDF.");
  }
  if ((ext === "zip" || ext === "docx" || ext === "xlsx" || ext === "pptx") && !startsWithBytes(head, [0x50, 0x4b, 0x03, 0x04])) {
    throw new AppError(415, "INVALID_MAGIC_BYTES", "Nội dung tệp không khớp chữ ký nén ZIP/Office.");
  }
  if ((ext === "mp4" || ext === "mov" || ext === "m4v") && !startsWithBytes(head, [0x66, 0x74, 0x79, 0x70], 4)) {
    throw new AppError(415, "INVALID_MAGIC_BYTES", "Nội dung tệp không khớp định dạng video MP4/MOV.");
  }
  if ((ext === "txt" || ext === "csv") && head.subarray(0, FILE_HEAD_BYTES).includes(0)) {
    throw new AppError(415, "INVALID_TEXT_FILE", "Tệp văn bản chứa dữ liệu nhị phân không hợp lệ.");
  }
}

export function validateFileBuffer(
  buffer: Buffer,
  originalName: string,
  purpose: FilePurpose,
): { ext: string; safeMime: string; inlineAllowed: boolean } {
  if (buffer.length === 0) {
    throw new AppError(400, "EMPTY_FILE", "Tệp tải lên đang rỗng.");
  }
  const limit = sizeLimitFor(purpose);
  if (buffer.length > limit) throw fileTooLarge(limit);
  const meta = validateFileName(originalName, purpose);
  validateFileHead(buffer.subarray(0, FILE_HEAD_BYTES), meta.ext);
  return meta;
}

export async function getStorageUsage(): Promise<{
  usedBytes: number;
  quotaBytes: number;
  ratio: number;
  warning: boolean;
  blocked: boolean;
}> {
  const cfg = getConfig();
  const row = await queryOne<{ total: string | number }>(
    `SELECT COALESCE(SUM(size_bytes), 0) AS total FROM files WHERE state IN ('PENDING', 'ACTIVE')`,
  );
  const usedBytes = Number(row?.total ?? 0);
  const ratio = cfg.storageQuotaBytes > 0 ? usedBytes / cfg.storageQuotaBytes : 0;
  return {
    usedBytes,
    quotaBytes: cfg.storageQuotaBytes,
    ratio,
    warning: ratio >= 0.75,
    blocked: ratio >= 0.85,
  };
}

function resolveSafePath(storageKey: string): string {
  const cfg = getConfig();
  const cleaned = storageKey.replace(/^\/+/, "");
  const abs = path.resolve(cfg.uploadDir, cleaned);
  const root = path.resolve(cfg.uploadDir);
  if (!abs.startsWith(root + path.sep) && abs !== root) {
    throw new AppError(400, "INVALID_STORAGE_KEY", "Đường dẫn tệp không hợp lệ.");
  }
  return abs;
}

class LocalPrivateStorage implements StorageAdapter {
  private resolveSafePath(storageKey: string): string {
    return resolveSafePath(storageKey);
  }

  async open(storageKey: string): Promise<{ stream: ReadStream; sizeBytes: number }> {
    const abs = this.resolveSafePath(storageKey);
    const info = await stat(abs);
    return {
      stream: createReadStream(abs),
      sizeBytes: info.size,
    };
  }

  async delete(storageKey: string): Promise<void> {
    const abs = this.resolveSafePath(storageKey);
    await unlink(abs).catch(() => {});
  }

  async stat(storageKey: string): Promise<{ exists: boolean; sizeBytes: number }> {
    const abs = this.resolveSafePath(storageKey);
    try {
      const info = await stat(abs);
      return { exists: true, sizeBytes: info.size };
    } catch {
      return { exists: false, sizeBytes: 0 };
    }
  }
}

export const storageAdapter: StorageAdapter = new LocalPrivateStorage();

export function isInlinePreviewAllowed(safeMime: string): boolean {
  return (
    safeMime === "image/png" ||
    safeMime === "image/jpeg" ||
    safeMime === "image/webp" ||
    safeMime === "application/pdf" ||
    safeMime === "video/mp4" ||
    safeMime === "video/quicktime"
  );
}

// ---------------------------------------------------------------------------
// Nhận tệp theo luồng: nội dung đi thẳng từ request xuống đĩa theo từng khối nhỏ, không giữ cả tệp
// trong RAM (container chỉ có 768 MB). Tệp nằm tạm ở <UPLOAD_DIR>/.incoming (cùng phân vùng để rename
// nguyên tử), chỉ chuyển vào kho sau khi đã kiểm tra đủ đuôi, chữ ký, dung lượng và hạn mức.
// ---------------------------------------------------------------------------

const INCOMING_DIR = ".incoming";
const STALE_INCOMING_MS = 6 * 60 * 60 * 1000;

export interface IncomingFile {
  tempPath: string;
  originalName: string;
  relativePath: string | null;
  sizeBytes: number;
  sha256: string;
  head: Buffer;
  /** Đã chuyển vào kho (tempPath không còn tồn tại) */
  committed: boolean;
}

export async function prepareIncomingDir(): Promise<string> {
  const dir = path.join(getConfig().uploadDir, INCOMING_DIR);
  await mkdir(dir, { recursive: true, mode: 0o700 });
  // Dọn tệp tạm bị bỏ dở (container khởi động lại giữa chừng)
  const now = Date.now();
  for (const name of await readdir(dir).catch(() => [] as string[])) {
    const p = path.join(dir, name);
    const info = await stat(p).catch(() => null);
    if (info && now - info.mtimeMs > STALE_INCOMING_MS) await unlink(p).catch(() => {});
  }
  return dir;
}

/**
 * Ghi một luồng tệp xuống tệp tạm, đồng thời tính SHA-256, đếm dung lượng và giữ phần đầu tệp.
 * `onBytes` được gọi với mỗi khối để kiểm tra tổng dung lượng cả lần tải; ném lỗi để dừng ngay.
 */
export async function receiveToIncoming(
  source: Readable,
  input: { dir: string; originalName: string; relativePath?: string | null; maxBytes: number },
  onBytes?: (n: number) => void,
): Promise<IncomingFile> {
  const entry: IncomingFile = {
    tempPath: path.join(input.dir, `${randomUUID()}.part`),
    originalName: input.originalName,
    relativePath: input.relativePath ?? null,
    sizeBytes: 0,
    sha256: "",
    head: Buffer.alloc(0),
    committed: false,
  };
  const hash = createHash("sha256");
  const headChunks: Buffer[] = [];
  let headLen = 0;

  const meter = new Transform({
    transform(chunk: Buffer, _enc, cb) {
      try {
        entry.sizeBytes += chunk.length;
        if (entry.sizeBytes > input.maxBytes) throw fileTooLarge(input.maxBytes);
        onBytes?.(chunk.length);
        hash.update(chunk);
        if (headLen < FILE_HEAD_BYTES) {
          const part = Buffer.from(chunk.subarray(0, FILE_HEAD_BYTES - headLen));
          headChunks.push(part);
          headLen += part.length;
        }
        cb(null, chunk);
      } catch (err) {
        cb(err as Error);
      }
    },
  });

  try {
    await pipeline(source, meter, createWriteStream(entry.tempPath, { mode: 0o600, flags: "wx" }));
  } catch (err) {
    await unlink(entry.tempPath).catch(() => {});
    throw err;
  }
  entry.sha256 = hash.digest("hex");
  entry.head = Buffer.concat(headChunks);
  return entry;
}

/** Xóa các tệp tạm chưa được chuyển vào kho (gọi trong finally của mỗi lần tải). */
export async function discardIncoming(entries: IncomingFile[]): Promise<void> {
  await Promise.all(entries.filter((e) => !e.committed).map((e) => unlink(e.tempPath).catch(() => {})));
}

/** Kiểm tra hạn mức kho cho tổng dung lượng sắp thêm vào. */
export async function assertStorageQuota(incomingBytes: number): Promise<void> {
  const usage = await getStorageUsage();
  if (usage.blocked || usage.usedBytes + incomingBytes > usage.quotaBytes) {
    throw new AppError(
      507,
      "STORAGE_QUOTA_EXCEEDED",
      "Kho lưu trữ nội bộ đã chạm ngưỡng an toàn. Vui lòng dùng link Drive/Canva hoặc liên hệ quản trị viên.",
    );
  }
}

export interface SavedFile {
  id: string;
  originalName: string;
  relativePath: string | null;
  safeMime: string;
  sizeBytes: number;
  sha256: string;
  purpose: string;
  createdAt: string;
}

/**
 * Chuyển một tệp tạm (đã kiểm tra lại) vào kho private và ghi bản ghi DB.
 * Hạn mức kho do người gọi kiểm tra trước cho cả lần tải (assertStorageQuota).
 */
/** Kiểm tra đầy đủ một tệp tạm theo mục đích sử dụng (gọi cho mọi tệp trước khi chuyển tệp nào vào kho). */
export function validateIncomingFile(entry: IncomingFile, purpose: FilePurpose): { ext: string; safeMime: string } {
  if (entry.sizeBytes === 0) {
    throw new AppError(400, "EMPTY_FILE", "Tệp tải lên đang rỗng.");
  }
  const limit = sizeLimitFor(purpose);
  if (entry.sizeBytes > limit) throw fileTooLarge(limit);
  const { ext, safeMime } = validateFileName(entry.originalName, purpose);
  validateFileHead(entry.head, ext);
  return { ext, safeMime };
}

export async function commitIncomingFile(
  entry: IncomingFile,
  input: { purpose: FilePurpose; uploaderId: string },
): Promise<SavedFile> {
  const { ext, safeMime } = validateIncomingFile(entry, input.purpose);

  const now = new Date();
  const yyyy = String(now.getUTCFullYear());
  const mm = String(now.getUTCMonth() + 1).padStart(2, "0");
  const storageKey = `${input.purpose.toLowerCase()}/${yyyy}/${mm}/${randomUUID()}.${ext}`;
  const finalPath = resolveSafePath(storageKey);
  await mkdir(path.dirname(finalPath), { recursive: true });
  await rename(entry.tempPath, finalPath);
  entry.committed = true;

  const cleanName = sanitizeFilename(entry.originalName);
  const relPath = sanitizeRelativePath(entry.relativePath);
  try {
    const rows = await query<{
      id: string;
      original_name: string;
      relative_path: string | null;
      safe_mime: string;
      size_bytes: string | number;
      sha256: string;
      purpose: string;
      created_at: Date;
    }>(
      `INSERT INTO files (private_storage_key, original_name, relative_path, safe_mime, size_bytes, sha256, uploader_id, purpose, state)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'ACTIVE')
       RETURNING id, original_name, relative_path, safe_mime, size_bytes, sha256, purpose, created_at`,
      [storageKey, cleanName, relPath, safeMime, entry.sizeBytes, entry.sha256, input.uploaderId, input.purpose],
    );
    const row = rows[0];
    return {
      id: row.id,
      originalName: row.original_name,
      relativePath: row.relative_path,
      safeMime: row.safe_mime,
      sizeBytes: Number(row.size_bytes),
      sha256: row.sha256,
      purpose: row.purpose,
      createdAt: new Date(row.created_at).toISOString(),
    };
  } catch (err) {
    await unlink(finalPath).catch(() => {});
    throw err;
  }
}

/** Lưu một tệp đã có sẵn trong bộ nhớ (dùng cho mã nội bộ và kiểm thử) qua cùng quy trình kiểm tra. */
export async function saveUploadedFile(input: {
  buffer: Buffer;
  originalName: string;
  relativePath?: string | null;
  purpose: FilePurpose;
  uploaderId: string;
}): Promise<SavedFile> {
  const dir = await prepareIncomingDir();
  const entry = await receiveToIncoming(Readable.from([input.buffer]), {
    dir,
    originalName: input.originalName,
    relativePath: input.relativePath,
    maxBytes: sizeLimitFor(input.purpose),
  });
  try {
    await assertStorageQuota(entry.sizeBytes);
    return await commitIncomingFile(entry, { purpose: input.purpose, uploaderId: input.uploaderId });
  } finally {
    await discardIncoming([entry]);
  }
}
