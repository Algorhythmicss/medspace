"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { X } from "lucide-react";

type Role = "Doctor" | "Patient" | "Staff";
type Feature = { title: string; detail: string; needs?: "live" | "assessment" };
const features: Record<Role, Feature[]> = {
  Doctor: [
    { title: "Find the patient, not the paperwork", detail: "Search by name, phone or file number; register patients, import a list and merge duplicate records." },
    { title: "Pick up where the last visit ended", detail: "Review the patient briefing, previous consultations, medicines, allergies and measured trends in one chart." },
    { title: "Review the story before the consultation", detail: "Read the short patient assessment and accept or dismiss reported history. Uploaded documents stay quarantined until cleared.", needs: "assessment" },
    { title: "Keep the queue moving", detail: "Call the next patient, start and finish visits, pause the queue and set the consultation average used for approximate waits.", needs: "live" },
    { title: "Write without starting from scratch", detail: "Record the consultation, repeat or edit a prescription, use saved medicine sets, and add advice, tests and follow-up dates." },
    { title: "Give patients something they can return to", detail: "Print prescriptions, create medical letters and share the care-plan link through WhatsApp." },
    { title: "See who needs a follow-up", detail: "Find due and overdue tasks, patients who have not returned, and whether a shared plan was opened or answered." },
    { title: "Follow progress between visits", detail: "Request progress photos and review them; record, preview and share a short voice message with the patient.", needs: "live" },
  ],
  Patient: [
    { title: "Know where you are in the queue", detail: "Open your queue QR or link for your number, position and an approximate wait when available. Other patients’ details stay hidden.", needs: "live" },
    { title: "Tell your story before the visit", detail: "Answer three short questions about your concern, duration and relevant context. The doctor reviews what you submit.", needs: "assessment" },
    { title: "Keep older information together", detail: "Submit previous prescriptions, reports and reported medicines or allergies for review. Documents remain quarantined until cleared." },
    { title: "Remember what to do next", detail: "Revisit medicines, advice, tests and your follow-up date in the care plan, with English and Hindi views and a print option." },
    { title: "Keep the clinic updated", detail: "Reply to a follow-up with coming, booked or not coming, and log blood pressure, blood sugar or weight from home." },
    { title: "Share progress and replay instructions", detail: "Send photos when the doctor requests them and listen again to voice messages the doctor has shared.", needs: "live" },
    { title: "Return without installing an app", detail: "Open your personal care link, or return with Google after linking your account from the plan." },
  ],
  Staff: [
    { title: "Check people in without a second register", detail: "Find returning patients or register someone new, then add their arrival to the live queue." },
    { title: "Keep the desk and doctor in sync", detail: "See waiting, called and in-consultation states update; remove a waiting arrival when someone leaves.", needs: "live" },
    { title: "Prepare a useful handoff", detail: "Record the visit reason and permitted vitals such as blood pressure, pulse, weight and temperature." },
    { title: "Give patients their place in line", detail: "Issue a private queue QR or link so patients can check their number and position on their own phone.", needs: "live" },
    { title: "Help with older records", detail: "Submit reported history and older records for a waiting patient. The doctor reviews them; staff cannot open the clinical chart." },
  ],
};
const hrefs: Record<Role, string> = { Doctor: "/login", Patient: "/welcome/patient", Staff: "/login?desk=1" };
const dismissedKey = "medspace-demo-guide-v1";

export default function DemoGuide({ hasStaff, live, assessment }: { hasStaff: boolean; live: boolean; assessment: boolean }) {
  const [role, setRole] = useState<Role>("Doctor");
  const dialog = useRef<HTMLDialogElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const opener = useRef<HTMLButtonElement>(null);
  const roles: Role[] = hasStaff ? ["Doctor", "Patient", "Staff"] : ["Doctor", "Patient"];
  const visible = features[role].filter((item) => !item.needs || (item.needs === "live" ? live : assessment));

  useEffect(() => {
    let dismissed = false;
    try { dismissed = sessionStorage.getItem(dismissedKey) === "yes"; } catch { /* The guide still works without storage. */ }
    if (!dismissed) dialog.current?.showModal();
    const element = dialog.current;
    return () => element?.close();
  }, []);

  function rememberDismissal() {
    try { sessionStorage.setItem(dismissedKey, "yes"); } catch { /* Dismissing must not depend on storage. */ }
  }
  function close() {
    rememberDismissal();
    dialog.current?.close();
    opener.current?.focus();
  }

  return (
    <>
      <button ref={opener} type="button" onClick={() => dialog.current?.showModal()} className="mb-5 min-h-11 self-start text-[14px] font-semibold text-peri underline underline-offset-4">
        Explore what Medspace does
      </button>
      <dialog ref={dialog} aria-labelledby="demo-guide-title" onCancel={rememberDismissal} className="fixed inset-0 m-auto max-h-[90dvh] w-[calc(100%-24px)] max-w-[620px] overflow-hidden rounded-2xl border border-hairline bg-white p-0 text-ink shadow-xl backdrop:bg-black/30">
        <div className="flex max-h-[90dvh] flex-col">
          <header className="shrink-0 border-b border-hairline px-5 pb-4 pt-5 sm:px-7">
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="text-[12px] font-medium text-ink2">A guide to the demo</p>
                <h2 id="demo-guide-title" className="mt-1 text-[25px] font-semibold leading-tight tracking-tight">What can Medspace help with?</h2>
              </div>
              <button type="button" onClick={close} aria-label="Close feature guide" className="-mr-2 -mt-2 flex h-11 w-11 shrink-0 items-center justify-center rounded-full hover:bg-perisoft focus-visible:outline-2 focus-visible:outline-peri"><X size={20} /></button>
            </div>
            <div role="group" aria-label="Choose an interface" className="mt-4 flex gap-1 rounded-xl bg-slate-50 p-1">
              {roles.map((item) => <button key={item} type="button" aria-pressed={role === item} onClick={() => { setRole(item); list.current?.scrollTo({ top: 0 }); }} className={`min-h-11 flex-1 rounded-lg text-[14px] font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-peri ${role === item ? "bg-peri text-white" : "text-ink2 hover:bg-perisoft"}`}>{item}</button>)}
            </div>
          </header>
          <div ref={list} className="min-h-0 overflow-y-auto overscroll-contain px-5 sm:px-7">
            <h3 className="sr-only">{role} features</h3>
            <ul className="divide-y divide-hairline">
              {visible.map((feature) => <li key={feature.title} className="py-4"><h4 className="text-[15px] font-semibold leading-snug">{feature.title}</h4><p className="mt-1 text-[13px] leading-relaxed text-ink2">{feature.detail}</p></li>)}
            </ul>
            {role === "Patient" && <p className="mb-4 rounded-lg bg-slate-50 p-3 text-[13px] leading-relaxed text-ink2">To explore a patient plan, open a synthetic patient’s chart in the doctor view and use its care-plan link. The queue QR opens queue status only.</p>}
          </div>
          <footer className="shrink-0 border-t border-hairline px-5 py-4 sm:px-7">
            <Link href={hrefs[role]} onClick={close} className="flex min-h-11 items-center justify-center rounded-xl bg-peri px-4 text-[14px] font-semibold text-white">Continue as {role === "Doctor" ? "doctor" : role === "Staff" ? "staff" : "a patient"}</Link>
            <p className="mt-2 text-center text-[11px] text-ink2">Synthetic demo. Clinical decisions stay with the doctor.</p>
          </footer>
        </div>
      </dialog>
    </>
  );
}
