import { Prisma } from '../generated/prisma/client';
import { deriveEventStatus } from './domain/event-status';

// Sibling deliveries queue up on the event row. A result that expires while
// waiting would be sent again, so allow far more than Prisma's 5s default.
export const RECORD_TRANSACTION = { maxWait: 10_000, timeout: 30_000 };

/** Call before changing any delivery of the event, to avoid lost updates. */
export async function lockEvent(
  tx: Prisma.TransactionClient,
  eventId: string,
): Promise<void> {
  await tx.$queryRaw`SELECT id FROM "WebhookEvent" WHERE id = ${eventId}::uuid FOR UPDATE`;
}

export async function refreshEventStatus(
  tx: Prisma.TransactionClient,
  eventId: string,
): Promise<void> {
  const deliveries = await tx.delivery.findMany({
    where: { eventId },
    select: { status: true, attemptCount: true },
  });
  await tx.webhookEvent.update({
    where: { id: eventId },
    data: { status: deriveEventStatus(deliveries) },
  });
}
