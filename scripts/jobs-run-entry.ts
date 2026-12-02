import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { runScheduledJobs } from "../src/server/jobs/runner";
import { sendTestEmail, verifySmtp } from "../src/server/notifications/email";

function loadEnv(filePath: string) {
  if (!existsSync(filePath)) return;
  for (const line of readFileSync(filePath, "utf8").split(/\r?\n/)) {
    const t = line.trim();
    if (!t || t.startsWith("#")) continue;
    const eq = t.indexOf("=");
    if (eq > 0 && !(t.slice(0, eq).trim() in process.env)) {
      process.env[t.slice(0, eq).trim()] = t.slice(eq + 1).trim();
    }
  }
}

loadEnv(path.resolve(process.cwd(), ".env.local"));
loadEnv(path.resolve(process.cwd(), ".env"));

function done(task: Promise<unknown>, okMessage: string) {
  task
    .then(() => {
      console.log(`[TNTH-WORK][EMAIL] ${okMessage}`);
      process.exit(0);
    })
    .catch((err) => {
      console.error("[TNTH-WORK][EMAIL] Lỗi:", err instanceof Error ? err.message : err);
      process.exit(1);
    });
}

const args = process.argv.slice(2);
const testEmailIdx = args.indexOf("--test-email");

if (args.includes("--verify-email")) {
  // Kiểm tra đăng nhập SMTP, không gửi thư
  done(verifySmtp(), "Kết nối và đăng nhập SMTP thành công.");
} else if (testEmailIdx >= 0) {
  const to = args[testEmailIdx + 1] ?? "";
  done(sendTestEmail(to), `Đã gửi email thử tới ${to}.`);
} else {
  runScheduledJobs()
    .then((report) => {
      console.log("[TNTH-WORK][JOBS]", JSON.stringify(report));
      process.exit(report.errors.length > 0 ? 1 : 0);
    })
    .catch((err) => {
      console.error("[TNTH-WORK][JOBS] Fatal error:", err);
      process.exit(1);
    });
}
