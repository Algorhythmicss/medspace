import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { second, reset } from "./invite-fixtures";
import { db } from "../src/lib/db";
import {
  clinicDay,
  ClinicError,
  patientQueue,
  type QueueItem,
} from "../src/lib/live-clinic";
import {
  queueMutation,
  liveSnapshot,
  finishQueueVisit,
  lockClinic,
  touchClinic,
} from "../src/lib/live-clinic-server";
import {
  bookOrCancel,
  memberBoard,
  joinClinic,
  previewInvite,
  portalHome,
  disconnectQueuePools,
} from "../src/lib/queue-portal";
import { receptionMatch } from "../src/lib/queue-controls";
import { randomCode, limitQueueAccess } from "../src/lib/queue-engine";
import {
  boardVersion,
  dayKeys,
  dayState,
  DEFAULT_HOURS,
  formatCode,
  learnedPace,
  parseInvite,
} from "../src/lib/queue-model";

const doctor = { kind: "doctor" } as const,
  staff = { kind: "staff" } as const;
let checks = 0;
const pass = (s: string) => {
  checks++;
  console.log("PASS", s);
};
const refused = (run: () => Promise<unknown>, code: string) =>
  assert.rejects(
    run,
    (error: unknown) => error instanceof ClinicError && error.code === code,
  );
const change = (
  kind: string,
  values: Record<string, unknown> = {},
  actor: typeof staff | typeof doctor = staff,
) => queueMutation(actor, { kind, commandId: randomUUID(), ...values });
const snapshot = () => liveSnapshot(staff);
async function settings(kind: string, values: Record<string, unknown> = {}) {
  return change(
    kind,
    { queueRevision: (await snapshot()).revision, ...values },
    doctor,
  );
}
const profile = (id: number) =>
  db.queueAccount.create({
    data: { subject: "synthetic-person-" + id, publicId: "MS" + randomCode() },
  });
type Account = Awaited<ReturnType<typeof profile>>;
const reserve = (
  a: Account,
  dayKey: string,
  clinicKey = "HOME",
  id = randomUUID(),
) => bookOrCancel(a, { kind: "book", dayKey, clinicKey, commandId: id });
async function board(a: Account, key = "HOME") {
  const result = await memberBoard(a, key);
  assert(result);
  return result;
}
async function lineEntry(account: Account) {
  return db.queueEntry.findFirstOrThrow({
    where: {
      member: { accountRef: account.id },
      dayKey: clinicDay(),
      status: { in: ["waiting", "called", "in_consultation"] },
    },
  });
}
async function lookup(publicId: string) {
  return (await db.$transaction((tx) => receptionMatch(tx, { publicId })))
    .match;
}
async function run() {
  const boundary = new Date("2026-12-31T18:29:59.999Z");
  assert.deepEqual(dayKeys(boundary), ["2026-12-31", "2027-01-01"]);
  assert.deepEqual(dayKeys(new Date(+boundary + 1)), [
    "2027-01-01",
    "2027-01-02",
  ]);
  const demoHours = { ...DEFAULT_HOURS, online: true, weekdays: "0123456" };
  assert.equal(
    dayState("2026-12-31", demoHours, false, false, 2, boundary),
    "closed",
  );
  assert.equal(
    dayState("2027-01-01", demoHours, false, true, 2, boundary),
    "later",
  );
  assert.equal(
    dayState("2027-01-01", demoHours, true, false, 2, boundary),
    "closed",
  );
  pass(
    "two dated days flip at IST midnight and respect separate closure and pause",
  );
  const waiting = {
    id: "b",
    status: "waiting",
    arrivedAt: boundary.toISOString(),
  } as QueueItem;
  const last = {
    id: "a",
    status: "in_consultation",
    startedAt: new Date(+boundary - 3600000).toISOString(),
  } as QueueItem;
  const pace = { averageMinutes: 5, paused: false };
  assert.equal(
    patientQueue([last, waiting], waiting, pace, boundary).estimateMinutes,
    10,
  );
  assert.equal(
    patientQueue([last, waiting], waiting, pace, new Date(+boundary + 7200000))
      .estimateMinutes,
    10,
  );
  assert.equal(
    patientQueue([waiting], waiting, pace, boundary).estimateMinutes,
    0,
  );
  assert.equal(
    patientQueue([last, waiting], waiting, { ...pace, paused: true }, boundary)
      .estimateMinutes,
    null,
  );
  pass(
    "elapsed time alone cannot collapse a live 10-minute floor, only confirmed progress can",
  );
  assert.deepEqual(learnedPace(15, [0, 30, 600, 600, 600, 600, 13000, 15000]), {
    sampleCount: 4,
    learnedMinutes: null,
  });
  assert.deepEqual(
    learnedPace(15, Array(20).fill(600).concat([9, 90, 12000, 16000])),
    { sampleCount: 20, learnedMinutes: 10 },
  );
  assert.deepEqual(learnedPace(15, Array(5).fill(420)), {
    sampleCount: 5,
    learnedMinutes: 13,
  });
  pass(
    "pace conservatively blends eligible visits and rejects short, idle and extreme outliers",
  );

  await reset(db);
  await reset(second);
  const [today, tomorrow] = dayKeys();
  const hours = {
    openMinute: 0,
    closeMinute: 1439,
    weekdays: "0123456",
    online: true,
    averageMinutes: 12,
    capacity: 20,
  };
  await refused(() => change("hours", hours), "role");
  await refused(() => settings("hours", { ...hours, closeMinute: 0 }), "hours");
  await settings("hours", hours);
  const invite = (await snapshot()).invite!;
  const code = parseInvite(invite.url);
  assert.equal(formatCode(code), invite.code);
  assert.equal(parseInvite("https://example.invalid/q/not-an-invite"), "");
  const otherSecret = randomCode();
  await second.clinicLiveSettings.create({
    data: { id: "clinic", ...hours, inviteCode: otherSecret },
  });
  const a = await profile(1),
    b = await profile(2),
    c = await profile(3),
    d = await profile(4);
  assert.deepEqual((await portalHome(a)).clinics, []);
  await refused(() => board(a), "invite");
  await refused(() => reserve(a, today), "invite");
  await refused(() => previewInvite(a, "HOME" + randomCode()), "invite");
  await refused(() => previewInvite(a, "CITY" + code.slice(4)), "invite");
  await refused(() => previewInvite(a, "FILE" + otherSecret), "invite");
  await refused(
    () => joinClinic(a, { code, name: " ", phone: "123" }),
    "profile",
  );
  assert.equal((await previewInvite(a, code)).clinicKey, "HOME");
  pass(
    "no catalog, no unaffiliated board, invalid invites and malformed profiles denied",
  );
  const phone = "9876543210";
  async function join(user: Account, n: number, raw = code) {
    return joinClinic(user, { name: "SYNTHETIC guest " + n, phone, code: raw });
  }
  await Promise.all([join(a, 1), join(a, 1)]);
  assert.equal(await db.queueConnection.count(), 1);
  assert.equal(await db.queueMember.count(), 1);
  assert.equal(await db.patient.count(), 0);
  await join(a, 1, "CITY" + otherSecret);
  assert.equal((await portalHome(a)).clinics.length, 2);
  assert.equal(
    (await second.queueMember.findFirstOrThrow()).publicId,
    a.publicId,
  );
  await Promise.all([join(b, 2), join(c, 3), join(d, 4)]);
  await refused(() => board(b, "CITY"), "invite");
  await refused(() => lookup("MS" + randomCode()), "unknown_id");
  await refused(() => lookup(code), "unknown_id");
  await settings("invite");
  await refused(() => previewInvite(a, code), "invite");
  assert.equal((await board(a)).clinic.clinicKey, "HOME");
  pass(
    "one public ID across two databases, explicit joins, duplicate enrollment and rotation without orphaning members",
  );

  const id = randomUUID();
  await Promise.all([
    reserve(a, today, "HOME", id),
    reserve(a, today, "HOME", id),
    reserve(a, today),
  ]);
  await refused(() => reserve(a, tomorrow, "HOME", id), "command_conflict");
  await refused(() => reserve(a, "2025-01-01"), "day");
  const initial = await lineEntry(a);
  assert.equal(initial.arrivedAt, null);
  assert.equal(initial.patientId, null);
  assert.equal(initial.number, 1);
  assert.equal(await db.queueEntry.count(), 1);
  assert.equal(await db.patient.count(), 0);
  await refused(
    () => change("call", { entryId: initial.id, revision: 0 }, doctor),
    "not_here",
  );
  await refused(
    () => change("start", { entryId: initial.id, revision: 0 }, doctor),
    "not_here",
  );
  await refused(
    () =>
      db.$transaction((tx) => receptionMatch(tx, { entryId: "nonexistent" })),
    "stale",
  );
  await assert.rejects(() =>
    db.queueEntry.update({
      where: { id: initial.id },
      data: { status: "called" },
    }),
  );
  pass(
    "online retry allocates one number, no phantom arrival or chart, server and database reject absent calls",
  );
  await reserve(a, tomorrow);
  await reserve(a, today, "CITY");
  const portal = await board(a);
  assert.equal(portal.days[0].mine?.arrived, false);
  assert.equal(portal.days[1].mine?.number, 1);
  assert.equal(portal.days[1].mine?.estimateMinutes, null);
  assert.equal(portal.days[1].mine?.expectedMinute, 0);
  assert.equal((await board(b)).days[0].mine, null);
  assert.equal((await board(a, "CITY")).days[0].mine?.number, 1);
  assert.equal(
    await memberBoard(
      a,
      "HOME",
      boardVersion(portal.revision, new Date(portal.serverTime)),
    ),
    null,
  );
  for (const forbidden of [
    phone,
    a.publicId,
    initial.id,
    "SYNTHETIC guest",
    "memberId",
    "patientId",
    "linkVersion",
    "queuedAt",
    "inviteCode",
    "regNumber",
  ])
    assert(!JSON.stringify(await board(b)).includes(forbidden));
  await refused(
    () =>
      bookOrCancel(b, {
        kind: "cancel",
        clinicKey: "HOME",
        dayKey: today,
        number: 1,
        revision: 0,
        commandId: randomUUID(),
      }),
    "changed",
  );
  pass(
    "both dates, clinic-specific numbers and private revision checks expose only the owner’s ticket and anonymous order",
  );

  const old = await db.patient.create({
    data: { name: "SYNTHETIC existing", phone, fileNumber: 1 },
  });
  await refused(
    () => change("register", { name: "SYNTHETIC same mobile", phone }),
    "booking_exists",
  );
  await refused(
    () => change("check_in", { patientId: old.id }),
    "booking_exists",
  );
  assert.equal(await db.patient.count(), 1);
  pass(
    "manual paths point reception to online reservations before duplicating a person",
  );
  const match = await lookup(formatCode(a.publicId));
  assert.equal(match.candidates.length, 1);
  assert.equal(match.number, 1);
  await refused(
    () =>
      change("admit", {
        publicId: a.publicId,
        confirmation: match.confirmation,
      }),
    "check_record",
  );
  await refused(
    () =>
      change("admit", {
        publicId: a.publicId,
        confirmation: match.confirmation,
        patientId: "wrong",
      }),
    "stale",
  );
  const admit = {
    kind: "admit",
    commandId: randomUUID(),
    publicId: a.publicId,
    confirmation: match.confirmation,
    patientId: old.id,
  };
  await Promise.all([queueMutation(staff, admit), queueMutation(staff, admit)]);
  const arrived = await lineEntry(a);
  assert.equal(arrived.id, initial.id);
  assert.equal(arrived.patientId, old.id);
  assert(arrived.arrivedAt);
  assert.equal((await board(a)).days[0].mine?.arrived, true);
  assert.equal((await board(a)).days[1].mine?.arrived, false);
  assert.equal((await board(a, "CITY")).days[0].mine?.arrived, false);
  assert.equal(await db.patientAccess.count(), 0);
  assert.equal(await db.patient.count(), 1);
  await refused(
    () => change("admit", { ...admit, commandId: randomUUID() }),
    "stale",
  );
  await refused(
    () =>
      bookOrCancel(a, {
        kind: "cancel",
        clinicKey: "HOME",
        dayKey: today,
        number: 1,
        revision: arrived.revision,
        commandId: randomUUID(),
      }),
    "changed",
  );
  await change("check_in", { patientId: old.id });
  assert.equal(
    (await lineEntry(a)).arrivedAt?.toISOString(),
    arrived.arrivedAt.toISOString(),
  );
  pass(
    "explicit matching, replay safety and first arrival preserved without granting care access or checking in tomorrow",
  );

  const qr = await lookup(b.publicId);
  assert(qr.otherLinkedFile);
  assert.equal(qr.candidates.length, 0);
  await refused(
    () =>
      change("admit", { publicId: b.publicId, confirmation: qr.confirmation }),
    "check_record",
  );
  pass(
    "a second account sharing the mobile cannot silently take over a previously linked file",
  );
  await change("admit", {
    publicId: b.publicId,
    confirmation: qr.confirmation,
    confirmDifferentPerson: true,
  });
  await reserve(b, today);
  assert.equal((await lineEntry(b)).number, 2);
  assert.notEqual((await lineEntry(b)).patientId, old.id);
  assert.equal(await db.patient.count(), 2);
  const existingCount = await db.patient.count();
  await settings("hours", { ...hours, capacity: 3 });
  const race = await Promise.allSettled([
    reserve(c, today),
    change("register", { name: "SYNTHETIC last place" }),
  ]);
  assert.equal(race.filter((r) => r.status === "fulfilled").length, 1);
  const failed = race.find((r) => r.status === "rejected");
  assert(failed?.status === "rejected" && failed.reason.code === "queue_full");
  assert.equal((await board(a)).days[0].state, "full");
  assert.equal((await snapshot()).entries?.length, 3);
  const afterLastPlace = await db.patient.count();
  await refused(
    () => change("register", { name: "SYNTHETIC beyond limit" }),
    "queue_full",
  );
  assert.equal(
    await db.patient.count(),
    afterLastPlace,
    "full desk registration rolls back its chart",
  );
  assert.equal((await snapshot()).entries?.length, 3);
  if (race[0].status === "fulfilled")
    assert.equal(await db.patient.count(), existingCount);
  pass(
    "walk-in QR then online booking reuses a number and a concurrent walk-in vs online race cannot oversell the last place",
  );
  await settings("hours", hours);
  await reserve(c, today);
  await reserve(d, tomorrow);
  await settings("close_day", { dayKey: tomorrow, closed: true });
  await refused(() => reserve(b, tomorrow), "closed");
  assert.equal((await board(d)).days[1].mine?.number, 2);
  await settings("close_day", { dayKey: tomorrow, closed: false });
  await bookOrCancel(d, {
    kind: "cancel",
    clinicKey: "HOME",
    dayKey: tomorrow,
    number: 2,
    revision: 0,
    commandId: randomUUID(),
  });
  await reserve(d, tomorrow);
  assert.equal((await board(d)).days[1].mine?.number, 3);
  pass(
    "closed dates retain existing bookings, cancellation is owner-only and old ticket numbers are never recycled",
  );

  const order = await snapshot();
  const before = await lineEntry(c);
  await change("move", {
    entryId: before.id,
    revision: before.revision,
    queueRevision: order.revision,
    position: 1,
    reason: "Patient request",
  });
  assert.equal((await snapshot()).entries?.[0].id, before.id);
  assert.equal((await board(c)).days[0].mine?.number, before.number);
  assert.equal((await board(c)).days[0].mine?.position, 1);
  await refused(
    () =>
      change("move", {
        entryId: before.id,
        revision: before.revision,
        queueRevision: order.revision,
        position: 2,
        reason: "stale",
      }),
    "stale",
  );
  const first = await lineEntry(c),
    rev = (await snapshot()).revision;
  await refused(
    () =>
      change("hold", {
        entryId: first.id,
        revision: first.revision,
        queueRevision: rev,
      }),
    "reason",
  );
  await change("hold", {
    entryId: first.id,
    revision: first.revision,
    queueRevision: rev,
    reason: "Not here yet",
  });
  const held = (await board(c)).days[0].mine;
  assert.equal(held?.held, true);
  assert.equal(held?.estimateMinutes, null);
  assert.equal((await board(a)).days[0].mine?.ahead, 0);
  await change("restore", {
    entryId: first.id,
    revision: first.revision + 1,
    queueRevision: (await snapshot()).revision,
    reason: "Patient returned",
  });
  assert.equal((await board(c)).days[0].mine?.held, false);
  assert.equal(
    await db.queueEvent.count({
      where: { entryId: first.id, kind: { in: ["move", "hold", "restore"] } },
    }),
    3,
  );
  pass(
    "position and number are independent, stale reorders rejected, holds suspend ETA and order changes carry reasons",
  );

  const ar = await lineEntry(a);
  await change("start", { entryId: ar.id, revision: ar.revision }, doctor);
  await db.queueEntry.update({
    where: { id: ar.id },
    data: {
      arrivedAt: new Date(Date.now() - 900000),
      startedAt: new Date(Date.now() - 600000),
    },
  });
  const br = await lineEntry(b);
  await refused(
    () =>
      change(
        "switch",
        {
          entryId: br.id,
          revision: br.revision,
          activeId: ar.id,
          activeRevision: ar.revision,
        },
        doctor,
      ),
    "stale",
  );
  await change(
    "switch",
    {
      entryId: br.id,
      revision: br.revision,
      activeId: ar.id,
      activeRevision: ar.revision + 1,
    },
    doctor,
  );
  const complete = await db.queueEntry.findUniqueOrThrow({
    where: { id: ar.id },
  });
  assert.equal(complete.status, "completed");
  assert(complete.durationSeconds! >= 600 && complete.durationSeconds! < 610);
  assert.equal((await lineEntry(b)).status, "in_consultation");
  assert.equal((await board(a)).days[1].mine?.status, "waiting");
  assert.equal(
    (await snapshot()).entries?.filter((e) => e.status === "in_consultation")
      .length,
    1,
  );
  pass(
    "confirmed switch closes one timed attended visit, starts the next and leaves future visits intact",
  );

  await db.queueEntry.update({
    where: { id: br.id },
    data: {
      arrivedAt: new Date(Date.now() - 900000),
      startedAt: new Date(Date.now() - 600000),
    },
  });
  await change("settings", { paused: true }, doctor);
  assert.equal((await board(c)).days[0].mine?.estimateMinutes, null);
  await change("settings", { paused: false }, doctor);
  await db.$transaction(async (tx) => {
    await lockClinic(tx);
    await finishQueueVisit(tx, br.patientId!);
    await touchClinic(tx);
  });
  assert.equal(
    (await db.queueEntry.findUniqueOrThrow({ where: { id: br.id } }))
      .durationSeconds,
    null,
  );
  assert.equal((await liveSnapshot(doctor)).settings.sampleCount, 1);
  pass("pause invalidates timing even if later resumed before saving");
  await limitQueueAccess("synthetic-limit", 1);
  await refused(() => limitQueueAccess("synthetic-limit", 1), "rate_limit");
  pass(
    "repeated ID and invite probes are bounded independently of failed queue transactions",
  );
  // Exercise a whole small clinic day. Ninety attempts across 30 people
  // must allocate the same 30 tickets. Serving order may differ from ticket order.
  await reset(db);
  await settings("hours", { ...hours, capacity: 30 });
  const batchInvite = (await snapshot()).invite!.code;
  const people = await Promise.all(
    Array.from({ length: 30 }, (_, i) => profile(10 + i)),
  );
  await Promise.all(people.map((person, i) => join(person, i, batchInvite)));
  await Promise.all(
    people.flatMap((person) => [
      reserve(person, today),
      reserve(person, today),
      reserve(person, today),
    ]),
  );
  const day = await snapshot();
  assert.equal(day.entries?.length, 30);
  assert.deepEqual(
    day.entries?.map((e) => e.number),
    Array.from({ length: 30 }, (_, i) => i + 1),
  );
  const views = await Promise.all(people.map((person) => board(person)));
  assert.equal(new Set(views.map((v) => v.days[0].mine?.number)).size, 30);
  assert.equal(new Set(views.map((v) => v.days[0].mine?.position)).size, 30);
  assert(
    views.every((v) => v.days[0].state === "full" && v.days[0].arrived === 0),
  );
  pass(
    "30 concurrent patients, 90 reserve attempts and 30 independent views converge on 30 distinct places",
  );

  const durations = [8, 8, 9, 7, 8, 8, 8, 8, 8, 8, 100, 0.25, 360];
  for (const [index, mins] of durations.entries()) {
    const user = people[index];
    const match = await lookup(user.publicId);
    await change("admit", {
      publicId: user.publicId,
      confirmation: match.confirmation,
      confirmDifferentPerson: true,
    });
    const entry = await lineEntry(user);
    await change(
      "start",
      { entryId: entry.id, revision: entry.revision },
      doctor,
    );
    await db.queueEntry.update({
      where: { id: entry.id },
      data: {
        arrivedAt: new Date(Date.now() - (mins + 10) * 60000),
        startedAt: new Date(Date.now() - mins * 60000),
      },
    });
    await db.$transaction(async (tx) => {
      await lockClinic(tx);
      await finishQueueVisit(tx, entry.patientId!);
      await touchClinic(tx);
    });
  }
  const trained = await liveSnapshot(doctor);
  assert.equal(trained.settings.averageMinutes, 12);
  assert.equal(trained.settings.sampleCount, 10);
  assert(
    trained.settings.learnedMinutes &&
      trained.settings.learnedMinutes >= 10 &&
      trained.settings.learnedMinutes <= 11,
  );
  const finalLine = (await snapshot()).entries!;
  const tailEntry = await db.queueEntry.findUniqueOrThrow({
    where: { id: finalLine.at(-1)!.id },
    include: { member: true },
  });
  const owner = people.find((p) => p.id === tailEntry.member!.accountRef)!;
  const wait = (await board(owner)).days[0].mine!;
  assert.equal(
    wait.estimateMinutes,
    Math.ceil(
      (wait.ahead! *
        (trained.settings.learnedMinutes +
          Math.ceil(trained.settings.learnedMinutes / 2))) /
        5,
    ) * 5,
  );
  pass(
    "13 synthetic visits change the displayed ETA using 10 suitable samples, excluding long interruptions and stale or tiny visits",
  );
  console.log("ALL PASS", checks, "invite queue checks");
}
run()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await Promise.all([
      db.$disconnect(),
      second.$disconnect(),
      disconnectQueuePools(),
    ]);
  });
