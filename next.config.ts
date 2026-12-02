import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  output: "standalone",
  serverExternalPackages: ["pg", "@electric-sql/pglite", "exceljs", "nodemailer"],
  // exceljs → is-generator-function → generator-function / async-function: Node 22 nạp tệp theo điều kiện
  // "module-sync" (require.mjs) mà bộ dò tệp của Next không chép vào bản standalone → xuất Excel lỗi
  // MODULE_NOT_FOUND. Chép nguyên hai gói nhỏ này kèm route xuất báo cáo.
  outputFileTracingIncludes: {
    "/api/v1/reports/export": [
      "./node_modules/generator-function/**/*",
      "./node_modules/async-function/**/*",
    ],
  },
  async headers() {
    return [
      {
        source: "/(.*)",
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "X-Frame-Options", value: "DENY" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
        ],
      },
    ];
  },
};

export default nextConfig;
