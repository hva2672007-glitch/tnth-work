import type { NextRequest } from "next/server";
import { z } from "zod";
import { assertSameOrigin, requireRequestActor } from "@/server/auth/session";
import { uploadMeetingMinutes } from "@/server/meetings/service";
import { errorJson, okJson } from "@/server/errors";

export const runtime = "nodejs";

const MinutesSchema = z.object({
  fileId: z.string().uuid("Chọn tệp biên bản PDF hợp lệ."),
  note: z.string().max(1000).optional(),
});

export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    assertSameOrigin(request);
    const actor = await requireRequestActor(request);
    const { id } = await params;
    const input = MinutesSchema.parse(await request.json());
    const res = await uploadMeetingMinutes(actor, id, input);
    return okJson(res);
  } catch (err) {
    return errorJson(err);
  }
}
