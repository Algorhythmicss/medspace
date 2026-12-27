import assert from "node:assert/strict";
import { PrismaClient } from "../src/generated/prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";

for (const [url, name] of [
  [process.env.DATABASE_URL, "medspace_invite_test"],
  [process.env.SECOND_CLINIC_URL, "medspace_queue_secondary_test"],
]) {
  const info = new URL(url ?? "http://missing.invalid");
  assert.equal(info.host, "127.0.0.1:5434");
  assert.equal(info.pathname, "/" + name);
}
assert.deepEqual(JSON.parse(process.env.MEDSPACE_QUEUE_SATELLITES ?? "{}"), {
  CITY: "SECOND_CLINIC_URL",
});
assert.equal(process.env.MEDSPACE_QUEUE_KEY ?? "HOME", "HOME");
assert.equal(process.env.MEDSPACE_LIVE_CLINIC_ENABLED, "true");
export const second = new PrismaClient({
  adapter: new PrismaPg({ connectionString: process.env.SECOND_CLINIC_URL! }),
});

export async function reset(client: PrismaClient) {
  const clinic = await client.clinic.findUnique({ where: { id: "clinic" } });
  assert(!clinic || clinic.regNumber === "SYNTHETIC", "Disposable clinic only");
  assert.equal(
    await client.patient.count({
      where: {
        NOT: {
          OR: [
            { name: { startsWith: "SYNTHETIC" } },
            {
              name: {
                in: [
                  "Anaya Sen",
                  "Mira Roy",
                  "Karan Jain",
                  "Vikram Lal",
                  "Mohan Das",
                ],
              },
            },
          ],
        },
      },
    }),
    0,
  );
  await client.queueEntry.deleteMany();
  await client.queueEvent.deleteMany();
  await client.queueMember.deleteMany();
  await client.queueAccount.deleteMany();
  await client.queueLimit.deleteMany();
  await client.liveCommandReceipt.deleteMany();
  await client.clinicQueueDay.deleteMany();
  await client.clinicLiveSettings.deleteMany();
  await client.patient.deleteMany();
  await client.clinic.upsert({
    where: { id: "clinic" },
    create: {
      id: "clinic",
      clinicName: "SYNTHETIC clinic",
      doctorName: "SYNTHETIC doctor",
      regNumber: "SYNTHETIC",
    },
    update: {},
  });
}
