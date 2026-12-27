import { clinicDay, clinicDayStart, type PatientQueue } from "./live-clinic";

export type Hours = {
  openMinute: number;
  closeMinute: number;
  weekdays: string;
  capacity: number;
  online: boolean;
};
export const DEFAULT_HOURS: Hours = {
  openMinute: 540,
  closeMinute: 1080,
  weekdays: "123456",
  capacity: 40,
  online: false,
};
export type DayInfo = {
  dayKey: string;
  openMinute: number;
  closeMinute: number;
  state: "open" | "later" | "paused" | "full" | "closed" | "desk";
  closedByClinic: boolean;
  booked: number;
  waiting: number;
  arrived: number;
  held: number;
  serving: number | null;
  called: boolean;
  numbers: Array<{ number: number; state: "here" | "expected" | "held" }>;
};
export type MemberDay = DayInfo & {
  mine:
    | (Omit<PatientQueue, "entry"> & {
        number: number;
        status: string;
        revision: number;
        canCancel: boolean;
        expectedMinute: number | null;
      })
    | null;
};
export type Connection = {
  clinicKey: string;
  clinicName: string;
  doctorName: string;
};
export type MemberBoard = {
  clinic: Connection & { address: string | null; phone: string | null };
  days: MemberDay[];
  serverTime: string;
  revision: number;
};
export type PortalHome = {
  name: string | null;
  phone: string | null;
  publicId: string;
  clinics: Connection[];
};
export type ReceptionMatch = {
  name: string;
  phone: string;
  verified: boolean;
  otherLinkedFile: boolean;
  number: number | null;
  arrived: boolean;
  candidates: Array<{
    id: string;
    name: string;
    fileNumber: number;
    ageYears: number | null;
  }>;
  confirmation: string;
};
export function boardVersion(revision: number, now: Date) {
  return revision + "-" + Math.floor(now.getTime() / 60000);
}
export const dayKeys = (now = new Date()) => [
  clinicDay(now),
  clinicDay(new Date(now.getTime() + 86400000)),
];
export function calendarDate(day: string) {
  return new Date(day + "T00:00:00Z").toLocaleDateString("en-IN", {
    day: "numeric",
    month: "short",
    weekday: "short",
    timeZone: "UTC",
  });
}
export function timeText(minute: number) {
  const hour = Math.floor(minute / 60);
  return `${hour % 12 || 12}:${String(minute % 60).padStart(2, "0")} ${hour >= 12 ? "pm" : "am"}`;
}
export function timeInput(minute: number) {
  return (
    String(Math.floor(minute / 60)).padStart(2, "0") +
    ":" +
    String(minute % 60).padStart(2, "0")
  );
}
export function istMinute(now: Date) {
  return Math.floor((now.getTime() - clinicDayStart(now).getTime()) / 60000);
}
export function dayState(
  day: string,
  hours: Hours,
  closed: boolean,
  paused: boolean,
  booked: number,
  now: Date,
): DayInfo["state"] {
  const today = day === clinicDay(now);
  const minute = istMinute(now);
  if (
    closed ||
    !hours.weekdays.includes(
      String(new Date(day + "T00:00:00Z").getUTCDay()),
    ) ||
    (today && minute >= hours.closeMinute)
  )
    return "closed";
  if (today && paused) return "paused";
  if (!hours.online) return "desk";
  if (booked >= hours.capacity) return "full";
  return today && minute >= hours.openMinute ? "open" : "later";
}
export const dayStateLabel: Record<DayInfo["state"], string> = {
  closed: "Closed",
  full: "Full",
  paused: "On pause",
  desk: "At reception",
  open: "Open",
  later: "Booking open",
};
export function cleanCode(value: string) {
  return value
    .trim()
    .toUpperCase()
    .replace(/[\s-]+/g, "");
}
export function formatCode(value: string) {
  const code = cleanCode(value);
  const prefix = code.length === 14 && code.startsWith("MS") ? "MS-" : "";
  return (
    prefix +
    (code
      .slice(prefix ? 2 : 0)
      .match(/.{1,4}/g)
      ?.join("-") ?? "")
  );
}
export function parseInvite(value: string) {
  let raw = value.trim();
  if (/^https?:\/\//i.test(raw)) {
    try {
      const url = new URL(raw);
      if (url.pathname !== "/welcome/queue") return "";
      raw = url.hash.slice(1);
    } catch {
      return "";
    }
  }
  const code = cleanCode(raw);
  return /^[A-Z0-9]{16}$/.test(code) ? code : "";
}

// Most recent attended visits only. No patient features enter this model.
// Require five plausible visits. A robust centre limits leverage from long
// interruptions. Gradually retire the onboarding prior over twenty visits.
export function learnedPace(seed: number | null, seconds: number[]) {
  const sorted = seconds
    .filter((n) => Number.isFinite(n) && n >= 60 && n <= 14400)
    .slice(0, 60)
    .map((n) => n / 60)
    .sort((a, b) => a - b);
  const median = (values: number[]) => values[Math.floor(values.length / 2)];
  if (!sorted.length) return { learnedMinutes: null, sampleCount: 0 };
  const centre = median(sorted);
  const mad = median(
    sorted.map((n) => Math.abs(n - centre)).sort((a, b) => a - b),
  );
  const radius = Math.max(3, centre * 0.6, mad * 3);
  const usable = sorted.filter((n) => Math.abs(n - centre) <= radius);
  const sampleCount = usable.length;
  if (!seed || sampleCount < 5) return { learnedMinutes: null, sampleCount };
  const pace = usable[Math.ceil(sampleCount * 0.6) - 1];
  const weight = Math.min(1, sampleCount / 20);
  return {
    learnedMinutes: Math.ceil(seed * (1 - weight) + pace * weight),
    sampleCount,
  };
}
