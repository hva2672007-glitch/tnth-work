import type { NextRequest } from "next/server";
import { z } from "zod";
import { assertSameOrigin, requireRequestActor } from "@/server/auth/session";
import { createMeeting, listMeetings } from "@/server/meetings/service";
import { errorJson, okJson } from "@/server/errors";
import type { MeetingType } from "@/lib/constants";

export const runtime = "nodejs";

const CreateMeetingSchema = z.object({
  title: z.string().trim().min(3, "Tên cuộc họp tối thiểu 3 ký tự.").max(240),
  meetingType: z.enum(["COUNCIL", "TEAM", "ALL_HANDS"]),
  teamId: z.string().uuid().nullable().optional().or(z.literal("")),
  scheduledAt: z.string().min(1, "Vui lòng chọn thời gian họp."),
  minutesDueAt: z.string().nullable().optional(),
  agenda: z.string().max(4000).optional(),
  meetingUrl: z.string().max(1000).optional(),
  attachmentFileIds: z.array(z.string().uuid()).max(20).optional(),
  linkedCouncilItemIds: z.array(z.string().uuid()).max(30).optional(),
});

export async function GET(request: NextRequest) {
  try {
    const actor = await requireRequestActor(request);
    const url = new URL(request.url);
    const meetingType = (url.searchParams.get("type") || undefined) as MeetingType | undefined;
    const list = await listMeetings(actor, { meetingType });
    return okJson(list);
  } catch (err) {
    return errorJson(err);
  }
}

export async function POST(request: NextRequest) {
  try {
    assertSameOrigin(request);
    const actor = await requireRequestActor(request);
    const input = CreateMeetingSchema.parse(await request.json());
    const created = await createMeeting(actor, {
      ...input,
      teamId: input.teamId ? input.teamId : null,
    });
    return okJson(created, 201);
  } catch (err) {
    return errorJson(err);
  }
}
