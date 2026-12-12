import type { NextRequest } from "next/server";
import { assertSameOrigin, requireRequestActor } from "@/server/auth/session";
import {
  assertStorageQuota,
  commitIncomingFile,
  discardIncoming,
  getStorageUsage,
  prepareIncomingDir,
  type FilePurpose,
  type IncomingFile,
  validateIncomingFile,
} from "@/server/storage/local-storage";
import { receiveMultipartUpload } from "@/server/storage/multipart";
import { getConfig } from "@/server/config";
import { AppError, errorJson, okJson } from "@/server/errors";

export const runtime = "nodejs";

export async function GET(request: NextRequest) {
  try {
    await requireRequestActor(request);
    const usage = await getStorageUsage();
    return okJson(usage);
  } catch (err) {
    return errorJson(err);
  }
}

const ALLOWED_PURPOSES = [
  "AVATAR",
  "SUBMISSION",
  "MISSION_ATTACHMENT",
  "COMMENT",
  "REGULATION",
  "CONDUCT_EVIDENCE",
  "COUNCIL_DOCUMENT",
  "INITIATIVE",
  "GRAPHIC_ASSET",
  "MEETING_ATTACHMENT",
  "MEETING_MINUTES",
  "DOCUMENT_ARCHIVE",
  "CHAT_ATTACHMENT",
  "REVIEW_FEEDBACK",
] as const satisfies readonly FilePurpose[];

/**
 * Tải tệp lên kho private. Nội dung được ghi thẳng xuống đĩa theo luồng (không đọc cả request vào RAM),
 * kiểm tra xong mới chuyển vào kho và ghi DB; lỗi ở bất kỳ bước nào thì không tệp nào được lưu.
 */
export async function POST(request: NextRequest) {
  const incoming: IncomingFile[] = [];
  try {
    assertSameOrigin(request);
    const actor = await requireRequestActor(request);

    const contentType = request.headers.get("content-type") ?? "";
    if (!/^multipart\/form-data/i.test(contentType) || !request.body) {
      throw new AppError(400, "INVALID_FORM_DATA", "Yêu cầu gửi dữ liệu dạng multipart/form-data.");
    }

    // Chặn sớm khi kho đã chạm ngưỡng, trước khi nhận byte nào
    await assertStorageQuota(0);

    const cfg = getConfig();
    const dir = await prepareIncomingDir();
    const fields = await receiveMultipartUpload(
      request.body,
      contentType,
      dir,
      {
        maxFiles: cfg.maxSubmissionFiles,
        maxFileBytes: cfg.maxUploadBytes,
        maxTotalBytes: cfg.maxSubmissionBytes,
      },
      incoming,
    );

    const purposeRaw = String(fields.purpose ?? "SUBMISSION").toUpperCase();
    const purpose: FilePurpose = (ALLOWED_PURPOSES as readonly string[]).includes(purposeRaw)
      ? (purposeRaw as FilePurpose)
      : "SUBMISSION";

    if (incoming.length === 0) {
      throw new AppError(400, "NO_FILE", "Vui lòng chọn ít nhất 01 tệp để tải lên.");
    }

    // Kiểm tra hết mọi tệp trước: một tệp sai thì không lưu tệp nào
    for (const entry of incoming) validateIncomingFile(entry, purpose);
    await assertStorageQuota(incoming.reduce((sum, f) => sum + f.sizeBytes, 0));

    const uploaded = [];
    for (const entry of incoming) {
      uploaded.push(await commitIncomingFile(entry, { purpose, uploaderId: actor.memberId }));
    }

    return okJson({ files: uploaded }, 201);
  } catch (err) {
    return errorJson(err);
  } finally {
    await discardIncoming(incoming);
  }
}
