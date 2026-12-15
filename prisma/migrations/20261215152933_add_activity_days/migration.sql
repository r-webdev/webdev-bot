-- CreateTable
CREATE TABLE "activity_days" (
    "userId" TEXT NOT NULL,
    "date" TEXT NOT NULL,

    PRIMARY KEY ("userId", "date")
);
