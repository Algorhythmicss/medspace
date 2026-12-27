import { createHash } from "node:crypto";
import type { Prisma } from "@/generated/prisma/client";
import { cleanCode, dayKeys, type ReceptionMatch } from "./queue-model";
import {
  clinicDay,
  ClinicError,
  isDoctorSlot,
  queueOrder,
  recordId,
} from "./live-clinic";
import {
  dayWhere,
  lineItem,
  lineSelection,
  logEvent,
  randomCode,
  refreshPace,
} from "./queue-engine";

type Tx = Prisma.TransactionClient;
type Fields = Record<string, unknown>;
type Role = "doctor" | "staff";
function changed(): never {
  throw new ClinicError(
    409,
    "stale",
    "The queue changed. Review the updated list before trying again.",
  );
}
function reason(body: Fields) {
  const why = typeof body.reason === "string" ? body.reason.trim() : "";
  if (!why || why.length > 120)
    throw new ClinicError(400, "reason", "Choose why the order is changing.");
  return why;
}

// Only the clinic which received the invitation can look up a member.
// An expected booking can also be found by its desk-only entry ID.
export async function receptionMatch(tx: Tx, body: Fields, now = new Date()) {
  let memberId: string | undefined;
  if (body.entryId) {
    const entry = await tx.queueEntry.findFirst({
      where: {
        id: recordId(body.entryId),
        dayKey: clinicDay(now),
        status: "waiting",
        source: "online",
      },
      select: { memberId: true },
    });
    if (!entry?.memberId) changed();
    memberId = entry.memberId;
  }
  const publicId = cleanCode(
    typeof body.publicId === "string" ? body.publicId : "",
  );
  const member = await tx.queueMember.findUnique({
    where: memberId ? { id: memberId } : { publicId },
    select: {
      id: true,
      phone: true,
      name: true,
      patientId: true,
      patient: {
        select: { id: true, name: true, fileNumber: true, ageYears: true },
      },
    },
  });
  if (!member)
    throw new ClinicError(
      404,
      "unknown_id",
      "ID not recognised here. Check the code or ask the patient to join with this clinic’s invite.",
    );
  const entry = await tx.queueEntry.findFirst({
    where: { memberId: member.id, ...dayWhere(clinicDay(now), now) },
    select: { id: true, number: true, arrivedAt: true, revision: true },
  });
  const candidates = await (member.patient
    ? [member.patient]
    : tx.patient.findMany({
        where: { phone: member.phone, queueMember: null },
        select: { id: true, name: true, fileNumber: true, ageYears: true },
        orderBy: { fileNumber: "asc" },
        take: 12,
      }));
  const otherLinkedFile =
    !member.patientId &&
    Boolean(
      await tx.patient.findFirst({
        where: { phone: member.phone, queueMember: { isNot: null } },
        select: { id: true },
      }),
    );
  const confirmation = createHash("sha256")
    .update(
      JSON.stringify([
        clinicDay(now),
        member,
        entry,
        candidates,
        otherLinkedFile,
      ]),
    )
    .digest("hex");
  const match: ReceptionMatch = {
    name: member.name,
    phone: member.phone,
    verified: Boolean(member.patientId),
    otherLinkedFile,
    candidates,
    number: entry?.number ?? null,
    arrived: Boolean(entry?.arrivedAt),
    confirmation,
  };
  return { member, match };
}

export async function receptionCheckIn(
  tx: Tx,
  role: Role,
  body: Fields,
  checkIn: (
    tx: Tx,
    patientId: string,
  ) => Promise<{ id: string; number: number | null }>,
) {
  const now = new Date();
  const { member, match } = await receptionMatch(tx, body, now);
  if (body.confirmation !== match.confirmation) changed();
  let patientId = member.patientId;
  if (!patientId) {
    if (body.patientId) {
      const chosen = match.candidates.find((p) => p.id === body.patientId);
      if (!chosen) changed();
      patientId = chosen.id;
    } else {
      if (
        body.confirmDifferentPerson !== true &&
        (match.candidates.length || match.otherLinkedFile)
      )
        throw new ClinicError(
          409,
          "check_record",
          "Confirm the correct file or choose a different person.",
        );
      const max = await tx.patient.aggregate({ _max: { fileNumber: true } });
      const created = await tx.patient.create({
        data: {
          name: member.name,
          phone: member.phone,
          fileNumber: (max._max.fileNumber ?? 0) + 1,
        },
      });
      patientId = created.id;
    }
    await tx.queueMember.update({
      where: { id: member.id },
      data: { patientId },
    });
    // Reception may have already admitted this person manually. Keep one
    // physical visit, its vitals and first arrival time, even in this race.
    const manual = await tx.queueEntry.findFirst({
      where: { patientId, ...dayWhere(clinicDay(now), now) },
    });
    if (manual && match.number !== null && manual.memberId !== member.id) {
      if (isDoctorSlot(manual.status))
        throw new ClinicError(
          409,
          "already_called",
          "This file is with the doctor. Resolve its open visit before linking.",
        );
      const reserved = await tx.queueEntry.findFirstOrThrow({
        where: {
          memberId: member.id,
          status: "waiting",
          dayKey: clinicDay(now),
        },
      });
      await tx.queueEntry.update({
        where: { id: manual.id },
        data: { status: "cancelled", seenAt: now, revision: { increment: 1 } },
      });
      await logEvent(tx, manual.id, role, "duplicate", "Matched at reception");
      const { bpSys, bpDia, pulse, tempF, weight, note, arrivedAt } = manual;
      await tx.queueEntry.update({
        where: { id: reserved.id },
        data: {
          patientId,
          bpSys,
          bpDia,
          pulse,
          tempF,
          weight,
          note,
          arrivedAt,
          revision: { increment: 1 },
        },
      });
    }
  }
  const entry = await checkIn(tx, patientId);
  if (!match.arrived) await logEvent(tx, entry.id, role, "arrived");
  return { entryId: entry.id, patientId, number: entry.number };
}

export async function queueControl(
  tx: Tx,
  role: Role,
  kind: string,
  body: Fields,
) {
  const settings = await tx.clinicLiveSettings.findUniqueOrThrow({
    where: { id: "clinic" },
  });
  const now = new Date();
  if (body.queueRevision !== settings.revision) changed();
  if (["invite", "hours", "close_day"].includes(kind)) {
    if (role !== "doctor")
      throw new ClinicError(
        403,
        "role",
        "Only the doctor can change clinic settings.",
      );
    if (kind === "invite") {
      await tx.clinicLiveSettings.update({
        where: { id: "clinic" },
        data: { inviteCode: randomCode() },
      });
    } else if (kind === "close_day") {
      const dayKey = String(body.dayKey);
      if (!dayKeys(now).includes(dayKey) || typeof body.closed !== "boolean")
        changed();
      const closed = body.closed;
      await tx.clinicQueueDay.upsert({
        where: { dayKey },
        create: { dayKey, closed },
        update: { closed },
      });
    } else {
      const {
        openMinute,
        closeMinute,
        weekdays,
        capacity,
        online,
        averageMinutes,
      } = body;
      if (
        !Number.isInteger(openMinute) ||
        !Number.isInteger(closeMinute) ||
        Number(openMinute) < 0 ||
        Number(closeMinute) > 1439 ||
        Number(closeMinute) <= Number(openMinute) ||
        typeof weekdays !== "string" ||
        !/^[0-6]{1,7}$/.test(weekdays) ||
        new Set(weekdays).size !== weekdays.length ||
        !Number.isInteger(capacity) ||
        Number(capacity) < 1 ||
        Number(capacity) > 500 ||
        !Number.isInteger(averageMinutes) ||
        Number(averageMinutes) < 1 ||
        Number(averageMinutes) > 240 ||
        typeof online !== "boolean"
      )
        throw new ClinicError(
          400,
          "hours",
          "Check operating days, hours, capacity and consultation time.",
        );
      await tx.clinicLiveSettings.update({
        where: { id: "clinic" },
        data: {
          openMinute: Number(openMinute),
          closeMinute: Number(closeMinute),
          weekdays,
          capacity: Number(capacity),
          online,
          averageMinutes: Number(averageMinutes),
          inviteCode: settings.inviteCode ?? randomCode(),
        },
      });
      await refreshPace(tx);
    }
    return { saved: true };
  }
  const why = reason(body);
  const entry = await tx.queueEntry.findUnique({
    where: { id: recordId(body.entryId) },
  });
  if (
    !entry ||
    entry.status !== "waiting" ||
    entry.revision !== body.revision ||
    !dayKeys(now).includes(entry.dayKey ?? "")
  )
    changed();
  const day = entry.dayKey!;
  if (kind === "hold" || kind === "restore") {
    if ((kind === "hold") === Boolean(entry.heldAt) || day !== clinicDay(now))
      changed();
    const hold = kind === "hold";
    await tx.queueEntry.update({
      where: { id: entry.id },
      data: {
        heldAt: hold ? now : null,
        revision: { increment: 1 },
        ...(!hold ? { sortOrder: null, queuedAt: now } : {}),
      },
    });
    await logEvent(tx, entry.id, role, kind, why);
    return { saved: true };
  }
  if (kind !== "move" || entry.heldAt) changed();
  const raw = await tx.queueEntry.findMany({
    where: dayWhere(day, now),
    select: lineSelection,
  });
  const waiting = queueOrder(raw.map(lineItem)).filter(
    (e) => e.status === "waiting" && !e.heldAt,
  );
  const from = waiting.findIndex((e) => e.id === entry.id),
    to = Number(body.position) - 1;
  if (from < 0 || !Number.isInteger(to) || to < 0 || to >= waiting.length)
    changed();
  if (from !== to) {
    waiting.splice(to, 0, ...waiting.splice(from, 1));
    // Assign ranks in one statement. Preserve the ticket and real timestamps.
    const ids = waiting.map((e) => e.id);
    await tx.$executeRaw`UPDATE "QueueEntry" AS q SET "sortOrder"=p.rank::integer,
      "revision"=q."revision"+1 FROM unnest(${ids}::text[]) WITH ORDINALITY AS p(id,rank)
      WHERE q.id=p.id AND q."sortOrder" IS DISTINCT FROM p.rank::integer`;
    await logEvent(tx, entry.id, role, kind, why, from + 1, to + 1);
  }
  return { saved: true };
}
