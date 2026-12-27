"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { ChevronRight, Keyboard } from "lucide-react";
import { formatCode, parseInvite } from "@/lib/queue-model";
import { ScanCode } from "./QueueCode";

// The code stays in the fragment until it is safely stashed for the sign-in
// redirect. Never navigate to the origin supplied by an image.
export default function GuestInvite() {
  const router = useRouter();
  const [error, setError] = useState(false);
  const [opening, setOpening] = useState(false);
  function open(value: string) {
    const code = parseInvite(value);
    if (!code) {
      setError(true);
      return;
    }
    setOpening(true);
    router.push("/welcome/queue#" + formatCode(code));
  }
  return (
    <section className="queue-surface card mt-4 space-y-3 p-4">
      <h2 className="t-head">Join a clinic</h2>
      {opening ? (
        <p role="status" className="t-cap text-peri">
          Opening invitation…
        </p>
      ) : (
        <>
          <ScanCode label="Scan clinic QR" onRead={open} />
          <details>
            <summary className="t-cap flex min-h-11 cursor-pointer list-none items-center gap-2 font-semibold text-peri">
              <Keyboard aria-hidden size={18} />
              Enter code or link
              <ChevronRight aria-hidden size={16} />
            </summary>
            <form
              className="space-y-2"
              onSubmit={(e) => {
                e.preventDefault();
                open(String(new FormData(e.currentTarget).get("code") ?? ""));
              }}
            >
              <input
                className="field w-full"
                name="code"
                autoCapitalize="characters"
                aria-label="Clinic code or link"
                placeholder="XXXX-XXXX-XXXX-XXXX"
                autoComplete="off"
                maxLength={512}
                required
                onChange={() => setError(false)}
              />
              <button className="btn btn-primary w-full">Continue</button>
            </form>
          </details>
        </>
      )}
      {error && (
        <p className="t-cap text-coral" role="alert">
          Use the clinic’s QR, link or 16-character invite code.
        </p>
      )}
    </section>
  );
}
