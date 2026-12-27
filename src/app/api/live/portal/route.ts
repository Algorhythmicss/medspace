import { assertAssessmentOrigin } from "@/lib/assessment-server";
import { ClinicError } from "@/lib/live-clinic";
import {
  boundedJson,
  liveFailure,
  liveHeaders,
  liveJson,
} from "@/lib/live-http";
import {
  queueAccount,
  portalEnabled,
  joinClinic,
  previewInvite,
  memberBoard,
  bookOrCancel,
  viewFor,
  unchangedLocalBoard,
} from "@/lib/queue-portal";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

async function accountFor(request: Request) {
  const account = await queueAccount();
  if (!account || request.headers.get("x-queue-view") !== viewFor(account))
    throw new ClinicError(
      401,
      "account",
      "This sign-in changed. Open My clinics again.",
    );
  return account;
}
export async function GET(request: Request) {
  try {
    if (!portalEnabled()) return liveJson({ message: "Not found" }, 404);
    const query = new URL(request.url).searchParams;
    const key = query.get("clinic"),
      version = query.get("version") ?? undefined;
    if (
      await unchangedLocalBoard(
        key,
        version,
        request.headers.get("x-queue-view"),
      )
    )
      return new Response(null, { status: 204, headers: liveHeaders });
    const account = await accountFor(request);
    const board = await memberBoard(account, key, version);
    return board
      ? liveJson(board)
      : new Response(null, { status: 204, headers: liveHeaders });
  } catch (error) {
    return liveFailure(error);
  }
}

export async function POST(request: Request) {
  try {
    if (!portalEnabled()) return liveJson({ message: "Not found" }, 404);
    assertAssessmentOrigin(request);
    const account = await accountFor(request);
    const body = await boundedJson(request);
    const fields =
      body.kind === "preview"
        ? ["code"]
        : body.kind === "join"
          ? ["code", "name", "phone"]
          : body.kind === "book"
            ? ["clinicKey", "dayKey", "commandId"]
            : body.kind === "cancel"
              ? ["clinicKey", "dayKey", "commandId", "number", "revision"]
              : [];
    if (
      !fields.length ||
      Object.keys(body).some((key) => key !== "kind" && !fields.includes(key))
    )
      throw new ClinicError(400, "fields", "Use the actions on My clinics.");
    if (body.kind === "preview")
      return liveJson(await previewInvite(account, body.code));
    if (body.kind === "join") return liveJson(await joinClinic(account, body));
    await bookOrCancel(account, body);
    return liveJson(await memberBoard(account, body.clinicKey));
  } catch (error) {
    return liveFailure(error);
  }
}
