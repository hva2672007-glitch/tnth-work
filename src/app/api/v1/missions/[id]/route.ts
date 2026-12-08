import type { NextRequest } from "next/server";
import { z } from "zod";
import { assertSameOrigin, requireRequestActor } from "@/server/auth/session";
import { deleteMission, getMissionDetail, updateMission } from "@/server/missions/workflow";
import { errorJson, okJson } from "@/server/errors";

export const runtime = "nodejs";

const PatchMissionSchema = z.object({
  version: z.number().int().min(1),
  groupId: z.string().uuid().optional(),
  ownerId: z.string().uuid().optional(),
  title: z.string().trim().min(3, "Tên nhiệm vụ tối thiểu 3 ký tự.").max(240).optional(),
  description: z.string().trim().min(3, "Mô tả yêu cầu tối thiểu 3 ký tự.").max(8000).optional(),
  expectedOutcome: z.string().max(4000).optional(),
  refs: z.array(z.object({ label: z.string().min(1), url: z.string().url("Link tài liệu tham chiếu không hợp lệ.") })).optional(),
  directiveAuthorities: z.array(z.string().min(1).max(200)).max(20).optional(),
  confidentiality: z.enum(["NORMAL", "CONFIDENTIAL", "TOP_SECRET"]).optional(),
  importance: z.enum(["KEY", "NORMAL"]).optional(),
  urgency: z.enum(["FLASH", "VERY_URGENT", "URGENT", "NORMAL"]).optional(),
  completionMode: z.enum(["TASKS_ONLY", "TASKS_AND_PUBLICATIONS", "PUBLICATIONS_ONLY"]).optional(),
  deadline: z.string().optional(),
  deadlineReason: z.string().max(500).optional(),
});

export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const actor = await requireRequestActor(request);
    const { id } = await params;
    const detail = await getMissionDetail(actor, id);
    return okJson(detail);
  } catch (err) {
    return errorJson(err);
  }
}

export async function PATCH(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    assertSameOrigin(request);
    const actor = await requireRequestActor(request);
    const { id } = await params;
    const input = PatchMissionSchema.parse(await request.json());
    const updated = await updateMission(actor, id, input);
    return okJson(updated);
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
      // body is optional on DELETE
    }
    const res = await deleteMission(actor, id, reason);
    return okJson(res);
  } catch (err) {
    return errorJson(err);
  }
}
