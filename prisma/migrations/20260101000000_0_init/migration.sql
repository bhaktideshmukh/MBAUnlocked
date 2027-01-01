-- CreateTable
CREATE TABLE "User" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "passwordHash" TEXT NOT NULL,
    "aiGenerations" INTEGER NOT NULL DEFAULT 0,
    "aiLastResetAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "User_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Transcript" (
    "id" TEXT NOT NULL,
    "collegeId" TEXT NOT NULL,
    "category" TEXT NOT NULL,
    "gradField" TEXT NOT NULL,
    "gender" TEXT NOT NULL,
    "catPercentile" TEXT NOT NULL,
    "workExperience" TEXT NOT NULL DEFAULT 'NA',
    "companyName" TEXT,
    "hasMasters" BOOLEAN NOT NULL DEFAULT false,
    "panelSize" INTEGER NOT NULL,
    "date" TIMESTAMP(3) NOT NULL,
    "verdict" TEXT NOT NULL,
    "anonymous" BOOLEAN NOT NULL DEFAULT false,
    "contactInfo" TEXT,
    "fullText" TEXT,
    "userId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Transcript_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "QuestionAnswer" (
    "id" TEXT NOT NULL,
    "q" TEXT NOT NULL,
    "a" TEXT NOT NULL,
    "transcriptId" TEXT NOT NULL,

    CONSTRAINT "QuestionAnswer_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "IpRateLimit" (
    "ip" TEXT NOT NULL,
    "generations" INTEGER NOT NULL DEFAULT 0,
    "lastResetAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "IpRateLimit_pkey" PRIMARY KEY ("ip")
);

-- CreateTable
CREATE TABLE "AiPredictionCache" (
    "id" TEXT NOT NULL,
    "profileHash" TEXT NOT NULL,
    "collegeId" TEXT NOT NULL,
    "questions" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AiPredictionCache_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "User_email_key" ON "User"("email");

-- CreateIndex
CREATE UNIQUE INDEX "AiPredictionCache_profileHash_key" ON "AiPredictionCache"("profileHash");

-- AddForeignKey
ALTER TABLE "Transcript" ADD CONSTRAINT "Transcript_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "QuestionAnswer" ADD CONSTRAINT "QuestionAnswer_transcriptId_fkey" FOREIGN KEY ("transcriptId") REFERENCES "Transcript"("id") ON DELETE CASCADE ON UPDATE CASCADE;

