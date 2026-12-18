export type DeliveryOutcome = 'success' | 'retry' | 'fail';

export interface DeliveryResponse {
  /** Absent when no HTTP response was received (timeout, network error). */
  statusCode?: number;
  /** The target was refused by the URL policy; retrying cannot help. */
  blocked?: boolean;
}

export function classifyResponse({
  statusCode,
  blocked,
}: DeliveryResponse): DeliveryOutcome {
  if (blocked) {
    return 'fail';
  }
  if (statusCode === undefined) {
    return 'retry';
  }
  if (statusCode >= 200 && statusCode < 300) {
    return 'success';
  }
  return statusCode === 408 || statusCode === 429 || statusCode >= 500
    ? 'retry'
    : 'fail';
}
