-- AlterEnum
ALTER TYPE "SendingTransport" ADD VALUE 'SHARED_SCRIPT';

-- CreateEnum
CREATE TYPE "SendingMethod" AS ENUM ('DIRECT', 'DIRECT_BYO', 'SCRIPT_INDIVIDUAL', 'SCRIPT_SHARED');

-- AlterTable
ALTER TABLE "organization" ADD COLUMN     "allowedSendingMethods" "SendingMethod"[] DEFAULT ARRAY[]::"SendingMethod"[],
ADD COLUMN     "defaultSendingMethod" "SendingMethod";

-- AlterTable
ALTER TABLE "GoogleSendingConnection" ADD COLUMN     "sharedSecretHash" TEXT;

-- CreateTable
CREATE TABLE "SenderLinkToken" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "usedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SenderLinkToken_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "GoogleSendingConnection_sharedSecretHash_key" ON "GoogleSendingConnection"("sharedSecretHash");

-- CreateIndex
CREATE INDEX "SenderLinkToken_userId_idx" ON "SenderLinkToken"("userId");
