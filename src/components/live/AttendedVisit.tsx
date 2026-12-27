import { db } from "@/lib/db";
import { clinicDay } from "@/lib/live-clinic";
import { inviteQueueEnabled } from "@/lib/queue-engine";
import ConsultationStart from "./ConsultationStart";

export default async function AttendedVisit({
  patientId,
  chart = false,
}: {
  patientId: string;
  chart?: boolean;
}) {
  if (!inviteQueueEnabled()) return null;
  const entry = await db.queueEntry.findFirst({
    where: {
      patientId,
      arrivedAt: { not: null },
      heldAt: null,
      OR: [
        { status: { in: ["called", "in_consultation"] } },
        ...(!chart ? [{ status: "waiting", dayKey: clinicDay() }] : []),
      ],
    },
    orderBy: { startedAt: { sort: "desc", nulls: "last" } },
    select: { id: true, revision: true, status: true, number: true },
  });
  return entry ? <ConsultationStart key={entry.id} entry={entry} /> : null;
}
