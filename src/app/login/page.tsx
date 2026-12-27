import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import Link from "next/link";
import { Lock } from "lucide-react";
import { ArtBand } from "@/components/Art";
import PasscodeInput from "@/components/PasscodeInput";
import { db } from "@/lib/db";
import {
  createSessionValue,
  hashLoginKey,
  passcodeMatches,
  publicDemoPasscode,
  staffPasscodeMatches,
  sessionCookieName,
  sessionMaxAge,
} from "@/lib/auth";
import { setStaffSession } from "@/lib/session";

export const dynamic = "force-dynamic";

// A short numeric passcode is only safe if guessing is slow. Five wrong tries
// from one client in fifteen minutes and the door stops answering — enough to
// turn a sub-minute brute force into something that would take weeks, while a
// doctor who fat-fingers it a couple of times in the morning never notices.
const MAX_FAILURES = 5;
const WINDOW_MS = 15 * 60 * 1000;

export default async function Login({
  searchParams,
}: {
  searchParams: Promise<{ next?: string; e?: string; desk?: string }>;
}) {
  const { next, e, desk } = await searchParams;
  // Which door you came through. Each door accepts ONLY its own passcode, so a
  // code opens the role its screen is for — never the other one.
  const isDesk = desk === "1";
  const demoPasscode = publicDemoPasscode(isDesk ? "staff" : "doctor");

  async function signIn(formData: FormData) {
    "use server";
    const code = String(formData.get("passcode") ?? "");
    const target = String(formData.get("next") ?? "") || "/";
    // only allow same-app paths back (reject //host, /\host open-redirects)
    const safeTarget =
      target.startsWith("/") && !target.startsWith("//") && !target.startsWith("/\\")
        ? target
        : "/";
    const keepNext = next ? `&next=${encodeURIComponent(next)}` : "";
    // Keep the reception framing (and its wording) across a wrong-passcode retry.
    const keepDesk = isDesk ? "&desk=1" : "";

    // The throttle key must be an IP the CALLER cannot choose. x-forwarded-for is
    // client-prependable — its leftmost entry is whatever the caller sent — so
    // keying on it lets an attacker send a different XFF each request and get a
    // fresh bucket every time: the throttle becomes a no-op and the 6-digit code
    // is brute-forceable. Vercel sets x-real-ip / x-vercel-forwarded-for to the
    // true connecting IP and overwrites any client-supplied value, so trust those
    // first; the XFF fallback only runs locally/self-hosted where there is no
    // attacker between the client and this code.
    const h = await headers();
    const ip =
      h.get("x-real-ip")?.trim() ||
      h.get("x-vercel-forwarded-for")?.split(",")[0]?.trim() ||
      h.get("x-forwarded-for")?.split(",")[0]?.trim() ||
      "local";
    const key = await hashLoginKey(ip);
    const since = new Date(Date.now() - WINDOW_MS);

    // The throttle must never wedge the door shut on a DB hiccup — fail open on
    // the counter, but still enforce the passcode itself. Note redirect() throws
    // NEXT_REDIRECT, so the threshold check stays OUT of the try/catch.
    let failures = 0;
    try {
      failures = await db.loginAttempt.count({
        where: { key, failedAt: { gte: since } },
      });
    } catch (err) {
      console.error("login throttle check failed", err);
    }

    // Each door accepts only its own passcode: the reception door opens the
    // queue, the doctor door opens the clinic. (The doctor can still reach the
    // queue once inside — the proxy allows it — this only decides what the code
    // you type here unlocks.) Evaluate the code BEFORE the throttle gate — a
    // correct passcode IS the credential, so it must never be blocked, and only
    // a wrong guess counts against the limit. Both doors share this one IP
    // bucket; gating on the guess (not on arrival) stops one door's typos from
    // locking the other out.
    const isDoctor = !isDesk && passcodeMatches(code);
    const isStaff = isDesk && staffPasscodeMatches(code);
    if (!isDoctor && !isStaff) {
      if (failures >= MAX_FAILURES) {
        redirect(`/login?e=slow${keepNext}${keepDesk}`);
      }
      try {
        await db.loginAttempt.create({ data: { key } });
      } catch (err) {
        console.error("login attempt record failed", err);
      }
      redirect(`/login?e=1${keepNext}${keepDesk}`);
    }

    // Clean slate on success so a legitimate user never inherits a lockout.
    try {
      await db.loginAttempt.deleteMany({ where: { key } });
    } catch {
      // non-fatal — the window entries expire from relevance on their own
    }

    // Staff get the queue and nothing else; the doctor gets everything.
    if (isStaff) {
      await setStaffSession();
      redirect("/queue");
    }

    const jar = await cookies();
    jar.set(sessionCookieName, await createSessionValue("doctor"), {
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
      path: "/",
      maxAge: sessionMaxAge,
    });
    redirect(safeTarget);
  }

  return (
    <div className="mx-auto flex min-h-dvh w-full max-w-[380px] flex-col justify-center pb-24">
      <div className="mb-7 overflow-hidden rounded-[26px] shadow-[var(--lift-lg)]">
        <ArtBand name="reception" height="h-[168px]" priority />
      </div>

      <div className="mb-7 text-center">
        <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-2xl bg-perisoft text-peri">
          <Lock size={20} strokeWidth={2} />
        </div>
        <h1 className="t-title">{isDesk ? "Staff" : "medSpace"}</h1>
        <p className="t-body mt-1 text-ink2">
          {isDesk ? "Enter your staff passcode" : "Enter the clinic passcode"}
        </p>
      </div>

      <form action={signIn} className="space-y-2.5">
        <input type="hidden" name="next" value={next ?? ""} />
        {demoPasscode && (
          <aside aria-label="Demo access" className="flex items-center justify-between gap-4 rounded-xl border border-hairline px-4 py-3">
            <div>
              <p className="text-[14px] font-semibold text-ink">Demo access</p>
              <p className="text-[12px] text-ink2">{isDesk ? "Staff" : "Doctor"} passcode</p>
            </div>
            <code className="break-all text-right text-[20px] font-semibold tracking-[0.12em] text-ink">{demoPasscode}</code>
          </aside>
        )}
        <PasscodeInput />
        {e === "slow" ? (
          <p className="text-center text-[13px] font-medium text-coral">
            Too many attempts. Please wait a few minutes and try again.
          </p>
        ) : e ? (
          <p className="text-center text-[13px] font-medium text-coral">
            Wrong passcode. Try again.
          </p>
        ) : null}
        <button
          type="submit"
          className="w-full rounded-2xl bg-peri py-3.5 text-[17px] font-semibold text-white active:opacity-80"
        >
          Unlock
        </button>
      </form>

      <p className="t-cap mt-5 text-center text-ink3">
        {isDesk ? "Not staff?" : "Not the doctor?"}{" "}
        <Link href="/welcome" className="font-semibold text-peri">
          Go back
        </Link>
      </p>

      <p className="t-micro mt-4 text-center text-ink3">
        {demoPasscode
          ? "Synthetic data only. Please don’t enter real patient information."
          : "Patient records are confidential. Do not share this passcode."}
      </p>
    </div>
  );
}
