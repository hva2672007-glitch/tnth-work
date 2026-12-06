import type { NextRequest } from "next/server";
import { z } from "zod";
import { assertSameOrigin, requireRequestActor } from "@/server/auth/session";
import { createChatGroup, listChatCandidates, listChatGroups } from "@/server/chat/service";
import { errorJson, okJson } from "@/server/errors";

export const runtime = "nodejs";

const CreateChatGroupSchema = z.object({
  name: z.string().trim().min(2, "Tên nhóm chat tối thiểu 2 ký tự.").max(140),
  description: z.string().max(500).optional(),
  memberIds: z.array(z.string().uuid()).max(200).default([]),
});

export async function GET(request: NextRequest) {
  try {
    const actor = await requireRequestActor(request);
    const [groups, candidates] = await Promise.all([
      listChatGroups(actor),
      listChatCandidates(actor),
    ]);
    return okJson({ groups, candidates });
  } catch (err) {
    return errorJson(err);
  }
}

export async function POST(request: NextRequest) {
  try {
    assertSameOrigin(request);
    const actor = await requireRequestActor(request);
    const input = CreateChatGroupSchema.parse(await request.json());
    const created = await createChatGroup(actor, input);
    return okJson(created, 201);
  } catch (err) {
    return errorJson(err);
  }
}
