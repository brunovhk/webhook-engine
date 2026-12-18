-- DropIndex
DROP INDEX "WebhookEndpoint_tenantId_isActive_idx";

-- AlterTable
ALTER TABLE "WebhookEndpoint" ADD COLUMN     "deletedAt" TIMESTAMP(3);

-- CreateIndex
CREATE INDEX "WebhookEndpoint_tenantId_deletedAt_isActive_idx" ON "WebhookEndpoint"("tenantId", "deletedAt", "isActive");
