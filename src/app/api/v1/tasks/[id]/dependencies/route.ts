import type { NextRequest } from "next/server";
import { z } from "zod";
import { assertSameOrigin, requireRequestActor } from "@/server/auth/session";
import { updateTaskDependencies } from "@/server/missions/workflow";
import { errorJson, okJson } from "@/server/errors";

export const runtime = "nodejs";

const UpdateDependenciesSchema = z.object({
  predecessorTaskIds: z.array(z.string().uuid()),
});

export async function PATCH(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    assertSameOrigin(request);
    const actor = await requireRequestActor(request);
    const { id } = await params;
    const input = UpdateDependenciesSchema.parse(await request.json());
    const result = await updateTaskDependencies(actor, id, input.predecessorTaskIds);
    return okJson(result);
  } catch (err) {
    return errorJson(err);
  }
}
