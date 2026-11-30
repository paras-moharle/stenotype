CREATE TABLE "ResultDeletionCutoff" (
    "studentId" TEXT NOT NULL,
    "dictationId" TEXT NOT NULL,
    "expiresAt" TIMESTAMPTZ(3) NOT NULL,
    CONSTRAINT "ResultDeletionCutoff_pkey" PRIMARY KEY ("studentId", "dictationId"),
    CONSTRAINT "ResultDeletionCutoff_studentId_fkey" FOREIGN KEY ("studentId") REFERENCES "StudentProfile"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "ResultDeletionCutoff_dictationId_fkey" FOREIGN KEY ("dictationId") REFERENCES "Dictation"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX "ResultDeletionCutoff_expiresAt_idx" ON "ResultDeletionCutoff"("expiresAt");
