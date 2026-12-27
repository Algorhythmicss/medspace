"use client";
import Link from "next/link";
import PatientTabs from "./PatientTabs";
import { useEffect, useRef, useState } from "react";
import { ArrowLeft, Check, ChevronDown, Plus, QrCode, X } from "lucide-react";
import { patientSignOut } from "@/app/actions";
import { ArtBand } from "@/components/Art";
import ContinueWithGoogle from "@/components/ContinueWithGoogle";
import {
  formatCode,
  parseInvite,
  type Connection,
  type PortalHome,
} from "@/lib/queue-model";
import { QueueCode, ScanCode } from "./QueueCode";
import MemberQueue from "./MemberQueue";

const key = "medspace:pending-invite:v1";
function Invite({
  view,
  home,
  initialCode,
  onJoined,
  cancel,
}: {
  view: string;
  home: PortalHome;
  initialCode: string;
  onJoined: (home: PortalHome, key: string) => void;
  cancel: () => void;
}) {
  const [raw, setRaw] = useState(initialCode),
    [clinic, setClinic] = useState<(Connection & { code: string }) | null>(
      null,
    );
  const [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  // A delayed scan or edit must never redirect a confirmed profile to a
  // different practice. Pin the exact code that produced the visible preview.
  const pending = useRef(false);
  async function submit(values: FormData, previewCode?: string) {
    const code = previewCode ?? clinic?.code ?? parseInvite(raw);
    if (busy || pending.current) return;
    if (!code) {
      setError(
        "Enter the full clinic invite code or paste the link from reception.",
      );
      return;
    }
    pending.current = true;
    setBusy(true);
    setError("");
    try {
      const res = await fetch("/api/live/portal", {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-Queue-View": view },
        body: JSON.stringify(
          clinic
            ? {
                kind: "join",
                code,
                name: values.get("name"),
                phone: values.get("phone"),
              }
            : { kind: "preview", code },
        ),
        signal: AbortSignal.timeout(15000),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.message);
        return;
      }
      if (clinic) onJoined(data, clinic.clinicKey);
      else if (home.clinics.some((c) => c.clinicKey === data.clinicKey))
        onJoined(home, data.clinicKey);
      else setClinic({ ...data, code });
    } catch {
      setError(
        "Couldn’t reach the clinic. Check your connection and try again.",
      );
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }
  // Scan, paste and the post-OAuth fragment all go straight to a verified
  // preview. Sharing contact details with a new clinic still requires consent.
  const entered = clinic ? "" : parseInvite(raw);
  const previewed = useRef("");
  useEffect(() => {
    if (!entered) {
      previewed.current = "";
      return;
    }
    if (previewed.current === entered || pending.current) return;
    previewed.current = entered;
    void submit(new FormData(), entered);
    // A rejected preview waits for explicit retry, never a render-driven loop.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [entered]);
  return (
    <section className="card p-5" aria-labelledby="invite-title">
      <header className="mb-3 flex items-center justify-between gap-2">
        <h2 className="t-head" id="invite-title">
          {clinic ? "Confirm your clinic" : "Join a clinic"}
        </h2>
        {home.clinics.length > 0 && (
          <button
            type="button"
            className="rounded-full bg-sunk p-2 text-ink2"
            disabled={busy}
            onClick={cancel}
            aria-label="Close invite"
          >
            <X size={19} />
          </button>
        )}
      </header>
      {!clinic && (
        <div className="mb-4">
          <ScanCode
            label="Scan clinic QR"
            disabled={busy}
            onRead={(value) => {
              const invite = parseInvite(value);
              if (pending.current) return;
              setRaw(formatCode(invite));
              setError(
                invite
                  ? ""
                  : "Scan a clinic invitation. A patient ID is for check-in.",
              );
            }}
          />
        </div>
      )}
      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          void submit(new FormData(e.currentTarget));
        }}
      >
        {clinic ? (
          <div className="space-y-3">
            <div className="rounded-2xl bg-perisoft p-4">
              <h3 className="t-head break-words text-[var(--peri-2)]">
                {clinic.clinicName}
              </h3>
              <p className="t-cap mt-1 break-words text-ink2">
                {clinic.doctorName}
              </p>
            </div>
            {home.name ? (
              <p className="t-body text-ink2">
                Joining as <strong>{home.name}</strong> · {home.phone}
              </p>
            ) : (
              <>
                <label className="t-cap block font-medium">
                  Your full name
                  <input
                    className="field mt-1 w-full"
                    name="name"
                    autoComplete="name"
                    required
                    maxLength={120}
                  />
                </label>
                <label className="t-cap block font-medium">
                  Mobile number
                  <input
                    className="field mt-1 w-full"
                    name="phone"
                    type="tel"
                    autoComplete="tel"
                    placeholder="10-digit Indian mobile"
                    required
                    maxLength={20}
                  />
                </label>
              </>
            )}
            <p className="t-cap text-ink2">
              The clinic will receive your name, mobile number and MedSpace ID
              for check-in. Your other clinics and records stay private.
            </p>
          </div>
        ) : (
          <>
            <p className="t-cap text-ink2">
              Scan the QR at reception or enter your code.
            </p>
            <label className="t-cap block font-medium">
              Clinic code or link
              <input
                className="field mt-1 w-full"
                required
                maxLength={512}
                value={raw}
                disabled={busy}
                autoCapitalize="characters"
                autoComplete="off"
                placeholder="XXXX-XXXX-XXXX-XXXX"
                onBlur={() => {
                  if (raw.trim() && !entered)
                    setError(
                      "Enter the full 16-character clinic code or link.",
                    );
                }}
                onChange={(e) => {
                  setRaw(e.target.value);
                  setError("");
                }}
              />
            </label>
          </>
        )}
        {error && (
          <p role="alert" className="t-cap text-coral">
            {error}
          </p>
        )}
        <button
          disabled={busy}
          hidden={!clinic && !error && !busy}
          className={
            !clinic && !error && !busy
              ? "hidden"
              : "btn btn-primary w-full disabled:opacity-50"
          }
        >
          {busy
            ? clinic
              ? "Joining…"
              : "Finding clinic…"
            : clinic
              ? "Join clinic"
              : error
                ? "Try again"
                : "Continue"}
        </button>
        {clinic && (
          <button
            type="button"
            disabled={busy}
            className="t-cap w-full py-2 text-peri"
            onClick={() => {
              setRaw("");
              setClinic(null);
              setError("");
            }}
          >
            Use another invite
          </button>
        )}
      </form>
    </section>
  );
}

export default function QueuePortal({
  initial,
  view,
  loginError,
}: {
  initial: PortalHome | null;
  view: string;
  loginError: boolean;
}) {
  const [home, setHome] = useState(initial),
    [selected, setSelected] = useState(initial?.clinics[0]?.clinicKey ?? "");
  const [showId, setShowId] = useState(false),
    [joining, setJoining] = useState(false),
    [code, setCode] = useState("");
  useEffect(() => {
    function receiveInvite() {
      const hash = location.hash.slice(1);
      let invite = parseInvite(hash);
      if (hash)
        history.replaceState(
          history.state,
          "",
          location.pathname + location.search,
        );
      try {
        const saved = sessionStorage.getItem(key);
        if (!invite && saved) {
          const { pending, until } = JSON.parse(saved);
          if (until > Date.now()) invite = parseInvite(pending);
        }
        if (initial) sessionStorage.removeItem(key);
        else if (invite)
          sessionStorage.setItem(
            key,
            JSON.stringify({ pending: invite, until: Date.now() + 600000 }),
          );
      } catch {
        /* If storage is blocked the code can still be typed after sign-in. */
      }
      if (invite) {
        // The invite travels in the fragment so it is never sent to HTTP logs or Google.
        setCode(formatCode(invite));
        setJoining(true);
        setShowId(false);
      }
    }
    function restore(event: PageTransitionEvent) {
      if (event.persisted) window.location.reload();
    }
    window.addEventListener("pageshow", restore);
    window.addEventListener("hashchange", receiveInvite);
    receiveInvite();
    return () => {
      window.removeEventListener("pageshow", restore);
      window.removeEventListener("hashchange", receiveInvite);
    };
  }, [initial]);
  if (!home)
    return (
      <div className="queue-surface py-6">
        <Link
          href="/welcome/patient"
          className="t-cap mb-4 inline-flex min-h-11 items-center gap-2 text-ink2"
        >
          <ArrowLeft size={18} /> Patient home
        </Link>
        <div className="card overflow-hidden">
          <ArtBand name="reception" height="h-[185px]" priority />
          <div className="space-y-4 p-5">
            <h1 className="t-title">
              {code ? "Your clinic invite" : "My clinics"}
            </h1>
            <p className="t-body text-ink2">
              {code
                ? "Sign in to confirm the clinic and join its queue."
                : "Sign in to return to your clinics or enter an invite from reception."}
            </p>
            {code && (
              <p className="t-cap rounded-xl bg-perisoft px-3 py-2 font-mono text-[var(--peri-2)]">
                {code}
              </p>
            )}
            {loginError && (
              <p role="alert" className="t-cap text-coral">
                Sign-in didn’t finish. Please try again.
              </p>
            )}
            <ContinueWithGoogle queueLogin />
          </div>
        </div>
        <p className="t-cap mt-5 px-2 text-center text-ink3">
          No phone or Google account? Reception can check you in by name.
        </p>
      </div>
    );
  const current = home.clinics.find((c) => c.clinicKey === selected);
  return (
    <div className="queue-surface space-y-3 py-4">
      <PatientTabs />
      <header className="flex items-center justify-between gap-3">
        <div className="min-w-0">
          <h1 className="t-title break-words">{home.name || "My clinics"}</h1>
        </div>
        {home.name && (
          <button
            type="button"
            onClick={() => setShowId(!showId)}
            aria-expanded={showId}
            className="btn btn-primary inline-flex items-center gap-2"
          >
            <QrCode size={19} />
            {showId ? "Hide ID" : "My ID"}
          </button>
        )}
      </header>
      {showId && home.name && (
        <section className="card space-y-2 p-5 text-center">
          <p className="label">Show at reception</p>
          <h2 className="t-head break-words">{home.name}</h2>
          <QueueCode value={home.publicId} label="My MedSpace patient QR" />
          <p className="break-words font-mono text-[18px] font-bold tracking-tight text-[var(--peri-2)]">
            {formatCode(home.publicId)}
          </p>
          <p className="t-cap text-ink3">
            One ID for every clinic you join. Keep it private.
          </p>
        </section>
      )}
      {home.clinics.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-2">
          {home.clinics.length > 1 ? (
            <label className="relative flex min-w-0 flex-1 items-center">
              <select
                aria-label="Choose a clinic"
                className="field w-full appearance-none truncate pr-9"
                value={selected}
                onChange={(e) => {
                  setSelected(e.target.value);
                  setJoining(false);
                  setShowId(false);
                }}
              >
                {home.clinics.map((c) => (
                  <option value={c.clinicKey} key={c.clinicKey}>
                    {c.clinicName}
                  </option>
                ))}
              </select>
              <ChevronDown
                aria-hidden
                size={17}
                className="pointer-events-none absolute right-3 text-ink3"
              />
            </label>
          ) : (
            <span className="label">Your clinic</span>
          )}
          <button
            className="t-cap inline-flex min-h-11 items-center gap-1 font-semibold text-peri"
            onClick={() => {
              setJoining(true);
              setCode("");
              setShowId(false);
            }}
          >
            <Plus size={17} />
            Add clinic
          </button>
        </div>
      )}
      {(joining || !current) && (
        <Invite
          key={code}
          view={view}
          initialCode={code}
          home={home}
          cancel={() => setJoining(false)}
          onJoined={(next, key) => {
            setHome(next);
            setSelected(key);
            setJoining(false);
            setCode("");
            setShowId(false);
          }}
        />
      )}
      {current && !joining && (
        <MemberQueue
          key={current.clinicKey}
          connection={current}
          view={view}
          multiple={home.clinics.length > 1}
          showId={() => {
            setShowId(true);
            window.scrollTo({ top: 0, behavior: "smooth" });
          }}
        />
      )}
      <footer className="flex items-center justify-between gap-3 border-t border-hairline py-3 text-ink3">
        <p className="t-micro inline-flex items-center gap-1.5">
          <Check size={15} /> Only clinics you join appear here.
        </p>
        <form action={patientSignOut}>
          <button className="t-cap min-h-11 whitespace-nowrap font-semibold">
            Sign out
          </button>
        </form>
      </footer>
    </div>
  );
}
