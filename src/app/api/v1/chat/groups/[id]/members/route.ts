import type { NextRequest } from "next/server";
import { z } from "zod";
import { assertSameOrigin, requireRequestActor } from "@/server/auth/session";
import { updateChatGroupMembers } from "@/server/chat/service";
import { errorJson, okJson } from "@/server/errors";

export const runtime = "nodejs";

const UpdateMembersSchema = z.object({
  addMemberIds: z.array(z.string().uuid()).max(100).optional(),
  removeMemberIds: z.array(z.string().uuid()).max(100).optional(),
});

export async function POST(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  try {
    assertSameOrigin(request);
    const actor = await requireRequestActor(request);
    const { id } = await context.params;
    const input = UpdateMembersSchema.parse(await request.json());
    const res = await updateChatGroupMembers(actor, id, input);
    return okJson(res);
  } catch (err) {
    return errorJson(err);
  }
}
