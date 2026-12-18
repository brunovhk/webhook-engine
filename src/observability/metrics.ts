import { DeliveryStatus } from '../generated/prisma/enums';
import { DeliveryCountsDto } from './dto/responses.dto';

export interface StatusCount {
  status: DeliveryStatus;
  count: number;
}

export interface DeliveryRates {
  deliveries: DeliveryCountsDto;
  successRate: number | null;
  failureRate: number | null;
}

const round = (value: number): number => Math.round(value * 10_000) / 10_000;

export function summarizeDeliveries(
  groups: readonly StatusCount[],
): DeliveryRates {
  const of = (status: DeliveryStatus): number =>
    groups.find((group) => group.status === status)?.count ?? 0;
  const deliveries = {
    total: groups.reduce((sum, { count }) => sum + count, 0),
    succeeded: of('SUCCESS'),
    failed: of('FAILED'),
    deadLettered: of('DEAD_LETTERED'),
    pending: of('PENDING'),
  };

  const finished = deliveries.total - deliveries.pending;
  const successRate =
    finished > 0 ? round(deliveries.succeeded / finished) : null;
  return {
    deliveries,
    successRate,
    failureRate: successRate === null ? null : round(1 - successRate),
  };
}
