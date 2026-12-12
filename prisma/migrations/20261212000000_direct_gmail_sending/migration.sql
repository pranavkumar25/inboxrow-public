-- CreateEnum
CREATE TYPE "SendingTransport" AS ENUM ('APPS_SCRIPT', 'GMAIL_API');

-- AlterTable
ALTER TABLE "organization" ADD COLUMN     "gmailDirectTrustedAt" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "GoogleSendingConnection" ADD COLUMN     "transport" "SendingTransport" NOT NULL DEFAULT 'APPS_SCRIPT',
ADD COLUMN     "clientSource" TEXT,
ADD COLUMN     "brokenAt" TIMESTAMP(3),
ADD COLUMN     "brokenReason" TEXT,
ADD COLUMN     "gmailHistoryId" TEXT,
ADD COLUMN     "lastSyncAt" TIMESTAMP(3),
ADD COLUMN     "lastSendAt" TIMESTAMP(3),
ADD COLUMN     "dispatchLockedUntil" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "Campaign" ADD COLUMN     "transport" "SendingTransport" NOT NULL DEFAULT 'APPS_SCRIPT';

-- AlterTable
ALTER TABLE "Contact" ADD COLUMN     "sendAttemptKey" TEXT,
ADD COLUMN     "sendAttemptAt" TIMESTAMP(3);

-- CreateIndex
CREATE INDEX "GoogleSendingConnection_transport_idx" ON "GoogleSendingConnection"("transport");

-- CreateIndex
CREATE INDEX "Campaign_transport_status_idx" ON "Campaign"("transport", "status");
