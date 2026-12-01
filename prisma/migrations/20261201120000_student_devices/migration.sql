BEGIN;

ALTER TABLE "StudentProfile" ADD COLUMN "deviceLimit" INTEGER NOT NULL DEFAULT 2;
ALTER TABLE "StudentProfile" ADD CONSTRAINT "StudentProfile_deviceLimit_bounds"
  CHECK ("deviceLimit" BETWEEN 1 AND 10);

CREATE TABLE "StudentDevice" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "userId" TEXT NOT NULL REFERENCES "user"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "digest" TEXT NOT NULL CHECK ("digest" ~ '^[0-9a-f]{64}$'),
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "lastUsedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE UNIQUE INDEX "StudentDevice_userId_digest_key" ON "StudentDevice"("userId", "digest");

ALTER TABLE "session" ADD COLUMN "deviceDigest" TEXT;
ALTER TABLE "session" ADD CONSTRAINT "session_userId_deviceDigest_fkey"
  FOREIGN KEY ("userId", "deviceDigest") REFERENCES "StudentDevice"("userId", "digest")
  ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "LoginAttempt" ADD COLUMN "deviceId" TEXT;

COMMIT;
