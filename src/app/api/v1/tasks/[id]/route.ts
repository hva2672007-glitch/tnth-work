import type { NextRequest } from "next/server";
import { assertSameOrigin, requireRequestActor } from "@/server/auth/session";
import { deleteTask } from "@/server/missions/workflow";
import { errorJson, okJson } from "@/server/errors";

export const runtime = "nodejs";

export async function DELETE(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    assertSameOrigin(request);
    const actor = await requireRequestActor(request);
    const { id } = await params;
    let reason = "";
    try {
      const body = (await request.json()) as { reason?: string };
      if (typeof body?.reason === "string") reason = body.reason;
    } catch {
      // optional body
    }
    const res = await deleteTask(actor, id, reason);
    return okJson(res);
  } catch (err) {
    return errorJson(err);
  }
}
