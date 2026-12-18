import { DeliveryStatus, EventStatus } from '../../generated/prisma/enums';

export interface DeliveryState {
  status: DeliveryStatus;
  attemptCount: number;
}

export function deriveEventStatus(
  deliveries: readonly DeliveryState[],
): EventStatus {
  const pending = deliveries.filter(({ status }) => status === 'PENDING');
  if (pending.length > 0) {
    const untouched =
      pending.length === deliveries.length &&
      pending.every(({ attemptCount }) => attemptCount === 0);
    return untouched ? 'PENDING' : 'PROCESSING';
  }

  const succeeded = deliveries.filter(({ status }) => status === 'SUCCESS');
  if (succeeded.length === deliveries.length) {
    return 'DELIVERED';
  }
  return succeeded.length > 0 ? 'PARTIALLY_FAILED' : 'FAILED';
}
