import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { z } from "zod";
import { authenticateWithPassword } from "@/server/auth/login";
import {
  assertSameOrigin,
  buildSessionCookieOptions,
  createSessionForMember,
  SESSION_COOKIE_NAME,
} from "@/server/auth/session";
import { writeAudit } from "@/server/audit/service";
import { errorJson } from "@/server/errors";

export const runtime = "nodejs";

const LoginSchema = z.object({
  username: z.string().trim().min(2, "Vui lòng nhập tên đăng nhập.").max(200),
  password: z.string().min(1, "Vui lòng nhập mật khẩu.").max(200),
});

/**
 * Đăng nhập bằng mật khẩu: tài khoản nội bộ (provider = 'local') và,
 * khi PORTAL_AUTH_MODE=shared, tài khoản thanhnientruonghoc.io.vn.
 */
export async function POST(request: NextRequest) {
  try {
    assertSameOrigin(request);
    const input = LoginSchema.parse(await request.json());
    const clientIp = request.headers.get("x-client-ip");
    const result = await authenticateWithPassword(input.username, input.password, clientIp);

    const token = await createSessionForMember(result.memberId, {
      userAgent: request.headers.get("user-agent"),
      ipAddress: clientIp,
    });
    await writeAudit({
      actorId: result.memberId,
      action: "AUTH_LOGIN_SUCCESS",
      targetType: "SESSION",
      targetId: result.memberId,
      safeDiff: { source: result.source },
    });

    const isHttps =
      request.headers.get("x-forwarded-proto")?.includes("https") ||
      new URL(request.url).protocol === "https:";
    const res = NextResponse.json({
      data: {
        ok: true,
        memberId: result.memberId,
        displayName: result.displayName,
        role: result.role,
        mustChangePassword: result.mustChangePassword,
      },
    });
    res.cookies.set(SESSION_COOKIE_NAME, token, buildSessionCookieOptions(isHttps));
    return res;
  } catch (err) {
    return errorJson(err);
  }
}
