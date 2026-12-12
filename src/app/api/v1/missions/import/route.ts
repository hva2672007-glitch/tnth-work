import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { assertSameOrigin, requireRequestActor } from "@/server/auth/session";
import { generateImportTemplateWorkbook, importMissionsFromExcel } from "@/server/missions/excel-import";
import { AppError, errorJson, okJson } from "@/server/errors";

export const runtime = "nodejs";

/** Tải tệp Excel mẫu (.xlsx) chuẩn để nạp dữ liệu nhiệm vụ cũ */
export async function GET(request: NextRequest) {
  try {
    await requireRequestActor(request);
    const buffer = await generateImportTemplateWorkbook();
    return new NextResponse(new Uint8Array(buffer), {
      status: 200,
      headers: {
        "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "Content-Disposition": `attachment; filename="mau-nap-nhiem-vu-cu.xlsx"`,
        "Cache-Control": "private, no-store",
      },
    });
  } catch (err) {
    return errorJson(err);
  }
}

/** Nhận tệp .xlsx để xem trước (dryRun=true) hoặc nạp hàng loạt nhiệm vụ cũ */
export async function POST(request: NextRequest) {
  try {
    assertSameOrigin(request);
    const actor = await requireRequestActor(request);
    const form = await request.formData();
    const file = form.get("file");
    const dryRun = String(form.get("dryRun") ?? "false").toLowerCase() === "true";

    if (!(file instanceof File)) {
      throw new AppError(400, "FILE_REQUIRED", "Vui lòng chọn tệp Excel (.xlsx) cần nạp.");
    }
    if (file.size > 10 * 1024 * 1024) {
      throw new AppError(413, "FILE_TOO_LARGE", "Tệp Excel vượt quá giới hạn 10MB.");
    }
    const lowerName = file.name.toLowerCase();
    if (!lowerName.endsWith(".xlsx")) {
      throw new AppError(415, "INVALID_FILE_TYPE", "Chỉ hỗ trợ định dạng tệp Excel chuẩn .xlsx.");
    }

    const buffer = Buffer.from(await file.arrayBuffer());
    const result = await importMissionsFromExcel(actor, buffer, { dryRun });
    return okJson(result, dryRun ? 200 : 201);
  } catch (err) {
    return errorJson(err);
  }
}
