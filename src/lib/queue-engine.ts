import { randomInt, createHash } from "node:crypto";
import type {
  ClinicLiveSettings,
  Prisma,
  PrismaClient,
  QueueEntry,
} from "@/generated/prisma/client";
import { db } from "./db";
import {
  ACTIVE_QUEUE,
  clinicDay,
  clinicDayStart,
  ClinicError,
  isDoctorSlot,
  queueOrder,
  type QueueItem,
  type QueueStatus,
} from "./live-clinic";
import {
  dayKeys,
  dayState,
  DEFAULT_HOURS,
  formatCode,
  learnedPace,
  type DayInfo,
  type Hours,
} from "./queue-model";

type Tx = Prisma.TransactionClient;
type TimingEntry = Pick<
  QueueEntry,
  "id" | "startedAt" | "arrivedAt" | "timingInvalid" | "status"
>;
export const inviteQueueEnabled = () =>
  process.env.MEDSPACE_LIVE_CLINIC_ENABLED === "true" &&
  process.env.MEDSPACE_INVITE_QUEUE_ENABLED !== "false" &&
  process.env.MEDSPACE_PUBLIC_DEMO_ACCESS !== "true";
export const homeKey = () => {
  const key = process.env.MEDSPACE_QUEUE_KEY ?? "HOME";
  if (!/^[A-Z0-9]{4}$/.test(key)) throw new Error("Invalid queue key");
  return key;
};
export function randomCode() {
  const alphabet = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ";
  return Array.from(
    { length: 12 },
    () => alphabet[randomInt(alphabet.length)],
  ).join("");
}
export function clinicInvite(secret: string | null | undefined) {
  if (!secret) return null;
  const base =
    process.env.MEDSPACE_QUEUE_PORTAL_URL || process.env.MEDSPACE_SITE_URL;
  const code = formatCode(homeKey() + secret);
  return {
    code,
    url: base ? new URL("/welcome/queue#" + code, base).href : "",
  };
}

export async function limitQueueAccess(
  key: string,
  limit: number,
  client: PrismaClient = db,
) {
  const digest = createHash("sha256")
    .update("queue:" + key)
    .digest("hex");
  // Count before the transaction so failed guesses cannot roll the count back.
  const [row] = await client.$queryRaw<Array<{ attempts: number }>>`
    INSERT INTO "QueueLimit" ("key","attempts","resetAt")
    VALUES (${digest},1,timezone('UTC', now()) + interval '5 minutes')
    ON CONFLICT ("key") DO UPDATE SET
      "attempts"=CASE WHEN "QueueLimit"."resetAt"<=timezone('UTC', now()) THEN 1 ELSE "QueueLimit"."attempts"+1 END,
      "resetAt"=CASE WHEN "QueueLimit"."resetAt"<=timezone('UTC', now()) THEN excluded."resetAt" ELSE "QueueLimit"."resetAt" END
    RETURNING "attempts"`;
  if (row.attempts > limit)
    throw new ClinicError(
      429,
      "rate_limit",
      "Too many attempts. Please try again in five minutes.",
    );
}
export function hoursOf(settings: ClinicLiveSettings | null): Hours {
  if (!settings) return DEFAULT_HOURS;
  const { openMinute, closeMinute, weekdays, capacity, online } = settings;
  return { openMinute, closeMinute, weekdays, capacity, online };
}
export function dayWhere(
  dayKey: string,
  now: Date,
): Prisma.QueueEntryWhereInput {
  return {
    OR: [
      { dayKey, status: { in: [...ACTIVE_QUEUE] } },
      ...(dayKey === clinicDay(now)
        ? [
            {
              dayKey: null,
              arrivedAt: { gte: clinicDayStart(now) },
              status: "waiting",
            },
            { status: { in: ["called", "in_consultation"] } },
          ]
        : []),
    ],
  };
}
export const lineSelection = {
  id: true,
  dayKey: true,
  number: true,
  patientId: true,
  memberId: true,
  status: true,
  arrivedAt: true,
  queuedAt: true,
  heldAt: true,
  sortOrder: true,
  source: true,
  calledAt: true,
  startedAt: true,
  revision: true,
} as const;
type LineRow = Prisma.QueueEntryGetPayload<{ select: typeof lineSelection }>;
export function lineItem(row: LineRow): QueueItem {
  return {
    id: row.id,
    number: row.number,
    patientId: row.patientId,
    dayKey: row.dayKey,
    name: "",
    fileNumber: null,
    ageYears: null,
    sex: null,
    vitalsReady: false,
    status: row.status as QueueStatus,
    source: row.source,
    revision: row.revision,
    sortOrder: row.sortOrder,
    queuedAt: row.queuedAt.toISOString(),
    arrivedAt: row.arrivedAt?.toISOString() ?? null,
    heldAt: row.heldAt?.toISOString() ?? null,
    calledAt: row.calledAt?.toISOString() ?? null,
    startedAt: row.startedAt?.toISOString() ?? null,
  };
}
export function lineFor(items: QueueItem[], day: string, now: Date) {
  const today = day === clinicDay(now);
  return queueOrder(
    items.filter(
      (e) =>
        e.dayKey === day || (today && (!e.dayKey || isDoctorSlot(e.status))),
    ),
  );
}
export async function dayInfo(
  tx: Tx,
  settings: ClinicLiveSettings | null,
  items: QueueItem[],
  now: Date,
) {
  const keys = dayKeys(now),
    hours = hoursOf(settings);
  const closed = await tx.clinicQueueDay.findMany({
    where: { dayKey: { in: keys }, closed: true },
    select: { dayKey: true },
  });
  const finished = await tx.queueEntry.groupBy({
    by: ["dayKey"],
    where: { dayKey: { in: keys }, status: { in: ["completed", "seen"] } },
    _count: true,
  });
  return keys.map((dayKey): DayInfo => {
    const line = lineFor(items, dayKey, now);
    const booked =
      line.filter((e) => !e.dayKey || e.dayKey === dayKey).length +
      (finished.find((row) => row.dayKey === dayKey)?._count ?? 0);
    const closedByClinic = closed.some((day) => day.dayKey === dayKey);
    return {
      dayKey,
      closedByClinic,
      booked,
      openMinute: hours.openMinute,
      closeMinute: hours.closeMinute,
      state: dayState(
        dayKey,
        hours,
        closedByClinic,
        settings?.paused ?? false,
        booked,
        now,
      ),
      called: line.some((e) => e.status === "called"),
      serving: line.find((e) => isDoctorSlot(e.status))?.number ?? null,
      waiting: line.filter((e) => e.status === "waiting" && !e.heldAt).length,
      arrived: line.filter(
        (e) => e.arrivedAt && e.status === "waiting" && !e.heldAt,
      ).length,
      held: line.filter((e) => e.heldAt).length,
      numbers: line.flatMap((e) =>
        e.number && e.status === "waiting"
          ? [
              {
                number: e.number,
                state: e.heldAt
                  ? ("held" as const)
                  : e.arrivedAt
                    ? ("here" as const)
                    : ("expected" as const),
              },
            ]
          : [],
      ),
    };
  });
}

// All numbering, capacity and ownership decisions run under the clinic lock.
export async function nextNumber(
  tx: Tx,
  dayKey: string,
  now: Date,
  mode: "desk" | "online" | "adopt",
) {
  if (mode !== "adopt") {
    const settings = await tx.clinicLiveSettings.findUniqueOrThrow({
      where: { id: "clinic" },
    });
    const day = await tx.clinicQueueDay.findUnique({ where: { dayKey } });
    const active = await tx.queueEntry.count({ where: dayWhere(dayKey, now) });
    const completed = await tx.queueEntry.count({
      where: { dayKey, status: { in: ["completed", "seen"] } },
    });
    const booked = active + completed;
    const availability = dayState(
      dayKey,
      settings,
      Boolean(day?.closed),
      settings.paused,
      booked,
      now,
    );
    if (active >= 500 || (settings.online && booked >= settings.capacity))
      throw new ClinicError(
        409,
        "queue_full",
        "No places left for this day. Check another day or ask the doctor to review capacity.",
      );
    if (
      mode === "online" &&
      availability !== "open" &&
      availability !== "later"
    )
      throw new ClinicError(
        409,
        "closed",
        "Online booking is unavailable for this day. Please contact reception.",
      );
    if (mode === "desk" && day?.closed)
      throw new ClinicError(
        409,
        "closed",
        "The doctor closed this date. Reopen it before adding walk-ins.",
      );
  }
  const day = await tx.clinicQueueDay.upsert({
    where: { dayKey },
    create: { dayKey, nextNumber: 2 },
    update: { nextNumber: { increment: 1 } },
  });
  return day.nextNumber - 1;
}
export async function logEvent(
  tx: Tx,
  entryId: string,
  actor: "member" | "doctor" | "staff",
  kind: string,
  reason?: string,
  fromPosition?: number,
  toPosition?: number,
) {
  await tx.queueEvent.create({
    data: { entryId, actor, kind, reason, fromPosition, toPosition },
  });
}

export async function refreshPace(tx: Tx) {
  const settings = await tx.clinicLiveSettings.findUniqueOrThrow({
    where: { id: "clinic" },
  });
  const history = await tx.queueEntry.findMany({
    where: {
      status: "completed",
      durationSeconds: { not: null },
      timingInvalid: false,
    },
    orderBy: { seenAt: "desc" },
    take: 60,
    select: { durationSeconds: true },
  });
  const learned = learnedPace(
    settings.averageMinutes,
    history.map((e) => e.durationSeconds!),
  );
  await tx.clinicLiveSettings.update({
    where: { id: "clinic" },
    data: learned,
  });
}
export async function completeConsultation(
  tx: Tx,
  entry: TimingEntry,
  now: Date,
) {
  const seconds =
    entry.startedAt &&
    entry.arrivedAt &&
    entry.startedAt >= entry.arrivedAt &&
    entry.status === "in_consultation" &&
    !entry.timingInvalid
      ? Math.floor((now.getTime() - entry.startedAt.getTime()) / 1000)
      : 0;
  const durationSeconds = seconds >= 60 && seconds <= 14400 ? seconds : null;
  await tx.queueEntry.update({
    where: { id: entry.id },
    data: {
      status: "completed",
      seenAt: now,
      heldAt: null,
      durationSeconds,
      revision: { increment: 1 },
    },
  });
  await logEvent(tx, entry.id, "doctor", "complete");
  if (durationSeconds) await refreshPace(tx);
}
