-- Server-side slicing through Bambuddy: one row per model a member sends to be sliced.
CREATE TYPE "SliceJobStatus" AS ENUM ('UPLOADING', 'SLICING', 'FINISHING', 'DONE', 'FAILED');

CREATE TABLE "SliceJob" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "status" "SliceJobStatus" NOT NULL DEFAULT 'UPLOADING',
    "sourceName" TEXT NOT NULL,
    "projectName" TEXT NOT NULL,
    "pipelineId" INTEGER NOT NULL,
    "pipelineName" TEXT NOT NULL,
    "progress" INTEGER,
    "stage" TEXT,
    "error" TEXT,
    "bambuddyFileId" INTEGER,
    "bambuddySliceJobId" INTEGER,
    "bambuddySlicedFileId" INTEGER,
    "archiveId" INTEGER,
    "printTimeSeconds" INTEGER,
    "filamentGrams" DOUBLE PRECISION,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SliceJob_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "SliceJob_userId_createdAt_idx" ON "SliceJob"("userId", "createdAt");

ALTER TABLE "SliceJob" ADD CONSTRAINT "SliceJob_userId_fkey" FOREIGN KEY ("userId") REFERENCES "user"("id") ON DELETE CASCADE ON UPDATE CASCADE;
