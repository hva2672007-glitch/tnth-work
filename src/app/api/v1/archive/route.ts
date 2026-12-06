import type { NextRequest } from "next/server";
import { z } from "zod";
import { assertSameOrigin, requireRequestActor } from "@/server/auth/session";
import {
  archiveCompletedMission,
  createArchiveDocument,
  listArchiveDocuments,
} from "@/server/archive/service";
import { errorJson, okJson } from "@/server/errors";
import type { ArchiveBlock } from "@/lib/constants";

export const runtime = "nodejs";

const CreateArchiveSchema = z.union([
  z.object({
    missionId: z.string().uuid(),
    block: z.enum(["CONFIDENTIAL", "TOP_SECRET", "COUNCIL_MINUTES", "GENERAL_MINUTES"]).optional(),
    note: z.string().max(1000).optional(),
  }),
  z.object({
    block: z.enum(["CONFIDENTIAL", "TOP_SECRET", "COUNCIL_MINUTES", "GENERAL_MINUTES"]),
    title: z.string().trim().min(3, "Tên tài liệu tối thiểu 3 ký tự.").max(240),
    description: z.string().max(4000).optional(),
    securityStamp: z.enum(["NORMAL", "CONFIDENTIAL", "TOP_SECRET"]).optional(),
    links: z.array(z.object({ label: z.string().max(160), url: z.string().url() })).max(20).optional(),
    fileIds: z.array(z.string().uuid()).max(20).optional(),
  }),
]);

export async function GET(request: NextRequest) {
  try {
    const actor = await requireRequestActor(request);
    const url = new URL(request.url);
    const block = (url.searchParams.get("block") || undefined) as ArchiveBlock | undefined;
    const search = url.searchParams.get("q") || undefined;
    const data = await listArchiveDocuments(actor, { block, search });
    return okJson(data);
  } catch (err) {
    return errorJson(err);
  }
}

export async function POST(request: NextRequest) {
  try {
    assertSameOrigin(request);
    const actor = await requireRequestActor(request);
    const input = CreateArchiveSchema.parse(await request.json());
    if ("missionId" in input) {
      const created = await archiveCompletedMission(actor, input.missionId, {
        block: input.block,
        note: input.note,
      });
      return okJson(created, 201);
    }
    const created = await createArchiveDocument(actor, input);
    return okJson(created, 201);
  } catch (err) {
    return errorJson(err);
  }
}
