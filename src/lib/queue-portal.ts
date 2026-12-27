import { createHash, randomBytes } from "node:crypto";
import { cookies } from "next/headers";
import { PrismaClient, type QueueAccount } from "@/generated/prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";
import { db } from "./db";
import { normaliseIndianMobile } from "./phone";
import { clinicCommand, lockClinic, type ClinicTx } from "./live-clinic-server";
import {
  ACTIVE_QUEUE,
  ClinicError,
  commandId,
  patientQueue,
} from "./live-clinic";
import {
  dayInfo,
  dayWhere,
  homeKey,
  inviteQueueEnabled,
  limitQueueAccess,
  lineFor,
  lineItem,
  lineSelection,
  logEvent,
  nextNumber,
  randomCode,
} from "./queue-engine";
import {
  boardVersion,
  dayKeys,
  istMinute,
  parseInvite,
  type Connection,
  type MemberBoard,
  type PortalHome,
} from "./queue-model";

const cookieName = "medspace_queue_account";
const digest = (token: string) =>
  createHash("sha256").update(token).digest("hex");
const accountSelection = {
  id: true,
  name: true,
  phone: true,
  publicId: true,
} as const;
type Account = Pick<QueueAccount, keyof typeof accountSelection>;
export const portalEnabled = () =>
  inviteQueueEnabled() &&
  (!process.env.MEDSPACE_QUEUE_PORTAL_URL ||
    process.env.MEDSPACE_QUEUE_PORTAL_URL.replace(/\/$/, "") ===
      process.env.MEDSPACE_SITE_URL?.replace(/\/$/, ""));
export function portalUrl() {
  return (
    (process.env.MEDSPACE_QUEUE_PORTAL_URL?.replace(/\/$/, "") ?? "") +
    "/welcome/queue"
  );
}
export async function openQueueSession(subject: string) {
  if (!portalEnabled() || !subject)
    throw new ClinicError(401, "sign_in", "Sign in to continue.");
  const token = randomBytes(32).toString("hex");
  const life = 60 * 86400;
  const user = await db.queueAccount.upsert({
    where: { subject },
    create: { subject, publicId: "MS" + randomCode() },
    update: {},
  });
  await clearQueueSession();
  await db.queueSession.create({
    data: {
      digest: digest(token),
      accountId: user.id,
      expiresAt: new Date(Date.now() + life * 1000),
    },
  });
  (await cookies()).set(cookieName, token, {
    httpOnly: true,
    path: "/",
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    maxAge: life,
  });
}
export async function clearQueueSession() {
  const jar = await cookies();
  const token = jar.get(cookieName)?.value;
  jar.delete(cookieName);
  jar.delete("medspace_queue_login");
  if (token && /^[0-9a-f]{64}$/.test(token))
    await db.queueSession.deleteMany({ where: { digest: digest(token) } });
}
export async function queueAccount(): Promise<Account | null> {
  if (!portalEnabled()) return null;
  const token = (await cookies()).get(cookieName)?.value;
  if (!token || !/^[0-9a-f]{64}$/.test(token)) return null;
  const row = await db.queueSession.findUnique({
    where: { digest: digest(token) },
    select: { account: { select: accountSelection }, expiresAt: true },
  });
  return row && row.expiresAt > new Date() ? row.account : null;
}
const connectionSelect = {
  clinicKey: true,
  clinicName: true,
  doctorName: true,
} as const;
export function viewFor(account: Pick<Account, "id">) {
  return digest("portal-view:" + account.id).slice(0, 24);
}
export async function portalHome(account: Account): Promise<PortalHome> {
  const clinics = await db.queueConnection.findMany({
    where: { accountId: account.id },
    select: connectionSelect,
    orderBy: { joinedAt: "desc" },
  });
  return {
    name: account.name,
    phone: account.phone,
    publicId: account.publicId,
    clinics,
  };
}

function unknownClinic(): never {
  throw new ClinicError(
    404,
    "invite",
    "Check the clinic code or ask reception for a fresh invite.",
  );
}
// A patient portal may serve several independent installations. Each clinic
// keeps its own users, charts, staff, settings, receipt namespace and lock.
// Clients never supply database URLs or env names. Do not use this resolver
// from a clinic route: staff always use that installation's local DB.
const shared = globalThis as unknown as {
  medspaceQueues?: Map<string, PrismaClient>;
};
const satellitePools = (shared.medspaceQueues ??= new Map<
  string,
  PrismaClient
>());
function clinicDatabase(key: string) {
  if (!/^[A-Z0-9]{4}$/.test(key)) unknownClinic();
  if (key === homeKey()) return db;
  const allowed = JSON.parse(process.env.MEDSPACE_QUEUE_SATELLITES || "{}");
  if (!allowed || !Object.hasOwn(allowed, key)) unknownClinic();
  const env = allowed[key];
  if (typeof env !== "string" || !/^[A-Z][A-Z0-9_]*_URL$/.test(env))
    unknownClinic();
  const url = process.env[env];
  if (
    !url ||
    !/^postgres(?:ql)?:\/\//.test(url) ||
    url === process.env.DATABASE_URL
  )
    unknownClinic();
  let client = satellitePools.get(key);
  if (!client) {
    client = new PrismaClient({
      adapter: new PrismaPg({
        connectionString: url,
        max: 3,
        connectionTimeoutMillis: 6000,
        idleTimeoutMillis: 30000,
      }),
    });
    satellitePools.set(key, client);
  }
  return client;
}
export async function disconnectQueuePools() {
  await Promise.all(
    [...satellitePools.values()].map((client) => client.$disconnect()),
  );
  satellitePools.clear();
}
async function inviteContext(account: Account, raw: unknown) {
  await limitQueueAccess("invite:" + account.id, 30);
  const code = parseInvite(typeof raw === "string" ? raw : "");
  if (!code) unknownClinic();
  const clinicKey = code.slice(0, 4);
  const client = clinicDatabase(clinicKey);
  const secret = code.slice(4);
  const clinic = await client.clinic.findFirst({
    where: { id: "clinic", liveSettings: { inviteCode: secret } },
    select: { doctorName: true, clinicName: true },
  });
  if (!clinic) unknownClinic();
  return { connection: { ...clinic, clinicKey }, client, secret };
}
export async function previewInvite(
  account: Account,
  raw: unknown,
): Promise<Connection> {
  return (await inviteContext(account, raw)).connection;
}
export async function joinClinic(
  account: Account,
  body: Record<string, unknown>,
) {
  const { connection, client, secret } = await inviteContext(
    account,
    body.code,
  );
  const name = typeof body.name === "string" ? body.name.trim() : "";
  const phone =
    typeof body.phone === "string" && /^[+\d ()-]{10,20}$/.test(body.phone)
      ? normaliseIndianMobile(body.phone)
      : null;
  if (
    !account.name &&
    (!name || name.length > 120 || /[\x00-\x1F]/.test(name) || !phone)
  )
    throw new ClinicError(
      400,
      "profile",
      "Enter your name and a valid Indian mobile number.",
    );
  // Set once under an atomic predicate so simultaneous joins cannot fork identity.
  if (!account.name)
    await db.queueAccount.updateMany({
      where: { id: account.id, name: null },
      data: { name, phone },
    });
  const user = await db.queueAccount.findUniqueOrThrow({
    where: { id: account.id },
    select: accountSelection,
  });
  if (!user.name || !user.phone)
    throw new ClinicError(409, "profile", "Check your details and try again.");
  const profile = {
    name: user.name,
    phone: user.phone,
    accountRef: user.id,
    publicId: user.publicId,
  };
  // Both writes are idempotent. Retry repairs an interrupted index update.
  await client.$transaction(async (tx) => {
    await lockClinic(tx);
    const settings = await tx.clinicLiveSettings.findUniqueOrThrow({
      where: { id: "clinic" },
    });
    if (settings.inviteCode !== secret) unknownClinic();
    await tx.queueMember.upsert({
      where: { accountRef: user.id },
      create: profile,
      update: {},
    });
  });
  await db.queueConnection.upsert({
    where: {
      accountId_clinicKey: {
        accountId: user.id,
        clinicKey: connection.clinicKey,
      },
    },
    create: { ...connection, accountId: user.id },
    update: connection,
  });
  return portalHome(user);
}

async function connectionFor(account: Account, key: unknown) {
  if (typeof key !== "string" || !/^[A-Z0-9]{4}$/.test(key)) unknownClinic();
  const connection = await db.queueConnection.findUnique({
    where: { accountId_clinicKey: { accountId: account.id, clinicKey: key } },
    select: connectionSelect,
  });
  if (!connection) unknownClinic();
  return { client: clinicDatabase(key), connection };
}
async function memberFor(tx: ClinicTx, account: Account) {
  const member = await tx.queueMember.findFirst({
    where: { accountRef: account.id, publicId: account.publicId },
    select: { id: true, patientId: true },
  });
  if (!member) unknownClinic();
  return member;
}

export async function memberBoard(
  account: Account,
  key: unknown,
  version?: string,
): Promise<MemberBoard | null> {
  const { client, connection } = await connectionFor(account, key);
  return client.$transaction(
    async (tx) => {
      const now = new Date(),
        keys = dayKeys(now);
      const member = await memberFor(tx, account);
      const settings = await tx.clinicLiveSettings.findUniqueOrThrow({
        where: { id: "clinic" },
      });
      if (version === boardVersion(settings.revision, now)) return null;
      const rows = await tx.queueEntry.findMany({
        where: {
          OR: [
            ...keys.map((day) => dayWhere(day, now)),
            { memberId: member.id, dayKey: { in: keys } },
          ],
        },
        select: lineSelection,
        orderBy: [{ queuedAt: "desc" }, { id: "desc" }],
        take: 1101,
      });
      const clinic = await tx.clinic.findUniqueOrThrow({
        where: { id: "clinic" },
        select: {
          clinicName: true,
          doctorName: true,
          address: true,
          phone: true,
        },
      });
      if (rows.length > 1100)
        throw new ClinicError(
          503,
          "busy",
          "Please ask reception for an update.",
        );
      const active = rows
        .filter((row) => ACTIVE_QUEUE.some((status) => status === row.status))
        .map(lineItem);
      const info = await dayInfo(tx, settings, active, now);
      const days = info.map((day) => {
        const line = lineFor(active, day.dayKey, now);
        const owned = rows.filter(
          (row) => row.memberId === member.id && row.dayKey === day.dayKey,
        );
        const current =
          owned.find((row) =>
            ACTIVE_QUEUE.some((status) => status === row.status),
          ) ?? owned[0];
        if (!current) return { ...day, mine: null };
        const today = day.dayKey === keys[0];
        const future =
          !today ||
          (!current.arrivedAt && istMinute(now) < settings.openMinute);
        const { position, ahead, estimateMinutes, held, arrived } =
          patientQueue(
            line,
            lineItem(current),
            {
              ...settings,
              paused:
                (today && settings.paused) ||
                (day.state === "closed" && !current.arrivedAt),
            },
            now,
          );
        const estimate =
          future && estimateMinutes !== null
            ? settings.openMinute + estimateMinutes
            : null;
        return {
          ...day,
          mine: {
            number: current.number!,
            status: current.status,
            revision: current.revision,
            arrived,
            held,
            position,
            ahead,
            estimateMinutes: future ? null : estimateMinutes,
            expectedMinute:
              estimate !== null && estimate < settings.closeMinute
                ? estimate
                : null,
            canCancel: current.status === "waiting" && !current.arrivedAt,
          },
        };
      });
      return {
        clinic: { ...connection, ...clinic },
        days,
        serverTime: now.toISOString(),
        revision: settings.revision,
      };
    },
    { isolationLevel: "RepeatableRead", timeout: 10000 },
  );
}
// On an unchanged local board this single indexed query replaces a full
// two-day projection. Re-authorize the session, account, portal connection
// and clinic membership, even when the client already has the current data.
export async function unchangedLocalBoard(
  key: string | null,
  version: string | undefined,
  view: string | null,
) {
  if (!version || key !== homeKey() || !view) return false;
  const token = (await cookies()).get(cookieName)?.value;
  if (!token || !/^[0-9a-f]{64}$/.test(token)) return false;
  const now = new Date();
  const [row] = await db.$queryRaw<Array<{ id: string; revision: number }>>`
    SELECT a.id, cfg.revision
    FROM "QueueSession" s JOIN "QueueAccount" a ON a.id=s."accountId"
    JOIN "QueueConnection" c ON c."accountId"=a.id AND c."clinicKey"=${key}
    JOIN "QueueMember" m ON m."accountRef"=a.id AND m."publicId"=a."publicId"
    CROSS JOIN "ClinicLiveSettings" cfg
    WHERE cfg.id='clinic' AND s.digest=${digest(token)} AND s."expiresAt">${now}`;
  return Boolean(
    row && view === viewFor(row) && version === boardVersion(row.revision, now),
  );
}
export async function bookOrCancel(
  account: Account,
  body: Record<string, unknown>,
) {
  const { client } = await connectionFor(account, body.clinicKey);
  const kind =
    body.kind === "book" ? "book" : body.kind === "cancel" ? "cancel" : null;
  if (!kind)
    throw new ClinicError(400, "operation", "Choose a booking action.");
  const dayKey = String(body.dayKey);
  await limitQueueAccess("book:" + account.id, 30);
  return clinicCommand(
    { kind: "member", accountId: account.id },
    commandId(body.commandId),
    kind,
    body,
    async (tx) => {
      const now = new Date();
      if (!dayKeys(now).includes(dayKey))
        throw new ClinicError(409, "day", "Please choose today or tomorrow.");
      const member = await memberFor(tx, account);
      const existing = await tx.queueEntry.findFirst({
        where: {
          memberId: member.id,
          dayKey,
          status: { in: [...ACTIVE_QUEUE] },
        },
      });
      if (kind === "cancel") {
        if (
          !existing ||
          existing.arrivedAt ||
          existing.status !== "waiting" ||
          existing.number !== body.number ||
          existing.revision !== body.revision
        )
          throw new ClinicError(
            409,
            "changed",
            "This booking changed. Check your place or speak to reception.",
          );
        await tx.queueEntry.update({
          where: { id: existing.id },
          data: {
            status: "cancelled",
            seenAt: now,
            revision: { increment: 1 },
          },
        });
        await logEvent(tx, existing.id, "member", "cancel");
        return { cancelled: true };
      }
      if (existing) return { number: existing.number };
      if (
        await tx.queueEntry.findFirst({
          where: { dayKey, memberId: member.id, status: "completed" },
          select: { id: true },
        })
      )
        throw new ClinicError(
          409,
          "completed",
          "For a return visit today, please speak to reception.",
        );
      const number = await nextNumber(tx, dayKey, now, "online");
      const entry = await tx.queueEntry.create({
        data: {
          dayKey,
          memberId: member.id,
          source: "online",
          number,
          arrivedAt: null,
          queuedAt: now,
        },
      });
      await logEvent(tx, entry.id, "member", "book");
      return { number };
    },
    client,
  );
}
