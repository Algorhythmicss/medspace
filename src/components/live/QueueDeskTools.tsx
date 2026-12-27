"use client";
import { useState } from "react";
import {
  ArrowUp,
  ArrowDown,
  Pause,
  RotateCcw,
  ArrowDownUp,
  X,
  ChevronRight,
  Copy,
  QrCode,
} from "lucide-react";
import { copyText } from "@/lib/clipboard";
import {
  cleanCode,
  timeInput,
  timeText,
  type ReceptionMatch,
} from "@/lib/queue-model";
import type { ClinicSnapshot, QueueItem } from "@/lib/live-clinic";
import { QueueCode, ScanCode } from "./QueueCode";

type Mutate = (
  kind: string,
  body: Record<string, unknown>,
) => Promise<{ number?: number } | null>;
type Controls = { disabled: boolean; mutate: Mutate };

export function ScanPatient({
  disabled,
  mutate,
  entryId,
}: { entryId?: string } & Controls) {
  const [publicId, setId] = useState(""),
    [match, setMatch] = useState<ReceptionMatch | null>(null);
  const [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [message, setMessage] = useState("");
  async function lookup(id: string) {
    if (busy || disabled) return;
    setError("");
    setMessage("");
    setMatch(null);
    const code = cleanCode(id);
    if (!entryId && !/^MS[A-Z0-9]{12}$/.test(code)) {
      setError("Use the ID under the patient’s QR. It starts with MS.");
      return;
    }
    setBusy(true);
    setId(code);
    try {
      const response = await fetch("/api/live/lookup", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(entryId ? { entryId } : { publicId: code }),
        signal: AbortSignal.timeout(12000),
      });
      const data = await response.json();
      if (!response.ok) {
        setError(data.message);
        return;
      }
      setMatch(data);
    } catch {
      setError("Couldn’t check this ID. Try again or check in manually.");
    } finally {
      setBusy(false);
    }
  }
  async function admit(patientId?: string) {
    if (!match) return;
    const result = await mutate("admit", {
      ...(entryId ? { entryId } : { publicId }),
      confirmation: match.confirmation,
      ...(patientId ? { patientId } : { confirmDifferentPerson: true }),
    });
    if (result) {
      setMatch(null);
      setId("");
      setMessage(`${match.name} · checked in · #${result.number}`);
    } else {
      setError("Check the queue and look up this ID again if needed.");
      setMatch(null);
    }
  }
  return (
    <div className="space-y-3">
      {!match &&
        (entryId ? (
          <button
            disabled={busy || disabled}
            className="btn btn-primary"
            onClick={() => void lookup("")}
          >
            {busy ? "Checking…" : "Confirm arrival"}
          </button>
        ) : (
          <>
            <ScanCode
              label="Scan patient QR"
              onRead={(code) => void lookup(code)}
              disabled={busy || disabled}
            />
            <form
              className="flex items-end gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                void lookup(publicId);
              }}
            >
              <label className="t-cap min-w-0 flex-1 font-semibold text-ink2">
                Patient ID
                <input
                  className="field mt-1 w-full font-mono"
                  value={publicId}
                  maxLength={24}
                  required
                  onChange={(e) => {
                    setId(e.target.value.toUpperCase());
                    setMessage("");
                    setError("");
                  }}
                  disabled={busy || disabled}
                  autoComplete="off"
                  placeholder="MS-XXXX-XXXX-XXXX"
                  autoCapitalize="characters"
                />
              </label>
              <button className="btn btn-secondary" disabled={busy || disabled}>
                {busy ? "Checking…" : "Look up"}
              </button>
            </form>
          </>
        ))}
      {match && (
        <div className="space-y-3 rounded-2xl bg-perisoft p-4">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div className="min-w-0">
              <p className="t-head break-words text-ink">{match.name}</p>
              <p className="t-cap text-ink2">{match.phone}</p>
            </div>
            <span className="t-cap rounded-full bg-white px-3 py-1 font-semibold text-peri">
              {match.number
                ? `#${match.number} · ${match.arrived ? "Already here" : "Booked"}`
                : "Walk-in"}
            </span>
          </div>
          {match.verified && match.candidates[0] && (
            <p className="t-cap font-medium text-ink2">
              File #{match.candidates[0].fileNumber} ·{" "}
              {match.candidates[0].name}
            </p>
          )}
          <p className="t-cap text-ink2">
            {match.arrived
              ? "Already checked in today."
              : match.verified
                ? "Confirm their name and mobile number before check-in."
                : match.otherLinkedFile
                  ? "Another ID uses this mobile. Ask returning patients to show their original ID. Only create a file for a different person."
                  : match.candidates.length
                    ? "This number may be shared. Check the person’s details before linking a file."
                    : "Confirm their details to create a clinic file."}
          </p>
          {!match.arrived && (
            <div className="space-y-2">
              {!match.verified &&
                match.candidates.map((p) => (
                  <button
                    key={p.id}
                    className="btn flex w-full items-center justify-between gap-2 bg-white text-left text-ink"
                    onClick={() => {
                      if (
                        confirm(
                          `Link ${match.name} to file ${p.fileNumber} (${p.name}) for future visits? Confirm this is the same person.`,
                        )
                      )
                        void admit(p.id);
                    }}
                    disabled={disabled}
                  >
                    <span>
                      Link #{p.fileNumber} · {p.name}
                      {p.ageYears !== null ? " · " + p.ageYears + "y" : ""}
                    </span>
                    <ChevronRight size={18} />
                  </button>
                ))}
              <button
                className="btn btn-primary w-full"
                onClick={() => void admit()}
                disabled={disabled}
              >
                {match.verified ||
                (!match.candidates.length && !match.otherLinkedFile)
                  ? "Confirm check-in"
                  : "Different person · create new file"}
              </button>
            </div>
          )}
          <button
            className="t-cap min-h-10 w-full text-ink2"
            onClick={() => {
              setMatch(null);
              setId("");
            }}
          >
            {match.arrived ? "Done" : "Cancel check-in"}
          </button>
        </div>
      )}
      {message && (
        <p role="status" className="t-cap font-semibold text-jade">
          {message}
        </p>
      )}
      {error && (
        <p role="alert" className="t-cap text-coral">
          {error}
        </p>
      )}
    </div>
  );
}

export function ClinicInvite({
  data,
  mutate,
  disabled,
}: { data: ClinicSnapshot } & Controls) {
  const [copy, setCopy] = useState(""),
    [open, setOpen] = useState(false);
  const invite = data.invite;
  const doctor = data.role === "doctor";
  if (!invite && !doctor) return null;
  return (
    <details
      className="mt-3 border-t border-hairline pt-3"
      onToggle={(e) => setOpen(e.currentTarget.open)}
    >
      <summary className="t-cap cursor-pointer font-semibold text-peri">
        <QrCode className="mr-1.5 inline" size={17} aria-hidden />
        Invite patients
      </summary>
      {open && (
        <div className="mt-3 space-y-3 rounded-2xl bg-sunk p-4 text-center">
          {invite && (
            <>
              <p className="t-cap text-ink2">
                Share this with your patients to add the clinic to My clinics.
              </p>
              {invite.url && (
                <QueueCode
                  key={invite.code}
                  value={invite.url}
                  label="Clinic invitation QR"
                />
              )}
              <p className="break-words font-mono text-[17px] font-semibold text-[var(--peri-2)]">
                {invite.code}
              </p>
              {invite.url && (
                <label className="t-cap block text-left">
                  Clinic invite link
                  <input
                    className="field mt-1 w-full text-sm"
                    readOnly
                    onFocus={(e) => e.target.select()}
                    value={invite.url}
                  />
                </label>
              )}
              <div className="flex flex-wrap justify-center gap-2">
                {[
                  ["code", invite.code],
                  ["link", invite.url],
                ].map(
                  ([kind, value]) =>
                    value && (
                      <button
                        key={kind}
                        onClick={async () =>
                          setCopy((await copyText(value)) ? kind : "manual")
                        }
                        className="btn inline-flex items-center gap-2 bg-white text-peri"
                      >
                        <Copy size={15} />
                        {copy === kind ? "Copied" : "Copy " + kind}
                      </button>
                    ),
                )}
              </div>
              {copy === "manual" && (
                <p className="t-cap">Select and copy the link above.</p>
              )}
            </>
          )}
          {doctor && (
            <button
              className={
                invite ? "t-cap min-h-11 text-ink2" : "btn btn-primary"
              }
              disabled={disabled}
              onClick={() => {
                if (
                  !invite ||
                  confirm(
                    "Replace this QR, link and code? Patients already connected keep access.",
                  )
                ) {
                  setCopy("");
                  void mutate("invite", { queueRevision: data.revision });
                }
              }}
            >
              {invite ? "Replace invite" : "Create clinic invite"}
            </button>
          )}
        </div>
      )}
    </details>
  );
}
function minute(value: FormDataEntryValue | null) {
  const [h, m] = String(value).split(":").map(Number);
  return h * 60 + m;
}
export function OpeningHours({
  data,
  mutate,
  disabled,
}: { data: ClinicSnapshot } & Controls) {
  const [message, setMessage] = useState("");
  const hours = data.hours;
  if (!hours || !data.days) return null;
  const pace = data.settings.learnedMinutes;
  return (
    <details className="mt-3 border-t border-hairline pt-3">
      <summary className="t-cap cursor-pointer font-semibold text-ink2">
        Booking hours ·{" "}
        {hours.online
          ? `${timeText(hours.openMinute)} – ${timeText(hours.closeMinute)}`
          : "Set up online booking"}
      </summary>
      <form
        className="mt-4 space-y-3"
        onChange={() => setMessage("")}
        onSubmit={async (e) => {
          e.preventDefault();
          const form = new FormData(e.currentTarget);
          const weekdays = form.getAll("weekday").join("");
          if (!weekdays) {
            setMessage("Select at least one open day.");
            return;
          }
          const result = await mutate("hours", {
            queueRevision: data.revision,
            weekdays,
            online: form.get("online") === "on",
            capacity: Number(form.get("capacity")),
            averageMinutes:
              data.settings.averageMinutes ??
              Number(form.get("averageMinutes")),
            openMinute: minute(form.get("opens")),
            closeMinute: minute(form.get("closes")),
          });
          setMessage(
            result
              ? "Booking settings saved."
              : "Check the hours and try again.",
          );
        }}
      >
        <p className="t-cap text-ink2">
          India time · one queue per day. Online and reception bookings share
          the daily limit.
        </p>
        <fieldset className="flex flex-wrap gap-1.5">
          <legend className="label mb-2">Open days</legend>
          {["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map((label, i) => {
            const value = String((i + 1) % 7);
            return (
              <label key={label} className="cursor-pointer">
                <input
                  type="checkbox"
                  className="peer sr-only"
                  name="weekday"
                  defaultChecked={hours.weekdays.includes(value)}
                  value={value}
                />
                <span className="block rounded-xl bg-sunk px-2.5 py-2.5 text-xs font-semibold text-ink2 peer-checked:bg-peri peer-checked:text-white peer-focus-visible:ring-2 peer-focus-visible:ring-peri">
                  {label}
                </span>
              </label>
            );
          })}
        </fieldset>
        <div className="grid grid-cols-2 gap-3">
          <label className="t-cap min-w-0">
            Opens
            <input
              type="time"
              name="opens"
              defaultValue={timeInput(hours.openMinute)}
              required
              className="field mt-1 w-full min-w-0"
            />
          </label>
          <label className="t-cap min-w-0">
            Closes
            <input
              type="time"
              name="closes"
              defaultValue={timeInput(hours.closeMinute)}
              required
              className="field mt-1 w-full min-w-0"
            />
          </label>
          <label className="t-cap min-w-0">
            Daily limit
            <input
              type="number"
              name="capacity"
              defaultValue={hours.capacity}
              min={1}
              max={500}
              required
              className="field mt-1 w-full"
            />
          </label>
          {data.settings.averageMinutes ? (
            <div className="t-cap flex flex-col justify-center text-ink2">
              Starting average
              <strong className="mt-1 text-ink">
                {data.settings.averageMinutes} min per visit
              </strong>
              <span className="t-micro">Edit in Queue settings</span>
            </div>
          ) : (
            <label className="t-cap min-w-0">
              Minutes per visit
              <input
                type="number"
                name="averageMinutes"
                min={1}
                max={240}
                required
                className="field mt-1 w-full"
              />
            </label>
          )}
        </div>
        <p className="t-micro text-ink3">
          {pace
            ? `Using ${pace} min from your starting average and ${data.settings.sampleCount} visits.`
            : `Learning your pace · ${data.settings.sampleCount ?? 0} of 5 reliable visits.`}{" "}
          Paused and unusually long visits are excluded.
        </p>
        <label className="t-cap flex items-center gap-2 py-1">
          <input
            className="h-5 w-5 accent-peri"
            type="checkbox"
            name="online"
            defaultChecked={hours.online}
          />
          Allow online booking by invited patients
        </label>
        <button disabled={disabled} className="btn btn-primary w-full">
          Save booking settings
        </button>
        {message && (
          <p className="t-cap text-ink2" role="status">
            {message}
          </p>
        )}
      </form>
      <div className="mt-3 flex flex-wrap gap-2">
        {data.days.map((d, i) => (
          <button
            key={d.dayKey}
            disabled={disabled}
            className="btn btn-secondary"
            onClick={() => {
              if (
                d.closedByClinic ||
                confirm(
                  "Stop new bookings for this date? Existing numbers stay in the queue. Contact those patients about changes.",
                )
              ) {
                void mutate("close_day", {
                  queueRevision: data.revision,
                  dayKey: d.dayKey,
                  closed: !d.closedByClinic,
                });
              }
            }}
          >
            {d.closedByClinic ? "Reopen" : "Close"} {i ? "tomorrow" : "today"}
          </button>
        ))}
      </div>
    </details>
  );
}

export function ChangeOrder({
  editing,
  edit,
  entry,
  position,
  total,
  today,
  revision,
  mutate,
  disabled,
}: {
  editing: boolean;
  edit: (open: boolean) => void;
  entry: QueueItem;
  position: number;
  total: number;
  today: boolean;
  revision: number;
} & Controls) {
  const [target, setTarget] = useState(position);
  const held = Boolean(entry.heldAt);
  const canMove = !held && total > 1;
  const [saving, setSaving] = useState(false);
  if (!entry.dayKey)
    return <p className="p-3 text-ink2">Check in at reception first.</p>;
  return (
    <form
      aria-label={`Adjust ${entry.name}`}
      className="card p-3"
      onSubmit={async (e) => {
        e.preventDefault();
        if (disabled || saving) return;
        const form = e.currentTarget;
        const kind =
          (e.nativeEvent as SubmitEvent).submitter?.getAttribute("value") ??
          "move";
        if (
          kind === "move" &&
          (!canMove ||
            target === position ||
            !Number.isInteger(target) ||
            target < 1 ||
            target > total)
        )
          return;
        const fields = new FormData(form);
        setSaving(true);
        try {
          const result = await mutate(kind, {
            entryId: entry.id,
            revision: entry.revision,
            queueRevision: revision,
            position: target,
            reason: fields.get("reason"),
          });
          if (result) edit(false);
        } finally {
          setSaving(false);
        }
      }}
    >
      <div className="flex items-center gap-2">
        <button
          type="button"
          className="flex min-w-0 flex-1 items-center gap-2 text-left"
          disabled={disabled}
          aria-expanded={editing}
          onClick={() => {
            setTarget(position);
            edit(!editing);
          }}
        >
          <span
            className="queue-step t-head"
            aria-label={held ? "On hold" : `Position ${position}`}
          >
            {held ? <Pause size={17} /> : position}
          </span>
          <span className="min-w-0 flex-1">
            <span className="t-head block break-words">{entry.name}</span>
            <span className="t-cap block text-ink2">
              #{entry.number} ·{" "}
              {held ? "On hold" : entry.arrivedAt ? "Checked in" : "Expected"}
            </span>
          </span>
          {editing ? (
            <X aria-hidden size={18} />
          ) : held ? (
            <RotateCcw aria-hidden size={18} />
          ) : (
            <ArrowDownUp aria-hidden size={18} />
          )}
        </button>
        {!editing && canMove && (
          <div className="flex gap-1">
            <button
              type="button"
              className="queue-step"
              aria-label="Move earlier"
              disabled={disabled || position === 1}
              onClick={() => {
                setTarget(position - 1);
                edit(true);
              }}
            >
              <ArrowUp size={18} />
            </button>
            <button
              type="button"
              className="queue-step"
              aria-label="Move later"
              disabled={disabled || position === total}
              onClick={() => {
                setTarget(position + 1);
                edit(true);
              }}
            >
              <ArrowDown size={18} />
            </button>
          </div>
        )}
      </div>
      {editing && (
        <fieldset
          disabled={disabled || saving}
          className="mt-3 flex min-w-0 flex-wrap items-center gap-2"
        >
          {canMove && (
            <div className="flex w-full flex-wrap items-center gap-2">
              <button
                type="button"
                className="queue-step"
                aria-label="Move earlier"
                disabled={target <= 1}
                onClick={() => setTarget(Math.max(1, target - 1))}
              >
                <ArrowUp size={19} />
              </button>
              <input
                aria-label="Waiting position"
                className="field min-w-0 flex-1 text-center font-semibold"
                type="number"
                inputMode="numeric"
                min={1}
                max={total}
                value={target || ""}
                onChange={(e) => setTarget(Number(e.target.value))}
              />
              <button
                type="button"
                className="queue-step"
                aria-label="Move later"
                disabled={target >= total}
                onClick={() => setTarget(Math.min(total, target + 1))}
              >
                <ArrowDown size={19} />
              </button>
              <button
                className="btn btn-primary"
                value="move"
                disabled={position === target || !target}
              >
                Move
              </button>
            </div>
          )}
          <select
            aria-label="Reason"
            name="reason"
            required
            defaultValue={held ? "Patient returned" : ""}
            className="field w-full min-w-0 flex-auto"
          >
            <option value="" disabled>
              Choose a reason
            </option>
            {[
              "Not here yet",
              "Patient returned",
              "Clinic priority",
              "Patient request",
              "Correcting an error",
            ].map((r) => (
              <option key={r}>{r}</option>
            ))}
          </select>
          {today && (
            <button
              className="queue-action w-full"
              value={held ? "restore" : "hold"}
            >
              {held ? <RotateCcw size={16} /> : <Pause size={16} />}
              {held ? "Restore at end" : "Put on hold"}
            </button>
          )}
          {saving && (
            <p role="status" className="t-cap text-peri">
              Saving change…
            </p>
          )}
        </fieldset>
      )}
    </form>
  );
}
