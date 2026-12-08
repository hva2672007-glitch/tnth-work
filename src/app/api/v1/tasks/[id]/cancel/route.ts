import type { NextRequest } from "next/server";
import { z } from "zod";
import { assertSameOrigin, requireRequestActor } from "@/server/auth/session";
import { cancelTask } from "@/server/missions/workflow";
import { errorJson, okJson } from "@/server/errors";

export const runtime = "nodejs";

const CancelTaskSchema = z.object({
  reason: z.string().trim().min(2, "Vui lòng nhập lý do hủy task.").max(500),
});

export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    assertSameOrigin(request);
    const actor = await requireRequestActor(request);
    const { id } = await params;
    const { reason } = CancelTaskSchema.parse(await request.json());
    const res = await cancelTask(actor, id, reason);
    return okJson(res);
  } catch (err) {
    return errorJson(err);
  }
}
