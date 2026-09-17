-- AlterTable
ALTER TABLE "user" ADD COLUMN     "notifyCampaignCompleted" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "notifyCampaignLaunched" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "notifyCampaignProblems" BOOLEAN NOT NULL DEFAULT true;

-- CreateTable
CREATE TABLE "CampaignNotification" (
    "id" TEXT NOT NULL,
    "campaignId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "sentAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CampaignNotification_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "CampaignNotification_campaignId_idx" ON "CampaignNotification"("campaignId");

-- CreateIndex
CREATE UNIQUE INDEX "CampaignNotification_campaignId_kind_key" ON "CampaignNotification"("campaignId", "kind");

-- AddForeignKey
ALTER TABLE "CampaignNotification" ADD CONSTRAINT "CampaignNotification_campaignId_fkey" FOREIGN KEY ("campaignId") REFERENCES "Campaign"("id") ON DELETE CASCADE ON UPDATE CASCADE;

