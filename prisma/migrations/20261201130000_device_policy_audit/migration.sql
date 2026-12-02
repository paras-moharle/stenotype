BEGIN;

-- NULL represents an explicit unlimited policy. The default and the
-- existing bounds for finite limits remain in effect.
ALTER TABLE "StudentProfile" ALTER COLUMN "deviceLimit" DROP NOT NULL;

ALTER TABLE "StudentDevice"
  ADD COLUMN "browser" TEXT,
  ADD COLUMN "operatingSystem" TEXT;

ALTER TABLE "LoginAttempt"
  ADD COLUMN "actorId" TEXT,
  ADD COLUMN "details" TEXT,
  ADD COLUMN "deviceSwitched" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "sessionReplaced" BOOLEAN NOT NULL DEFAULT false;

COMMIT;
