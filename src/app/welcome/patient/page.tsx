import { redirect } from "next/navigation";
import { cookies } from "next/headers";
import { readChooserToken } from "@/lib/patientLink";
import { readPatientSession } from "@/lib/session";
import { queueAccount, portalEnabled, portalUrl } from "@/lib/queue-portal";
import GuestInvite from "@/components/live/GuestInvite";
import PatientTabs from "@/components/live/PatientTabs";
import PatientSignOut from "@/components/PatientSignOut";
import Link from "next/link";
import type { Metadata } from "next";
import { ChevronLeft, MessageCircle, Phone } from "lucide-react";
import { ArtBand } from "@/components/Art";
import OpenMyPlan from "@/components/OpenMyPlan";
import ContinueWithGoogle from "@/components/ContinueWithGoogle";
import { inviteQueueEnabled } from "@/lib/queue-engine";

import { QrCode, ChevronRight } from "lucide-react";
import { db } from "@/lib/db";
import { waLink, telLink } from "@/lib/phone";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Open your care plan",
  robots: { index: false, follow: false },
};

export default async function PatientEntry({
  searchParams,
}: {
  searchParams: Promise<{ e?: string; care?: string }>;
}) {
  const { e, care } = await searchParams;
  const portal = portalEnabled();
  const [account, session, jar] = await Promise.all([
    queueAccount(),
    readPatientSession(),
    cookies(),
  ]);
  if (account && !care && !e) redirect("/welcome/queue");
  if (!e && session && portal) {
    const patient = await db.patient.findUnique({
      where: { id: session.p },
      select: { linkVersion: true },
    });
    if (patient?.linkVersion === session.v) redirect("/plan");
  }
  if (
    account &&
    !e &&
    care &&
    (await readChooserToken(jar.get("medspace_choose")?.value ?? ""))
  )
    redirect("/welcome/patient/who");
  const clinic = await db.clinic
    .findUnique({ where: { id: "clinic" } })
    .catch(() => null);
  const waHref = waLink(clinic?.phone);
  const telHref = telLink(clinic?.phone);

  return (
    <div className="py-6">
      <Link
        href="/welcome"
        className="-ml-2 mb-4 inline-flex items-center gap-1 rounded-full p-2 text-ink3 transition-opacity active:opacity-60"
      >
        <ChevronLeft size={20} />
        <span className="t-cap">Back</span>
      </Link>

      {account ? (
        <PatientTabs care />
      ) : (
        !portal &&
        inviteQueueEnabled() && (
          <Link
            href={portalUrl()}
            className="card mb-4 flex items-center gap-3 p-4"
          >
            <span className="rounded-2xl bg-perisoft p-3 text-peri">
              <QrCode aria-hidden size={25} />
            </span>
            <div className="flex-1">
              <h2 className="t-head">My clinics &amp; queue</h2>
              <p className="t-cap mt-1 text-ink2">
                Join by invite, book a place or show your ID.
              </p>
            </div>
            <ChevronRight className="text-peri" aria-hidden size={20} />
          </Link>
        )
      )}
      <div className="relative my-4 overflow-hidden rounded-[26px] shadow-[var(--lift-lg)]">
        <ArtBand name="discharge" height="h-[186px]" priority />
        <div className="absolute inset-0 bg-gradient-to-t from-[rgba(70,79,150,0.92)] via-[rgba(70,79,150,0.4)] to-transparent" />
        <div className="absolute inset-x-0 bottom-0 p-5">
          <h1 className="t-title text-white">
            {portal && !account ? "My clinics & care plan" : "Your care plan"}
          </h1>
          <p className="t-cap mt-1 text-periink2">
            {portal && !account
              ? "Your bookings, prescriptions and follow-ups"
              : "Medicines, tests and your next visit"}
          </p>
        </div>
      </div>

      {/* Deliberately neutral: never reveal whether a Google account belongs to
          a patient here — for a specialist clinic, "you're a patient" is itself
          sensitive. Same message whether or not the account is linked. */}
      {e === "nolink" && (
        <div className="card mb-4 border border-[color:var(--butter)]/30 p-4">
          <p className="t-body text-ink2">
            If your clinic has linked this account, your plan will open.
            Otherwise, open the link from WhatsApp, or ask the clinic to send
            it.
          </p>
        </div>
      )}

      {account ? (
        <section className="card p-5">
          <p className="t-head">
            Signed in{account.name ? ` as ${account.name}` : ""}
          </p>
          <p className="t-body mt-2 text-ink2">
            No approved plan is open. Use the private link from your clinic, or
            ask the doctor to approve your Google account.
          </p>
          <details className="mt-2">
            <summary className="t-cap cursor-pointer py-3 font-semibold text-peri">
              Already approved? Refresh sign-in
            </summary>
            <ContinueWithGoogle />
          </details>
          <PatientSignOut />
        </section>
      ) : (
        <section className="card space-y-3 p-5">
          <h2 className="t-head">
            {portal ? "One account for your care" : "Open your plan"}
          </h2>
          <ContinueWithGoogle />
        </section>
      )}
      {portal && !account && <GuestInvite />}
      <section className="card mt-4 p-5">
        <h2 className="t-head">Have a plan link?</h2>
        <p className="t-cap mb-3 mt-1 text-ink2">
          Paste the private link from {clinic?.clinicName ?? "your clinic"}.
        </p>
        <OpenMyPlan />
      </section>

      {(waHref || telHref) && (
        <div className="card mt-4 p-5">
          <p className="t-head">Can’t find your link?</p>
          <p className="t-body mt-1 text-ink2">
            Message the clinic and they’ll send it again.
          </p>
          <div className="mt-3 flex gap-2">
            {waHref && (
              <a
                href={waHref}
                target="_blank"
                rel="noopener noreferrer"
                className="btn inline-flex items-center gap-1.5 bg-jade px-4 py-2.5 text-[14px] text-white"
              >
                <MessageCircle size={15} strokeWidth={2.2} /> WhatsApp
              </a>
            )}
            {telHref && (
              <a
                href={telHref}
                className="btn inline-flex items-center gap-1.5 bg-sunk px-4 py-2.5 text-[14px] text-ink"
              >
                <Phone size={15} strokeWidth={2.2} /> Call
              </a>
            )}
          </div>
        </div>
      )}

      <p className="t-micro mt-6 px-2 text-center text-ink3">
        Your records are private, opened only with your link or your linked
        Google account.
      </p>
    </div>
  );
}
