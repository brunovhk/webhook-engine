-- AlterTable
ALTER TABLE "Delivery" ADD COLUMN     "retryBase" INTEGER NOT NULL DEFAULT 0;

-- CreateIndex
CREATE INDEX "DeliveryAttempt_createdAt_idx" ON "DeliveryAttempt"("createdAt");
