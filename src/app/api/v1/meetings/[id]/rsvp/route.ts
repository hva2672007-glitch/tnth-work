import type { NextRequest } from "next/server";
import { z } from "zod";
import { assertSameOrigin, requireRequestActor } from "@/server/auth/session";
import { respondMeetingRsvp } from "@/server/meetings/service";
import { errorJson, okJson } from "@/server/errors";

export const runtime = "nodejs";

const RsvpSchema = z.object({
  status: z.enum(["ATTENDING", "DECLINED"]),
  reason: z.string().max(500).optional(),
});

export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    assertSameOrigin(request);
    const actor = await requireRequestActor(request);
    const { id } = await params;
    const input = RsvpSchema.parse(await request.json());
    const res = await respondMeetingRsvp(actor, id, input);
    return okJson(res);
  } catch (err) {
    return errorJson(err);
  }
}
