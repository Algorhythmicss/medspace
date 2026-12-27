import {
  BadgeCheck,
  BellRing,
  CirclePause,
  Clock3,
  CloudOff,
  QrCode,
  Stethoscope,
  UserRound,
  UsersRound,
} from "lucide-react";

export function QueueLoading({ compact = false }: { compact?: boolean }) {
  return (
    <div className="queue-placeholder" role="status" aria-busy="true">
      <div className="flex items-center gap-2 font-semibold text-peri">
        <span className="queue-spinner" aria-hidden /> Loading queue…
      </div>
      {!compact && (
        <div aria-hidden className="mt-4 grid grid-cols-2 gap-3">
          <div className="skeleton h-16 rounded-2xl" />
          <div className="skeleton h-16 rounded-2xl" />
        </div>
      )}
      <div aria-hidden className="mt-4 flex items-center gap-3">
        <div className="skeleton h-12 w-12 rounded-2xl" />
        <div className="flex-1">
          <div className="skeleton h-4 w-2/3 rounded-md" />
          <div className="skeleton mt-2 h-3 w-1/2 rounded-md" />
        </div>
      </div>
      <div aria-hidden className="skeleton mt-4 h-2 rounded-full" />
    </div>
  );
}

// The moving light signals live updates. Only a new server position changes
// the gap to the doctor. No countdown, invented visit length or finish time.
export function WaitCard({
  number,
  status,
  label,
  estimate,
  ahead,
  position,
  stale,
  paused,
  held,
  future = false,
  showId,
}: {
  number: number | null;
  status: string;
  label: string;
  estimate: string;
  ahead: number | null;
  position: number | null;
  stale: boolean;
  paused: boolean;
  held: boolean;
  future?: boolean;
  showId?: () => void;
}) {
  const called = status === "called",
    serving = status === "in_consultation";
  const waiting = status === "waiting";
  const stopped = stale || paused || held;
  const moving = waiting && !stopped && !future && ahead !== null;
  const Icon = stale
    ? CloudOff
    : called
      ? BellRing
      : serving
        ? Stethoscope
        : stopped
          ? CirclePause
          : future
            ? Clock3
            : BadgeCheck;
  const tone = stale
    ? "offline"
    : held || paused
      ? "pause"
      : future
        ? "future"
        : "live";
  const header = stale
    ? "Last saved ticket"
    : paused && waiting && !held
      ? "Queue paused"
      : label;
  return (
    <section className="wait-card" data-tone={tone} aria-label="Your ticket">
      <div role="status" aria-atomic="true">
        <div className="flex items-center gap-2 font-semibold">
          <Icon size={19} aria-hidden />
          <span>{header}</span>
        </div>
        <div className="mt-4 flex items-center justify-between gap-3">
          <div className="min-w-0">
            {waiting && !held && !paused ? (
              <>
                <span className="t-cap block">
                  {future ? "Estimated turn" : "Estimated wait"}
                </span>
                <strong className="wait-time">
                  {stale ? "Updating…" : estimate}
                </strong>
              </>
            ) : (
              <strong className="t-lead">
                {stale
                  ? "Updating…"
                  : held
                    ? "See reception"
                    : called
                      ? "Go in now"
                      : serving
                        ? "In consultation"
                        : "Your place is saved"}
              </strong>
            )}
          </div>
          <div className="wait-token">
            <span className="t-micro block">Your number</span>
            <b>#{number ?? "—"}</b>
          </div>
        </div>
      </div>
      {moving && (
        <div className="turn-track" aria-hidden>
          <span className="turn-path">
            <i style={{ width: `${Math.max(8, 100 / (1 + ahead! * 0.65))}%` }}>
              <span>
                <UserRound size={16} />
              </span>
            </i>
          </span>
          <Stethoscope size={21} />
        </div>
      )}
      {waiting && !stopped && position !== null && (
        <div className="t-cap mt-3 flex flex-wrap items-center justify-between gap-2 font-semibold">
          <span className="inline-flex items-center gap-1.5">
            <UsersRound aria-hidden size={17} />
            {ahead} ahead
          </span>
          <span>Position {position}</span>
        </div>
      )}
      {showId && !held && waiting && (
        <button
          className="btn mt-4 inline-flex w-full items-center justify-center gap-2 bg-white text-ink"
          onClick={showId}
        >
          <QrCode size={19} aria-hidden />
          Show ID
        </button>
      )}
    </section>
  );
}
