"use client";

import { useRef } from "react";
import { ArrowUpRight, Mail, MessageCircle, Phone, X } from "lucide-react";
import { clinicContact, contactLinks } from "@/lib/clinic-contact";

export default function ClinicContact() {
  const dialog = useRef<HTMLDialogElement>(null);
  const opener = useRef<HTMLButtonElement>(null);

  function close() {
    dialog.current?.close();
  }

  return (
    <>
      <aside aria-label="Try MedSpace for your clinic" className="fixed inset-x-0 bottom-0 z-40 border-t border-hairline bg-white/95 px-4 pb-[max(12px,env(safe-area-inset-bottom))] pt-3 backdrop-blur-md print:hidden">
        <div className="mx-auto flex w-full max-w-[428px] items-center justify-between gap-3">
          <div className="min-w-0">
            <p className="t-cap font-semibold text-ink">For your clinic</p>
            <p className="t-micro text-ink2">1 month free trial</p>
          </div>
          <button ref={opener} type="button" aria-haspopup="dialog" onClick={() => dialog.current?.showModal()} className="btn btn-primary inline-flex min-h-12 shrink-0 items-center justify-center gap-2 whitespace-nowrap px-5 ring-focus">
            Book a call <ArrowUpRight size={17} aria-hidden="true" />
          </button>
        </div>
      </aside>

      <dialog ref={dialog} aria-labelledby="clinic-contact-title" aria-describedby="clinic-contact-description" onClose={() => opener.current?.focus()} onClick={(event) => {
        if (event.target !== event.currentTarget) return;
        const bounds = event.currentTarget.getBoundingClientRect();
        if (event.clientX < bounds.left || event.clientX > bounds.right || event.clientY < bounds.top || event.clientY > bounds.bottom) close();
      }} className="fixed inset-0 m-auto max-h-[90dvh] w-[calc(100%-32px)] max-w-[428px] overflow-y-auto rounded-[26px] border border-hairline bg-white p-6 text-ink shadow-xl backdrop:bg-black/35 print:hidden">
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="label text-peri">Let’s meet your clinic</p>
            <h2 id="clinic-contact-title" className="t-title mt-2">A better day at<br />your practice.</h2>
          </div>
          <button type="button" onClick={close} aria-label="Close contact options" className="-mr-2 -mt-2 flex h-11 w-11 shrink-0 items-center justify-center rounded-full hover:bg-perisoft focus-visible:outline-2 focus-visible:outline-peri"><X size={20} aria-hidden="true" /></button>
        </div>
        <p id="clinic-contact-description" className="t-body mt-4 text-ink2">See how MedSpace fits your workflow. Ask about the 1-month free trial—no payment needed to book a conversation.</p>
        <div className="mt-6 space-y-3">
          <a href={contactLinks.whatsapp} target="_blank" rel="noopener noreferrer" referrerPolicy="no-referrer" className="card pressable flex min-h-14 items-center gap-3 p-4"><MessageCircle size={21} className="text-jade" aria-hidden="true" /><span className="t-head flex-1">WhatsApp</span><ArrowUpRight size={17} aria-hidden="true" /></a>
          <a href={contactLinks.gmail} target="_blank" rel="noopener noreferrer" referrerPolicy="no-referrer" className="card pressable flex min-h-14 items-center gap-3 p-4"><Mail size={21} className="text-peri" aria-hidden="true" /><span className="t-head flex-1">Gmail</span><ArrowUpRight size={17} aria-hidden="true" /></a>
          <a href={contactLinks.call} className="card pressable flex min-h-14 items-center gap-3 p-4"><Phone size={21} className="text-teal" aria-hidden="true" /><span className="flex-1"><span className="t-head block">Call now</span><span className="t-cap text-ink2">{clinicContact.phone}</span></span><ArrowUpRight size={17} aria-hidden="true" /></a>
        </div>
        <p className="t-cap mt-4 text-ink2">Prefer another email app? <a href={contactLinks.email} className="font-semibold text-peri underline underline-offset-4">Write an email</a></p>
        <p className="t-micro mt-5 border-t border-hairline pt-4 text-ink2">WhatsApp and Gmail open a draft; nothing is sent automatically. A call is confirmed after we agree a time. Please don’t include patient details.</p>
      </dialog>
    </>
  );
}
