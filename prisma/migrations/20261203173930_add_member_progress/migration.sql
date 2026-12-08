-- CreateTable
CREATE TABLE "member_progress" (
    "userId" TEXT NOT NULL PRIMARY KEY,
    "level" INTEGER NOT NULL DEFAULT 0,
    "lastActivityAt" DATETIME,
    "lastEvaluatedAt" DATETIME,
    "dormant" BOOLEAN NOT NULL DEFAULT false,
    "leftAt" DATETIME,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);
