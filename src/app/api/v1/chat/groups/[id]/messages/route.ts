import type { NextRequest } from "next/server";
import { z } from "zod";
import { assertSameOrigin, requireRequestActor } from "@/server/auth/session";
import { listChatMessages, sendChatMessage } from "@/server/chat/service";
import { errorJson, okJson } from "@/server/errors";

export const runtime = "nodejs";

const SendMessageSchema = z.object({
  body: z.string().max(4000).optional(),
  fileIds: z.array(z.string().uuid()).max(10).optional(),
  replyToId: z.string().uuid().nullable().optional(),
});

export async function GET(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  try {
    const actor = await requireRequestActor(request);
    const { id } = await context.params;
    const url = new URL(request.url);
    const limit = Number(url.searchParams.get("limit") || 100);
    const messages = await listChatMessages(actor, id, Number.isFinite(limit) ? limit : 100);
    return okJson(messages);
  } catch (err) {
    return errorJson(err);
  }
}

export async function POST(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  try {
    assertSameOrigin(request);
    const actor = await requireRequestActor(request);
    const { id } = await context.params;
    const input = SendMessageSchema.parse(await request.json());
    const created = await sendChatMessage(actor, id, input);
    return okJson(created, 201);
  } catch (err) {
    return errorJson(err);
  }
}
