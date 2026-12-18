import { Injectable } from '@nestjs/common';
import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';

export const SIGNATURE_TOLERANCE_SECONDS = 300;

export interface SignedHeaders {
  'X-Webhook-Id': string;
  'X-Webhook-Timestamp': string;
  'X-Webhook-Signature': string;
}

export interface VerifyInput {
  payload: string;
  header: string;
  secret: string;
  nowSeconds: number;
  toleranceSeconds?: number;
}

export interface SecretState {
  current: string;
  previous: string | null;
  previousExpiresAt: Date | null;
}

export function generateSigningSecret(): string {
  return `whsec_${randomBytes(32).toString('base64url')}`;
}

/** Secrets that must sign a delivery made at `now`, current one first. */
export function activeSecrets(state: SecretState, now: Date): string[] {
  const { current, previous, previousExpiresAt } = state;
  return previous && previousExpiresAt && previousExpiresAt > now
    ? [current, previous]
    : [current];
}

@Injectable()
export class SignatureService {
  buildHeaders(
    id: string,
    payload: string,
    secrets: readonly string[],
    timestamp: number,
  ): SignedHeaders {
    const signatures = secrets.map(
      (secret) => `v1=${this.hmac(secret, timestamp, payload).toString('hex')}`,
    );

    return {
      'X-Webhook-Id': id,
      'X-Webhook-Timestamp': String(timestamp),
      'X-Webhook-Signature': [`t=${timestamp}`, ...signatures].join(','),
    };
  }

  verify({
    payload,
    header,
    secret,
    nowSeconds,
    toleranceSeconds = SIGNATURE_TOLERANCE_SECONDS,
  }: VerifyInput): boolean {
    const parts = header.split(',');
    const rawTimestamp = parts
      .find((part) => part.startsWith('t='))
      ?.slice('t='.length);
    if (!rawTimestamp || !/^\d+$/.test(rawTimestamp)) {
      return false;
    }

    const timestamp = Number(rawTimestamp);
    if (Math.abs(nowSeconds - timestamp) > toleranceSeconds) {
      return false;
    }

    const expected = this.hmac(secret, timestamp, payload);
    return parts
      .filter((part) => part.startsWith('v1='))
      .some((part) => {
        const candidate = Buffer.from(part.slice('v1='.length), 'hex');
        return (
          candidate.length === expected.length &&
          timingSafeEqual(candidate, expected)
        );
      });
  }

  private hmac(secret: string, timestamp: number, payload: string): Buffer {
    return createHmac('sha256', secret)
      .update(`${timestamp}.${payload}`)
      .digest();
  }
}
