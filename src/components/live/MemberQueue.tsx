"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  CheckCircle2,
  Clock3,
  MapPin,
  Phone,
  QrCode,
  RefreshCw,
} from "lucide-react";
import {
  boardVersion,
  calendarDate,
  timeText,
  type Connection,
  type MemberBoard,
  type MemberDay,
} from "@/lib/queue-model";
import { etaLabel } from "@/lib/live-clinic";
import { telLink } from "@/lib/phone";
import { QueueDays } from "./QueueDays";

type Booking = {
  kind: "book" | "cancel";
  commandId: string;
  dayKey: string;
  clinicKey: string;
  number?: number;
  revision?: number;
};
function useMemberBoard(view: string, key: string) {
  const current = useRef<MemberBoard | null>(null);
  const [board, setBoard] = useState<MemberBoard | null>(null);
  const [stale, setStale] = useState(false),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  const [pending, setPending] = useState<Booking | null>(null);
  const [isExpired, setExpired] = useState(false);
  const expired = useRef(false),
    locked = useRef(false);
  const accept = useCallback(
    (next: MemberBoard) => {
      const prev = current.current;
      if (
        expired.current ||
        next.clinic.clinicKey !== key ||
        (prev &&
          (next.revision < prev.revision ||
            (next.revision === prev.revision &&
              next.serverTime < prev.serverTime)))
      )
        return;
      current.current = next;
      setBoard(next);
      setStale(false);
    },
    [key],
  );
  const refresh = useCallback(
    async (signal?: AbortSignal) => {
      if (expired.current) return;
      const prev = current.current;
      const query = new URLSearchParams({ clinic: key });
      if (prev)
        query.set(
          "version",
          boardVersion(prev.revision, new Date(prev.serverTime)),
        );
      try {
        const response = await fetch("/api/live/portal?" + query.toString(), {
          cache: "no-store",
          headers: { "X-Queue-View": view },
          signal: signal
            ? AbortSignal.any([signal, AbortSignal.timeout(9000)])
            : AbortSignal.timeout(9000),
        });
        if (signal?.aborted) return;
        if (response.status === 401 || response.status === 404) {
          expired.current = true;
          setExpired(true);
          if (response.status === 401)
            window.location.replace("/welcome/queue");
          setBoard(null);
          setPending(null);
          setError("Sign in again or ask reception for a fresh invite.");
          return;
        }
        if (!response.ok) throw Error();
        if (response.status === 204) {
          setStale(false);
          return true;
        }
        const data = await response.json();
        if (!signal?.aborted) accept(data);
        return true;
      } catch {
        if (!signal?.aborted) setStale(true);
        return false;
      }
    },
    [key, view, accept],
  );
  useEffect(() => {
    const controller = new AbortController();
    let failures = 0,
      fetching = false,
      timer: ReturnType<typeof setTimeout> | undefined;
    async function poll() {
      clearTimeout(timer);
      if (
        fetching ||
        controller.signal.aborted ||
        document.hidden ||
        expired.current
      )
        return;
      fetching = true;
      const ok = await refresh(controller.signal);
      fetching = false;
      if (controller.signal.aborted) return;
      failures = ok ? 0 : failures + 1;
      timer = setTimeout(
        poll,
        Math.min(30000, 6000 * 2 ** Math.min(3, failures)),
      );
    }
    function offline() {
      setStale(true);
    }
    window.addEventListener("offline", offline);
    window.addEventListener("online", poll);
    document.addEventListener("visibilitychange", poll);
    window.addEventListener("focus", poll);
    void poll();
    return () => {
      controller.abort();
      clearTimeout(timer);
      window.removeEventListener("offline", offline);
      window.removeEventListener("online", poll);
      document.removeEventListener("visibilitychange", poll);
      window.removeEventListener("focus", poll);
    };
  }, [refresh]);
  async function send(command: Booking) {
    if (locked.current || expired.current) return;
    locked.current = true;
    setBusy(true);
    setError("");
    setPending(command);
    try {
      const response = await fetch("/api/live/portal", {
        method: "POST",
        body: JSON.stringify(command),
        headers: { "Content-Type": "application/json", "X-Queue-View": view },
        signal: AbortSignal.timeout(15000),
      });
      const result = await response.json();
      if (!response.ok) {
        if (response.status >= 500) throw Error();
        setPending(null);
        setError(result.message);
        await refresh();
        return;
      }
      accept(result);
      setPending(null);
    } catch {
      setStale(true);
      setError(
        "We couldn’t confirm that update. Retry to check the same request.",
      );
    } finally {
      locked.current = false;
      setBusy(false);
    }
  }
  return {
    board,
    error,
    busy,
    pending,
    stale,
    refresh,
    send,
    expired: isExpired,
  };
}

function waitText(day: MemberDay, stale: boolean) {
  const own = day.mine;
  if (!own) return "";
  if (stale) return "Updating…";
  if (own.held) return "On hold";
  if (day.state === "paused") return "Queue paused";
  if (day.state === "closed" && !own.arrived) return "Check with reception";
  if (own.expectedMinute !== null)
    return "Around " + timeText(own.expectedMinute);
  if (own.estimateMinutes === 0)
    return own.arrived ? "First in line" : "Check in now";
  return etaLabel(own.estimateMinutes);
}
function Ticket({
  day,
  stale,
  showId,
}: {
  day: MemberDay;
  stale: boolean;
  showId: () => void;
}) {
  const mine = day.mine!;
  const message =
    mine.status === "called"
      ? "The doctor has called you"
      : mine.status === "in_consultation"
        ? "You’re with the doctor"
        : mine.held
          ? "Your place is on hold"
          : mine.arrived
            ? "Checked in"
            : "Booked · check in on arrival";
  return (
    <section className="hero p-5" aria-label="Your ticket">
      <div className="relative">
        <p
          role="status"
          className="flex items-center gap-2 text-sm font-medium text-white"
        >
          <CheckCircle2 aria-hidden size={17} />
          {stale ? "Last saved ticket" : message}
        </p>
        <div className="mt-4 flex flex-wrap items-end justify-between gap-3">
          <div>
            <p className="t-cap">Your number</p>
            <p className="text-5xl font-semibold tracking-tight text-white tabular-nums">
              #{mine.number}
            </p>
          </div>
          {mine.status === "waiting" && (
            <div className="pb-1 text-right">
              <p className="t-cap">
                {mine.expectedMinute !== null
                  ? "Estimated turn"
                  : "Estimated wait"}
              </p>
              <strong
                className="mt-1 block text-[19px] text-white"
                aria-live="polite"
              >
                {waitText(day, stale)}
              </strong>
              {mine.ahead !== null && (
                <p className="t-cap mt-0.5">{mine.ahead} ahead</p>
              )}
            </div>
          )}
        </div>
        {mine.status === "waiting" && (
          <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-white/20 pt-3">
            <p className="t-cap min-w-36 flex-1">
              {mine.held
                ? "Check with reception to rejoin the line."
                : mine.arrived
                  ? "Stay nearby. Your wait updates as the queue moves."
                  : "Show your ID at reception to confirm you’re here."}
            </p>
            {!mine.arrived && (
              <button
                className="inline-flex min-h-11 items-center gap-1.5 rounded-full bg-white px-4 text-sm font-semibold text-[var(--peri-2)]"
                onClick={showId}
              >
                <QrCode size={17} /> Show ID
              </button>
            )}
          </div>
        )}
      </div>
    </section>
  );
}
function Line({ day, today }: { day: MemberDay; today: boolean }) {
  return (
    <div className="card p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="t-head">{today ? "Live queue" : "Booking order"}</h3>
        {today && (
          <p className="t-cap font-semibold text-jade">
            {day.serving !== null
              ? (day.called ? "Called · #" : "With doctor · #") + day.serving
              : day.arrived + " here"}
          </p>
        )}
      </div>
      {day.numbers.length > 0 ? (
        <>
          <ol
            className="mt-3 flex max-h-44 flex-wrap gap-2 overflow-y-auto"
            aria-label="Queue order"
          >
            {day.numbers.map((e) => {
              const mine = day.mine?.number === e.number;
              return (
                <li
                  key={e.number}
                  aria-label={`Number ${e.number}, ${e.state}${mine ? ", you" : ""}`}
                  className={`rounded-xl px-3 py-2 text-sm font-semibold tabular-nums ${mine ? "bg-peri text-white" : e.state === "here" ? "bg-jadesoft text-jade" : e.state === "held" ? "bg-buttersoft text-butter" : "bg-sunk text-ink2"}`}
                >
                  {e.number}
                  {mine ? " · You" : ""}
                  {e.state === "held" ? " · Hold" : ""}
                </li>
              );
            })}
          </ol>
          <p className="t-micro mt-3 text-ink3">
            {today
              ? `${day.arrived} checked in · ${day.waiting - day.arrived} expected${day.held ? " · " + day.held + " on hold" : ""}`
              : "Order can change at reception."}
          </p>
        </>
      ) : (
        <p className="t-cap mt-2 text-ink3">
          {today ? "No one waiting right now." : "No one booked yet."}
        </p>
      )}
    </div>
  );
}

export default function MemberQueue({
  view,
  connection,
  showId,
}: {
  view: string;
  connection: Connection;
  showId: () => void;
}) {
  const live = useMemberBoard(view, connection.clinicKey);
  const [selected, setSelected] = useState("");
  const { board, stale, busy, pending } = live;
  const index = board?.days[1].dayKey === selected ? 1 : 0;
  const day = board?.days[index],
    mine = day?.mine;
  const clinic = board?.clinic ?? connection;
  const phone = telLink(board?.clinic.phone);
  const today = index === 0;
  const active =
    mine && ["waiting", "called", "in_consultation"].includes(mine.status);
  const canBook =
    (!mine || mine.status === "cancelled") &&
    (day?.state === "open" || day?.state === "later");
  function submit(kind: Booking["kind"]) {
    if (!day || pending || busy || stale) return;
    if (
      kind === "cancel" &&
      !confirm(
        `Cancel #${mine?.number} on ${calendarDate(day.dayKey)}? You will lose this place.`,
      )
    )
      return;
    void live.send({
      kind,
      dayKey: day.dayKey,
      clinicKey: connection.clinicKey,
      commandId: crypto.randomUUID(),
      ...(kind === "cancel"
        ? { number: mine?.number, revision: mine?.revision }
        : {}),
    });
  }
  return (
    <section className="space-y-3" aria-label="Clinic queue">
      <header className="flex items-start justify-between gap-3">
        <div className="min-w-0 break-words">
          <h2 className="text-xl font-semibold tracking-tight">
            {clinic.clinicName}
          </h2>
          <p className="t-cap mt-1 text-ink2">{clinic.doctorName}</p>
        </div>
        {phone && (
          <a
            href={phone}
            aria-label="Call clinic"
            className="rounded-full bg-jadesoft p-3 text-jade"
          >
            <Phone size={17} />
          </a>
        )}
      </header>
      {board && (
        <QueueDays
          days={board.days}
          index={index}
          choose={(i) => setSelected(board.days[i].dayKey)}
        />
      )}
      {stale && (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-1 rounded-2xl bg-buttersoft p-3"
        >
          <p className="t-cap font-medium text-ink2">
            Updates paused · showing last saved state
          </p>
          <button
            type="button"
            className="t-cap inline-flex items-center gap-1 py-2 font-semibold text-peri"
            onClick={() => void live.refresh()}
          >
            <RefreshCw size={15} /> Refresh
          </button>
        </div>
      )}
      {live.error && (
        <div role="alert" className="card p-4">
          <p className="t-cap text-coral">{live.error}</p>
          {pending && (
            <button
              className="btn btn-primary mt-3"
              disabled={busy}
              onClick={() => void live.send(pending)}
            >
              Retry request
            </button>
          )}
          {live.expired && (
            <a className="t-cap mt-2 block text-peri" href="/welcome/queue">
              Return to My clinics
            </a>
          )}
        </div>
      )}
      {!day && !stale && !live.error && (
        <p className="t-cap py-3 text-ink3" role="status">
          Checking the queue…
        </p>
      )}
      {day && (
        <>
          <div className="t-cap flex flex-wrap items-center justify-between gap-1 text-ink2">
            <span className="inline-flex items-center gap-1.5">
              <Clock3 size={15} />
              {timeText(day.openMinute)} – {timeText(day.closeMinute)} IST
            </span>
            {!stale && (
              <span className="t-micro inline-flex items-center gap-1.5 text-jade">
                <span className="h-1.5 w-1.5 rounded-full bg-jade" />
                Auto-updating
              </span>
            )}
          </div>
          {active && <Ticket day={day} stale={stale} showId={showId} />}
          {mine?.status === "completed" && (
            <p className="card p-4 text-jade">
              Visit complete · #{mine.number}
            </p>
          )}
          {mine?.status === "cancelled" && (
            <p className="t-cap px-1 text-ink2">
              Booking #{mine.number} was cancelled.
            </p>
          )}
          <Line day={day} today={today} />
          {canBook ? (
            <button
              disabled={busy || stale || !!pending}
              className="btn btn-primary min-h-12 w-full disabled:opacity-50"
              onClick={() => submit("book")}
            >
              {busy
                ? "Confirming…"
                : today
                  ? "Book for today"
                  : "Book for tomorrow"}
            </button>
          ) : (
            !active &&
            mine?.status !== "completed" && (
              <p className="t-cap rounded-2xl bg-sunk p-4 text-center text-ink2">
                {day.state === "full"
                  ? "No places left. Check another day."
                  : day.state === "paused"
                    ? "The clinic has paused the queue."
                    : day.state === "desk"
                      ? "Please book at reception."
                      : "Online booking is closed for this day."}
              </p>
            )
          )}
          {mine?.canCancel && (
            <button
              onClick={() => submit("cancel")}
              disabled={busy || stale || !!pending}
              className="t-cap min-h-11 w-full font-medium text-ink2 disabled:opacity-50"
            >
              Cancel booking
            </button>
          )}
          {board?.clinic.address && (
            <p className="t-cap flex items-start gap-1.5 break-words px-1 text-ink3">
              <MapPin size={16} className="shrink-0" />
              {board.clinic.address}
            </p>
          )}
        </>
      )}
    </section>
  );
}
