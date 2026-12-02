import path from "node:path";
import { Readable } from "node:stream";
import type { ReadableStream as NodeWebReadableStream } from "node:stream/web";
import busboy from "busboy";
import { AppError } from "@/server/errors";
import { discardIncoming, receiveToIncoming, validateFileName, type IncomingFile } from "@/server/storage/local-storage";

const FILE_FIELDS = new Set(["files", "file"]);

export interface MultipartLimits {
  maxFiles: number;
  /** Giới hạn mỗi tệp khi nhận; giới hạn theo mục đích (ảnh đại diện…) kiểm tra lại lúc chuyển vào kho */
  maxFileBytes: number;
  maxTotalBytes: number;
}

/**
 * Đọc request multipart/form-data theo luồng: mỗi tệp ghi thẳng xuống `<UPLOAD_DIR>/.incoming`,
 * RAM dùng cố định vài chục KB bất kể tệp lớn cỡ nào. Tệp nhận xong được đẩy vào `sink` để người gọi
 * kiểm tra, chuyển vào kho hoặc dọn (discardIncoming); tệp đang ghi dở khi lỗi tự xóa tệp tạm.
 * Gặp lỗi đầu tiên (đuôi cấm, quá dung lượng, quá số tệp) thì dừng đọc request ngay.
 */
export function receiveMultipartUpload(
  body: ReadableStream<Uint8Array>,
  contentType: string,
  dir: string,
  limits: MultipartLimits,
  sink: IncomingFile[],
): Promise<Record<string, string>> {
  return new Promise((resolve, reject) => {
    let parser: busboy.Busboy;
    try {
      parser = busboy({
        headers: { "content-type": contentType },
        // Trình duyệt gửi tên tệp tiếng Việt dạng UTF-8 thô
        defParamCharset: "utf8",
        preservePath: true,
        limits: { files: limits.maxFiles, fields: 20, fieldSize: 4096, parts: limits.maxFiles + 20 },
      });
    } catch {
      reject(new AppError(400, "INVALID_FORM_DATA", "Yêu cầu gửi dữ liệu dạng multipart/form-data."));
      return;
    }

    const source = Readable.fromWeb(body as unknown as NodeWebReadableStream<Uint8Array>);
    const fields: Record<string, string> = {};
    const pending: Promise<unknown>[] = [];
    // Tệp ghi xong không theo thứ tự gửi lên; giữ thứ tự gốc để kết quả trả về đúng thứ tự người dùng chọn
    const order = new Map<IncomingFile, number>();
    let fileIndex = 0;
    let totalBytes = 0;
    let failed = false;

    const fail = (err: unknown) => {
      if (failed) return;
      failed = true;
      source.unpipe(parser);
      parser.removeAllListeners("file");
      // Hủy parser để luồng tệp đang ghi dở báo lỗi (tệp tạm bị xóa), rồi đọc bỏ phần còn lại của request
      // để trình duyệt nhận được thông báo lỗi thay vì kết nối bị cắt. Caddy giới hạn thân request 110 MB.
      parser.destroy();
      source.resume();
      const error =
        err instanceof AppError
          ? err
          : new AppError(400, "INVALID_FORM_DATA", "Dữ liệu tải lên bị gián đoạn hoặc không hợp lệ.");
      // Chờ các tệp đang ghi dừng hẳn và tự dọn tệp tạm rồi mới báo lỗi
      void Promise.all(pending).then(() => reject(error));
    };

    parser.on("field", (name, value) => {
      fields[name] = value;
    });

    parser.on("file", (name, file, info) => {
      // Lỗi của từng luồng tệp (khi hủy parser) đã được xử lý qua fail(); tránh lỗi "unhandled"
      file.on("error", () => {});
      if (failed || !FILE_FIELDS.has(name) || !info.filename) {
        file.resume();
        return;
      }
      // preservePath: giữ đường dẫn thư mục khi tải cả thư mục, tên gốc là phần cuối
      const rawName = info.filename.replace(/\\/g, "/");
      const originalName = path.posix.basename(rawName);
      const relativePath = rawName.includes("/") ? rawName : null;
      try {
        // Kiểm tra đuôi tệp ngay, chưa ghi byte nào xuống đĩa
        validateFileName(originalName, "SUBMISSION");
      } catch (err) {
        file.resume();
        fail(err);
        return;
      }
      const index = fileIndex++;
      const job = receiveToIncoming(
        file,
        { dir, originalName, relativePath, maxBytes: limits.maxFileBytes },
        (n) => {
          totalBytes += n;
          if (totalBytes > limits.maxTotalBytes) {
            throw new AppError(
              413,
              "SUBMISSION_TOO_LARGE",
              `Tổng dung lượng vượt quá giới hạn (${Math.round(limits.maxTotalBytes / (1024 * 1024))} MB).`,
            );
          }
        },
      ).then((entry) => {
        // Lỗi ở tệp khác xảy ra trong lúc tệp này đang ghi: tự xóa tệp tạm này
        if (failed) return discardIncoming([entry]);
        order.set(entry, index);
        sink.push(entry);
      }, fail);
      pending.push(job);
    });

    parser.on("filesLimit", () =>
      fail(new AppError(400, "TOO_MANY_FILES", `Tối đa ${limits.maxFiles} tệp cho mỗi lần tải lên.`)),
    );
    parser.on("error", fail);
    source.on("error", fail);
    parser.on("close", () => {
      void Promise.all(pending).then(() => {
        if (failed) return;
        sink.sort((a, b) => (order.get(a) ?? 0) - (order.get(b) ?? 0));
        resolve(fields);
      });
    });

    source.pipe(parser);
  });
}
