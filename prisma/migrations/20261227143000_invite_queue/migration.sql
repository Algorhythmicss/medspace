BEGIN;

CREATE TABLE "QueueAccount" (
  "id" TEXT PRIMARY KEY,
  "subject" TEXT NOT NULL UNIQUE,
  "publicId" TEXT NOT NULL UNIQUE CHECK ("publicId" ~ '^MS[A-Z0-9]{12}$'),
  "name" TEXT,
  "phone" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CHECK (("name" IS NULL) = ("phone" IS NULL))
);
CREATE TABLE "QueueSession" (
  "digest" TEXT PRIMARY KEY CHECK (char_length("digest")=64),
  "accountId" TEXT NOT NULL REFERENCES "QueueAccount"("id") ON DELETE CASCADE,
  "expiresAt" TIMESTAMP(3) NOT NULL
);
CREATE INDEX "QueueSession_accountId_idx" ON "QueueSession"("accountId");
CREATE INDEX "QueueSession_expiresAt_idx" ON "QueueSession"("expiresAt");
CREATE TABLE "QueueConnection" (
  "accountId" TEXT NOT NULL REFERENCES "QueueAccount"("id") ON DELETE CASCADE,
  "clinicKey" TEXT NOT NULL CHECK ("clinicKey" ~ '^[A-Z0-9]{4}$'),
  "clinicName" TEXT NOT NULL,
  "doctorName" TEXT NOT NULL,
  "joinedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY ("accountId", "clinicKey")
);

CREATE TABLE "QueueMember" (
  "id" TEXT PRIMARY KEY,
  "accountRef" TEXT NOT NULL UNIQUE,
  "publicId" TEXT NOT NULL UNIQUE CHECK ("publicId" ~ '^MS[A-Z0-9]{12}$'),
  "name" TEXT NOT NULL CHECK (char_length("name") BETWEEN 1 AND 120),
  "phone" TEXT NOT NULL,
  "joinedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "patientId" TEXT UNIQUE REFERENCES "Patient"("id") ON DELETE SET NULL
);
CREATE TABLE "QueueEvent" (
  "id" TEXT PRIMARY KEY,
  "entryId" TEXT NOT NULL,
  "actor" TEXT NOT NULL CHECK ("actor" IN ('doctor','staff','member')),
  "kind" TEXT NOT NULL,
  "reason" TEXT CHECK (char_length("reason") BETWEEN 1 AND 120),
  "fromPosition" INTEGER,
  "toPosition" INTEGER,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX "QueueEvent_entryId_createdAt_idx" ON "QueueEvent"("entryId", "createdAt");
CREATE TABLE "QueueLimit" (
  "key" TEXT PRIMARY KEY,
  "attempts" INTEGER NOT NULL CHECK ("attempts" > 0),
  "resetAt" TIMESTAMP(3) NOT NULL
);
CREATE INDEX "QueueLimit_resetAt_idx" ON "QueueLimit"("resetAt");

ALTER TABLE "QueueEntry"
  ALTER COLUMN "patientId" DROP NOT NULL,
  ALTER COLUMN "arrivedAt" DROP NOT NULL,
  ADD COLUMN "memberId" TEXT REFERENCES "QueueMember"("id") ON DELETE RESTRICT,
  ADD COLUMN "source" TEXT NOT NULL DEFAULT 'desk' CHECK ("source" IN ('desk','online')),
  ADD COLUMN "heldAt" TIMESTAMP(3),
  ADD COLUMN "sortOrder" INTEGER,
  ADD COLUMN "timingInvalid" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "durationSeconds" INTEGER CHECK ("durationSeconds" BETWEEN 60 AND 14400),
  ADD CONSTRAINT "QueueEntry_presence" CHECK (
    ("arrivedAt" IS NOT NULL AND "patientId" IS NOT NULL)
    OR ("arrivedAt" IS NULL AND "memberId" IS NOT NULL AND "source"='online'
      AND "dayKey" IS NOT NULL AND "number" IS NOT NULL AND "status" IN ('waiting','cancelled','expired'))
  ),
  ADD CONSTRAINT "QueueEntry_held" CHECK ("heldAt" IS NULL OR "status" IN ('waiting','cancelled','expired'));
CREATE UNIQUE INDEX "QueueEntry_live_member_unique" ON "QueueEntry"("memberId","dayKey")
  WHERE "memberId" IS NOT NULL AND "status" IN ('waiting','called','in_consultation');
CREATE INDEX "QueueEntry_memberId_dayKey_idx" ON "QueueEntry"("memberId","dayKey");
CREATE INDEX "QueueEntry_status_seenAt_idx" ON "QueueEntry"("status","seenAt");
ALTER TABLE "ClinicLiveSettings"
  ADD COLUMN "inviteCode" TEXT CHECK ("inviteCode" ~ '^[A-Z0-9]{12}$'),
  ADD COLUMN "openMinute" INTEGER NOT NULL DEFAULT 540,
  ADD COLUMN "closeMinute" INTEGER NOT NULL DEFAULT 1080,
  ADD COLUMN "weekdays" TEXT NOT NULL DEFAULT '123456' CHECK ("weekdays" ~ '^[0-6]{1,7}$'),
  ADD COLUMN "capacity" INTEGER NOT NULL DEFAULT 40 CHECK ("capacity" BETWEEN 1 AND 500),
  ADD COLUMN "online" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "learnedMinutes" INTEGER CHECK ("learnedMinutes" BETWEEN 1 AND 240),
  ADD COLUMN "sampleCount" INTEGER NOT NULL DEFAULT 0 CHECK ("sampleCount" BETWEEN 0 AND 60),
  ADD CONSTRAINT "ClinicLiveSettings_hours" CHECK ("openMinute" >= 0 AND "closeMinute" <= 1439 AND "closeMinute" > "openMinute");
ALTER TABLE "ClinicQueueDay" ADD COLUMN "closed" BOOLEAN NOT NULL DEFAULT false;

DO $$ DECLARE table_name TEXT; BEGIN
  FOREACH table_name IN ARRAY ARRAY['QueueAccount','QueueSession','QueueConnection','QueueMember','QueueEvent','QueueLimit'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', table_name);
    EXECUTE format('REVOKE ALL ON TABLE %I FROM PUBLIC', table_name);
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname='anon') THEN EXECUTE format('REVOKE ALL ON TABLE %I FROM anon', table_name); END IF;
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname='authenticated') THEN EXECUTE format('REVOKE ALL ON TABLE %I FROM authenticated', table_name); END IF;
  END LOOP;
END $$;
COMMIT;
