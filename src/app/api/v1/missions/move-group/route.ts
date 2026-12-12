import type { NextRequest } from "next/server";
import { z } from "zod";
import { assertSameOrigin, requireRequestActor } from "@/server/auth/session";
import { moveMissionsToGroup } from "@/server/missions/workflow";
import { errorJson, okJson } from "@/server/errors";

export const runtime = "nodejs";

const MoveGroupSchema = z.object({
  missionIds: z.array(z.string().uuid()).min(1, "Vui lòng chọn ít nhất 01 nhiệm vụ.").max(100),
  targetGroupId: z.string().uuid().nullable().optional(),
  newGroupName: z.string().trim().max(160).nullable().optional(),
});

export async function POST(request: NextRequest) {
  try {
    assertSameOrigin(request);
    const actor = await requireRequestActor(request);
    const input = MoveGroupSchema.parse(await request.json());
    const res = await moveMissionsToGroup(actor, input);
    return okJson(res);
  } catch (err) {
    return errorJson(err);
  }
}
