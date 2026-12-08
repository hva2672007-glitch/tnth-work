import type { NextRequest } from "next/server";
import { z } from "zod";
import { assertSameOrigin, requireRequestActor } from "@/server/auth/session";
import { deleteTask, updateTask } from "@/server/missions/workflow";
import { errorJson, okJson } from "@/server/errors";

export const runtime = "nodejs";

const PatchTaskSchema = z.object({
  title: z.string().trim().min(2, "Tên task tối thiểu 2 ký tự.").max(200).optional(),
  description: z.string().max(4000).optional(),
  deliverable: z.string().max(1000).optional(),
  ownerTeamId: z.string().uuid("Chọn tổ phụ trách hợp lệ.").optional(),
  reviewerId: z.string().uuid().nullable().optional(),
  weight: z.number().positive().max(20).optional(),
  submissionMode: z.enum(["INDIVIDUAL", "SHARED"]).optional(),
  deadline: z.string().optional(),
  deadlineReason: z.string().max(500).optional(),
});

export async function PATCH(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    assertSameOrigin(request);
    const actor = await requireRequestActor(request);
    const { id } = await params;
    const input = PatchTaskSchema.parse(await request.json());
    const res = await updateTask(actor, id, input);
    return okJson(res);
  } catch (err) {
    return errorJson(err);
  }
}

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
