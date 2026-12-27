"use client";
import Link from "next/link";
import {
  ArrowDownUp,
  Check,
  CheckCircle2,
  Clock3,
  Pause,
  UserRoundPlus,
  Search,
  PhoneCall,
  Stethoscope,
  BookOpen,
} from "lucide-react";
import { QueueLoading } from "./WaitCard";
import { useRouter } from "next/navigation";
import {
  ChangeOrder,
  ClinicInvite,
  OpeningHours,
  ScanPatient,
} from "./QueueDeskTools";
import { QueueDays } from "./QueueDays";
import { normaliseIndianMobile } from "@/lib/phone";
import { etaLabel, patientQueue } from "@/lib/live-clinic";
import { useEffect, useState } from "react";
import { searchPatientsForQueue } from "@/app/actions";
import { useClinicState } from "./useClinicState";
import QueueVitals from "@/components/QueueVitals";
import QueueTicket from "./QueueTicket";
import { useCareRefresh } from "./useCareRefresh";
import type { QueueItem } from "@/lib/live-clinic";

type Match = Awaited<ReturnType<typeof searchPatientsForQueue>>[number];
function CheckIn({
  disabled,
  submit,
  scan,
  reservations,
}: {
  disabled: boolean;
  scan: boolean;
  reservations: QueueItem[];
  submit: ReturnType<typeof useClinicState>["mutate"];
}) {
  const [mode, setMode] = useState<"search" | "new">("search"),
    [query, setQuery] = useState(""),
    [mobile, setMobile] = useState(""),
    [searching, setSearching] = useState(false),
    [matches, setMatches] = useState<Match[]>([]),
    [message, setMessage] = useState("");
  useEffect(() => {
    let cancelled = false;
    if (!query.trim()) return;
    const timer = setTimeout(() => {
      searchPatientsForQueue(query)
        .then((value) => {
          if (!cancelled) {
            setMatches(value);
            setSearching(false);
          }
        })
        .catch(() => {
          if (!cancelled) {
            setSearching(false);
            setMessage("Could not search. Check the connection and try again.");
          }
        });
    }, 200);
    return () => {
      clearTimeout(timer);
      cancelled = true;
    };
  }, [query]);
  const search = mode === "search" ? query.trim() : mobile;
  const similar = reservations.filter(
    (e) =>
      search.length >= 3 &&
      (e.contact === normaliseIndianMobile(search) ||
        (mode === "search" &&
          e.name.toLowerCase().includes(search.toLowerCase()))),
  );
  const possible = similar.length ? (
    <div className="my-3 rounded-2xl bg-sunk p-3">
      <p className="label mb-2 text-ink2">
        Online bookings · confirm the person first
      </p>
      {similar.map((entry) => (
        <div key={entry.id} className="space-y-2 border-t border-hairline py-2">
          <p className="t-cap break-words font-semibold">
            #{entry.number} · {entry.name} · {entry.contact}
          </p>
          <ScanPatient entryId={entry.id} disabled={disabled} mutate={submit} />
        </div>
      ))}
    </div>
  ) : null;
  async function add(patient: Match) {
    const samePhone = reservations.find((e) => e.contact === patient.phone);
    if (
      samePhone &&
      !confirm(
        `This number has a booking for ${samePhone.name} (#${samePhone.number}). Choose Cancel to verify that booking first. Continue only for a separately verified file.`,
      )
    )
      return;
    const value = await submit("check_in", {
      patientId: patient.id,
      confirmDifferentPerson: Boolean(samePhone),
    });
    if (value) {
      setSearching(false);
      setQuery("");
      setMatches([]);
      setMessage(`Checked in · #${value.number}`);
    }
  }
  return (
    <div className="card p-4">
      {scan && (
        <div className="mb-3 border-b border-hairline pb-4">
          <ScanPatient disabled={disabled} mutate={submit} />
        </div>
      )}
      <div className="mb-3 flex gap-2">
        <button
          type="button"
          className="chip inline-flex items-center gap-2"
          data-on={mode === "search"}
          onClick={() => setMode("search")}
        >
          <Search size={16} aria-hidden /> Find patient
        </button>
        <button
          type="button"
          className="chip inline-flex items-center gap-2"
          data-on={mode === "new"}
          onClick={() => setMode("new")}
        >
          <UserRoundPlus size={16} aria-hidden /> New patient
        </button>
      </div>
      {mode === "search" ? (
        <div>
          <label className="t-cap block">
            Find by name, phone or file number
            <input
              className="field mt-1 w-full"
              value={query}
              disabled={disabled}
              onChange={(event) => {
                setSearching(!!event.target.value.trim());
                setQuery(event.target.value);
                setMatches([]);
                setMessage("");
              }}
            />
          </label>
          {searching ? (
            <span
              role="status"
              className="t-cap mt-2 flex items-center gap-2 text-peri"
            >
              <span className="queue-spinner" />
              Finding patients…
            </span>
          ) : (
            !message &&
            query.trim() &&
            !matches.length &&
            !similar.length && (
              <p className="t-cap mt-2 text-ink2">No matching patients.</p>
            )
          )}
          {possible}
          <ul className="mt-2 divide-y divide-hairline">
            {matches.map((patient) => (
              <li key={patient.id}>
                <button
                  type="button"
                  disabled={disabled}
                  className="flex min-h-12 w-full items-center justify-between gap-3 text-left disabled:opacity-50"
                  onClick={() => void add(patient)}
                >
                  <span>
                    {patient.name}
                    <span className="t-micro block text-ink3">
                      File {patient.fileNumber}
                      {patient.phone ? ` · ${patient.phone}` : ""}
                    </span>
                  </span>
                  <span className="t-cap font-semibold text-peri">
                    Check in
                  </span>
                </button>
              </li>
            ))}
          </ul>
          {query.trim() && !matches.length && !similar.length ? (
            <p className="t-micro mt-2 text-ink3">
              No match yet. You can register a new patient.
            </p>
          ) : null}
        </div>
      ) : (
        <form
          onSubmit={async (event) => {
            event.preventDefault();
            const form = event.currentTarget,
              values = new FormData(form);
            const result = await submit("register", {
              name: String(values.get("name") || ""),
              phone: String(values.get("phone") || ""),
              ageYears: String(values.get("ageYears") || ""),
              sex: String(values.get("sex") || ""),
              confirmDifferentPerson:
                values.get("confirmDifferentPerson") === "on",
            });
            if (result) {
              form.reset();
              setMobile("");
              setMode("search");
              setMessage(`Registered and checked in · #${result.number}`);
            }
          }}
        >
          <fieldset
            disabled={disabled}
            className="space-y-2 disabled:opacity-50"
          >
            <label className="t-cap block">
              Patient name
              <input
                name="name"
                required
                maxLength={120}
                className="field mt-1 w-full"
              />
            </label>
            <label className="t-cap block">
              Phone (optional)
              <input
                name="phone"
                value={mobile}
                onChange={(e) => setMobile(e.target.value)}
                maxLength={40}
                inputMode="tel"
                className="field mt-1 w-full"
              />
            </label>
            <div className="grid grid-cols-2 gap-2">
              <label className="t-cap">
                Age (optional)
                <input
                  name="ageYears"
                  type="number"
                  min={0}
                  max={130}
                  className="field mt-1 w-full"
                />
              </label>
              <label className="t-cap">
                Sex (optional)
                <select name="sex" className="field mt-1 w-full">
                  <option value="">Not recorded</option>
                  <option value="F">Female</option>
                  <option value="M">Male</option>
                  <option value="O">Other</option>
                </select>
              </label>
            </div>
            <button className="btn btn-primary w-full">
              Register & check in
            </button>
          </fieldset>
          {possible}
          <label className="t-micro mt-3 flex items-start gap-2 text-ink3">
            <input
              type="checkbox"
              name="confirmDifferentPerson"
              disabled={disabled}
            />
            <span>
              If this phone is already on file, I checked that this is a
              different person sharing it.
            </span>
          </label>
        </form>
      )}
      {message ? (
        <p role="status" className="t-cap mt-3 text-jade">
          {message}
        </p>
      ) : null}
    </div>
  );
}
function AverageForm({
  average,
  disabled,
  save,
}: {
  average: number | null;
  disabled: boolean;
  save: (value: number) => void;
}) {
  const [value, setValue] = useState(average?.toString() ?? "");
  return (
    <details className="mt-3 border-t border-hairline pt-3">
      <summary className="t-cap cursor-pointer font-semibold text-ink2">
        Queue settings
        {average ? ` · ${average} min average` : " · set consultation time"}
      </summary>
      <form
        className="mt-3 flex flex-wrap items-end gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          save(Number(value));
        }}
      >
        <label className="t-cap flex-1">
          Average consultation time (minutes)
          <input
            type="number"
            required
            min={1}
            max={240}
            value={value}
            onChange={(event) => setValue(event.target.value)}
            className="field mt-1 w-full"
            disabled={disabled}
          />
        </label>
        <button className="btn btn-secondary" disabled={disabled}>
          Save average
        </button>
        <p className="t-micro w-full text-ink3">
          Patient estimates include a buffer. They can change when a
          consultation runs longer.
        </p>
      </form>
    </details>
  );
}
export default function LiveQueue({ role }: { role: "doctor" | "staff" }) {
  const live = useClinicState(role);
  const router = useRouter();
  const [selected, setSelected] = useState("");
  const [ordering, setOrdering] = useState(false);
  const [editing, setEditing] = useState("");
  const today = !live.data?.days || selected !== live.data.days[1].dayKey;
  const entries = live.data?.entries ?? [],
    active = entries.find((entry) => entry.status !== "waiting"),
    waiting = (today ? entries : (live.data?.tomorrow ?? [])).filter(
      (entry) => entry.status === "waiting",
    );
  const total = waiting.filter((e) => !e.heldAt).length;
  const disabled = live.stale || live.busy || Boolean(live.pending);
  useCareRefresh(
    role === "doctor" && live.data
      ? entries.map((entry) => `${entry.id}:${entry.status}`).join("|")
      : undefined,
  );
  async function action(kind: string, entry: QueueItem) {
    await live.mutate(kind, { entryId: entry.id, revision: entry.revision });
  }
  async function openFile(entry: QueueItem) {
    if (!entry.patientId || !entry.arrivedAt || entry.heldAt) return;
    const switching = active && active.id !== entry.id;
    if (
      switching &&
      !confirm(
        `End the timed queue visit for ${active.name} and open ${entry.name}? This will not save a prescription. Finish any clinical draft first.`,
      )
    )
      return;
    const result = await live.mutate(switching ? "switch" : "start", {
      entryId: entry.id,
      revision: entry.revision,
      ...(switching
        ? { activeId: active.id, activeRevision: active.revision }
        : {}),
    });
    if (result) router.push("/patients/" + entry.patientId + "/visit/new");
  }
  if (!live.data && !live.error)
    return (
      <section aria-label="Live queue">
        <QueueLoading />
      </section>
    );
  return (
    <section
      aria-labelledby="live-queue-heading"
      className="queue-surface space-y-4"
    >
      <div className="card p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 id="live-queue-heading" className="t-head">
              Live queue
            </h2>
            <p className="t-micro mt-1 text-ink3" role="status">
              {live.stale
                ? "Updates paused — last saved state"
                : live.data
                  ? `${total} ${today ? "waiting" : "booked"} · updates every few seconds`
                  : "Queue unavailable"}
            </p>
          </div>
          {role === "doctor" && live.data ? (
            <button
              className="btn btn-secondary"
              disabled={disabled}
              onClick={() =>
                void live.mutate("settings", {
                  paused: !live.data!.settings.paused,
                })
              }
            >
              {live.data.settings.paused ? "Resume queue" : "Pause queue"}
            </button>
          ) : null}
        </div>
        {live.data?.days && (
          <div className="mt-3">
            <QueueDays
              days={live.data.days}
              index={today ? 0 : 1}
              choose={(i) => {
                setEditing("");
                setOrdering(false);
                setSelected(live.data!.days![i].dayKey);
              }}
            />
          </div>
        )}
        {live.data?.settings.paused ? (
          <p className="t-cap mt-3 rounded-xl bg-buttersoft p-3 text-butter">
            Queue paused. Patients keep their places. Wait estimates are hidden.
          </p>
        ) : null}
        {role === "doctor" && live.data ? (
          <AverageForm
            key={live.data.settings.averageMinutes ?? "unset"}
            average={live.data.settings.averageMinutes}
            disabled={disabled}
            save={(averageMinutes) =>
              void live.mutate("settings", { averageMinutes })
            }
          />
        ) : null}
        {role === "doctor" && live.data?.hours && (
          <OpeningHours
            data={live.data}
            disabled={disabled}
            mutate={live.mutate}
          />
        )}
        {live.data?.days && (
          <ClinicInvite
            data={live.data}
            disabled={disabled}
            mutate={live.mutate}
          />
        )}
        {live.error && !live.data && (
          <button
            className="queue-action mt-3"
            onClick={() => void live.refresh().catch(() => {})}
          >
            Retry
          </button>
        )}
        {live.error ? (
          <p role="alert" className="t-cap mt-3 text-coral">
            {live.error}
          </p>
        ) : null}
        {live.busy && (
          <p
            role="status"
            className="t-cap mt-3 flex items-center gap-2 text-peri"
          >
            <span className="queue-spinner" />
            Updating queue…
          </p>
        )}
        {live.pending && !live.busy ? (
          <div className="mt-3 rounded-xl bg-buttersoft p-3">
            <p className="t-cap">
              This action is not yet confirmed. Retry it before making another
              change.
            </p>
            <button
              className="btn btn-secondary mt-2"
              disabled={live.busy}
              onClick={() => void live.retry()}
            >
              Retry unconfirmed action
            </button>
          </div>
        ) : null}
      </div>
      {today &&
        !ordering &&
        live.data &&
        (role === "staff" ? (
          <CheckIn
            reservations={waiting.filter((e) => !e.arrivedAt)}
            scan={Boolean(live.data?.days)}
            disabled={disabled}
            submit={live.mutate}
          />
        ) : (
          <details className="card p-4">
            <summary className="t-cap cursor-pointer font-semibold text-peri">
              Check in a patient
            </summary>
            <div className="mt-3">
              <CheckIn
                reservations={waiting.filter((e) => !e.arrivedAt)}
                scan={Boolean(live.data?.days)}
                disabled={disabled}
                submit={live.mutate}
              />
            </div>
          </details>
        ))}
      {today && active && !ordering ? (
        <div className="card border border-peri/25 p-4">
          <p className="label">
            {active.status === "called" ? "Called" : "With the doctor"}
          </p>
          <div className="mt-2 flex items-center gap-3">
            <span className="t-title text-peri">{active.number ?? "—"}</span>
            <span className="t-head">{active.name}</span>
          </div>
          {!active.connected && (
            <QueueTicket key={active.id} entryId={active.id} />
          )}
          {role === "doctor" ? (
            <div className="mt-3 flex flex-wrap gap-2">
              {active.status === "called" ? (
                <button
                  className="btn btn-primary"
                  disabled={disabled || live.data?.settings.paused}
                  onClick={() => void action("start", active)}
                >
                  Start consultation
                </button>
              ) : (
                <Link
                  href={`/patients/${active.patientId}/visit/new`}
                  className="btn btn-primary"
                >
                  Open consultation
                </Link>
              )}
              <Link
                href={`/patients/${active.patientId}`}
                className="btn btn-secondary"
              >
                Patient file
              </Link>
              <button
                className="t-cap min-h-11 px-3 text-ink3"
                disabled={disabled}
                onClick={() => {
                  if (
                    confirm(
                      "Return this patient to the end of the waiting list? Their number stays the same today. After midnight they receive a new daily number.",
                    )
                  )
                    void action("return", active);
                }}
              >
                Return to waiting
              </button>
            </div>
          ) : (
            <p className="t-cap mt-2 text-ink3">
              The doctor controls this consultation.
            </p>
          )}
        </div>
      ) : null}
      <div>
        <div className="queue-toolbar">
          <h3 className="t-head">
            {today ? "Waiting" : "Tomorrow"} · {total}
            {waiting.length > total
              ? ` · ${waiting.length - total} on hold`
              : ""}
          </h3>
          {live.data?.days &&
            (ordering || (waiting.length > 0 && (today || total > 1))) && (
              <button
                className="queue-action"
                aria-pressed={ordering}
                disabled={live.busy}
                onClick={() => {
                  setEditing("");
                  setOrdering(!ordering);
                }}
              >
                {ordering ? (
                  <>
                    <Check size={18} aria-hidden />
                    Done
                  </>
                ) : (
                  <>
                    <ArrowDownUp size={18} aria-hidden />
                    Reorder
                  </>
                )}
              </button>
            )}
        </div>
        {ordering && (
          <p className="t-cap mb-3 text-ink2">
            Tap a patient to move or hold. Ticket numbers stay the same.
          </p>
        )}
        {live.data && !waiting.length ? (
          <p className="card p-5 text-ink3">
            {today ? "No one is waiting." : "No bookings for tomorrow."}
          </p>
        ) : null}
        <ol className="space-y-2">
          {waiting.map((entry, index) =>
            ordering ? (
              <li key={entry.id}>
                <ChangeOrder
                  key={`${live.data?.revision}-${index}`}
                  entry={entry}
                  editing={editing === entry.id}
                  edit={(open) => setEditing(open ? entry.id : "")}
                  position={index + 1}
                  today={today}
                  total={total}
                  revision={live.data!.revision}
                  mutate={live.mutate}
                  disabled={disabled}
                />
              </li>
            ) : (
              <li key={entry.id} className="card p-4">
                <div className="flex items-start gap-3">
                  <span
                    className={`t-num flex min-h-12 min-w-12 flex-col items-center justify-center rounded-xl px-2 py-1 ${entry.heldAt ? "bg-buttersoft text-butter" : entry.arrivedAt ? "bg-jadesoft text-jade" : "bg-perisoft text-peri"}`}
                  >
                    <span>#{entry.number ?? "—"}</span>
                    {entry.heldAt ? (
                      <Pause size={15} aria-label="On hold" />
                    ) : entry.arrivedAt ? (
                      <CheckCircle2 size={15} aria-label="Arrived" />
                    ) : (
                      <Clock3 size={15} aria-label="Expected" />
                    )}
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="t-head break-words">{entry.name}</p>
                    <p className="t-micro mt-1 text-ink3">
                      {entry.heldAt
                        ? "On hold"
                        : entry.arrivedAt
                          ? `${index === 0 ? "Next waiting" : "Checked in"} · File ${entry.fileNumber} · ${new Date(entry.arrivedAt).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata" })}`
                          : today
                            ? "Booked online · not here yet"
                            : "Booked online"}
                      {entry.source === "online" && entry.arrivedAt
                        ? " · Online"
                        : ""}
                      {entry.vitalsReady ? " · Vitals ready" : ""}
                    </p>
                    {!entry.arrivedAt && entry.contact && (
                      <p className="t-cap mt-1 text-ink2">{entry.contact}</p>
                    )}
                    {today &&
                      !entry.heldAt &&
                      live.data?.settings.averageMinutes &&
                      !live.data.settings.paused &&
                      !live.stale && (
                        <p className="t-cap mt-1 font-medium text-peri">
                          {index === 0 && !active
                            ? "First in line"
                            : `${index + 1} in line · ${etaLabel(patientQueue(entries, entry, live.data.settings, new Date(live.data.serverTime)).estimateMinutes)}`}
                        </p>
                      )}
                    {role === "doctor" &&
                    (entry.assessmentsToReview || 0) > 0 ? (
                      <Link
                        className="t-cap mt-1 inline-flex min-h-11 items-center text-peri"
                        href={`/patients/${entry.patientId}#assessment-review`}
                      >
                        {entry.assessmentsToReview} assessment
                        {entry.assessmentsToReview === 1 ? "" : "s"} to review
                      </Link>
                    ) : null}
                    {role === "doctor" && (entry.photosToReview || 0) > 0 ? (
                      <Link
                        className="t-cap mt-1 inline-flex min-h-11 items-center text-peri"
                        href={`/patients/${entry.patientId}#progress-photos`}
                      >
                        {entry.photosToReview} progress photo
                        {entry.photosToReview === 1 ? "" : "s"} to review
                      </Link>
                    ) : null}
                  </div>
                </div>
                {today && !entry.arrivedAt && (
                  <div className="mt-3">
                    <ScanPatient
                      entryId={entry.id}
                      disabled={disabled}
                      mutate={live.mutate}
                    />
                  </div>
                )}
                {entry.arrivedAt && entry.vitals ? (
                  <QueueVitals
                    entryId={entry.id}
                    vitals={entry.vitals}
                    revision={entry.revision}
                  />
                ) : null}
                <div className="queue-row-tools flex flex-wrap items-center gap-x-5">
                  {entry.arrivedAt && !entry.connected && (
                    <QueueTicket entryId={entry.id} />
                  )}
                </div>
                <div className="mt-1 flex flex-wrap gap-2 border-t border-hairline pt-2 [&_.btn]:inline-flex [&_.btn]:items-center [&_.btn]:justify-center [&_.btn]:gap-2">
                  {!entry.arrivedAt || entry.heldAt ? null : role ===
                    "doctor" ? (
                    <>
                      <button
                        className="btn btn-primary"
                        disabled={
                          disabled ||
                          Boolean(active) ||
                          live.data?.settings.paused
                        }
                        onClick={() => void action("call", entry)}
                      >
                        <PhoneCall aria-hidden size={16} /> Call patient
                      </button>
                      {live.data?.days &&
                        (!active || active.status === "in_consultation") && (
                          <button
                            disabled={disabled || live.data.settings.paused}
                            className="btn btn-secondary"
                            onClick={() => void openFile(entry)}
                          >
                            <Stethoscope aria-hidden size={16} />{" "}
                            {active ? "Switch patient" : "Open & start"}
                          </button>
                        )}
                      <Link
                        className="btn btn-secondary"
                        href={`/patients/${entry.patientId}`}
                      >
                        <BookOpen aria-hidden size={16} /> Review history
                      </Link>
                    </>
                  ) : (
                    <Link
                      className="btn btn-secondary"
                      href={`/queue/intake/${entry.patientId}`}
                    >
                      Add history
                    </Link>
                  )}
                  <button
                    className="t-cap min-h-11 px-3 text-ink3"
                    disabled={disabled}
                    onClick={() => {
                      if (
                        confirm(
                          "Remove this person from the queue? Their number will not be reused.",
                        )
                      )
                        void action("cancel", entry);
                    }}
                  >
                    Remove
                  </button>
                </div>
              </li>
            ),
          )}
        </ol>
      </div>
    </section>
  );
}
