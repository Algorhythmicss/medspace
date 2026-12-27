import { db } from "@/lib/db";
import { readQueueToken } from "@/lib/patientLink";
import {
  ClinicError,
  clinicDay,
  clinicDayStart,
  patientQueue,
  queueOrder,
  type ClinicSnapshot,
} from "./live-clinic";
import { dayWhere, lineItem, lineSelection } from "./queue-engine";
import { boardVersion } from "./queue-model";

function expired(): never {
  throw new ClinicError(
    401,
    "ticket_expired",
    "This ticket is no longer available. Ask reception for your current queue link.",
  );
}
export function queueTicketSnapshot(token: string): Promise<ClinicSnapshot>;
export function queueTicketSnapshot(
  token: string,
  version: string | null,
): Promise<ClinicSnapshot | null>;
export async function queueTicketSnapshot(
  token: string,
  version?: string | null,
): Promise<ClinicSnapshot | null> {
  const ref = await readQueueToken(token);
  if (!ref) expired();
  const now = new Date(),
    dayKey = clinicDay(now);
  if (version) {
    const [row] = await db.$queryRaw<Array<{ revision: number }>>`
      SELECT cfg.revision FROM "QueueEntry" q
        JOIN "Patient" p ON q."patientId"=p.id
        CROSS JOIN "ClinicLiveSettings" cfg
      WHERE cfg.id='clinic' AND q.id=${ref.q} AND q."arrivedAt" IS NOT NULL
        AND p.id=${ref.p} AND p."linkVersion"=${ref.v}`;
    if (!row) expired();
    if (boardVersion(row.revision, now) === version) return null;
  }
  // A walk-in ticket has no reason to fetch chart data, messages or photo requests.
  return db.$transaction(
    async (tx) => {
      const own = await tx.queueEntry.findFirst({
        where: { id: ref.q, patientId: ref.p, patient: { linkVersion: ref.v } },
        select: lineSelection,
      });
      if (!own?.arrivedAt) expired();
      const settings = await tx.clinicLiveSettings.findUniqueOrThrow({
        where: { id: "clinic" },
        select: {
          revision: true,
          paused: true,
          averageMinutes: true,
          learnedMinutes: true,
        },
      });
      const rows = await tx.queueEntry.findMany({
        where: dayWhere(dayKey, now),
        select: lineSelection,
        take: 501,
      });
      if (rows.length > 500)
        throw new ClinicError(
          503,
          "queue_limit",
          "Ask reception for your place.",
        );
      const entry = lineItem(own);
      if (
        entry.status === "waiting" &&
        entry.dayKey !== dayKey &&
        own.arrivedAt < clinicDayStart(now)
      )
        entry.status = "expired";
      const { revision, ...timing } = settings;
      return {
        role: "patient",
        dayKey,
        serverTime: now.toISOString(),
        revision,
        settings: timing,
        patientQueue: patientQueue(
          queueOrder(rows.map(lineItem)),
          entry,
          timing,
          now,
        ),
      };
    },
    { isolationLevel: "RepeatableRead" },
  );
}
