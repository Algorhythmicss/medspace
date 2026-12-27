import { assertAssessmentOrigin } from "@/lib/assessment-server";
import { db } from "@/lib/db";
import { ClinicError } from "@/lib/live-clinic";
import { liveActor } from "@/lib/live-clinic-server";
import { boundedJson, liveFailure, liveJson } from "@/lib/live-http";
import { inviteQueueEnabled, limitQueueAccess } from "@/lib/queue-engine";
import { receptionMatch } from "@/lib/queue-controls";

export const runtime = "nodejs";
export async function POST(request: Request) {
  try {
    if (!inviteQueueEnabled()) return liveJson({ message: "Not found" }, 404);
    assertAssessmentOrigin(request);
    const actor = await liveActor();
    if (!actor || actor.kind === "patient")
      throw new ClinicError(403, "staff", "Sign in at reception first.");
    await limitQueueAccess("lookup:" + actor.kind, 60);
    const body = await boundedJson(request);
    if (
      Object.keys(body).length !== 1 ||
      (typeof body.publicId !== "string" && typeof body.entryId !== "string")
    )
      throw new ClinicError(
        400,
        "fields",
        "Scan a patient ID or choose a booking.",
      );
    const { match } = await db.$transaction((tx) => receptionMatch(tx, body), {
      isolationLevel: "RepeatableRead",
    });
    return liveJson(match);
  } catch (error) {
    return liveFailure(error);
  }
}
