import type { NextRequest } from "next/server";
import { z } from "zod";
import { assertSameOrigin, requireRequestActor } from "@/server/auth/session";
import { toggleChatReaction } from "@/server/chat/service";
import { errorJson, okJson } from "@/server/errors";

export const runtime = "nodejs";

const ToggleReactionSchema = z.object({
  reaction: z.enum(["HEART", "LIKE", "HAHA", "SAD", "ANGRY"]),
});

export async function POST(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  try {
    assertSameOrigin(request);
    const actor = await requireRequestActor(request);
    const { id } = await context.params;
    const input = ToggleReactionSchema.parse(await request.json());
    const res = await toggleChatReaction(actor, id, input.reaction);
    return okJson(res);
  } catch (err) {
    return errorJson(err);
  }
}
