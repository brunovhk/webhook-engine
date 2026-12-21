import { lookup } from 'node:dns';
import * as http from 'node:http';
import * as https from 'node:https';
import { isIP, LookupFunction } from 'node:net';

export const RESPONSE_SNIPPET_BYTES = 2048;

export interface SendRequest {
  url: string;
  body: string;
  headers: Record<string, string>;
  timeoutMs: number;
  /** When set, every address actually connected to must pass this check. */
  isAddressAllowed?: (address: string) => boolean;
}

export interface SendResult {
  statusCode?: number;
  responseSnippet?: string;
  error?: string;
  blocked?: boolean;
  /** Null when nothing was sent. */
  latencyMs: number | null;
}

class BlockedAddressError extends Error {
  constructor() {
    super('Target resolves to a non-public address');
  }
}

// Validating inside the socket's own DNS lookup leaves no window for DNS
// rebinding between the check and the connection.
function guardedLookup(
  isAllowed: (address: string) => boolean,
): LookupFunction {
  return (hostname, options, callback) => {
    lookup(hostname, { ...options, all: true }, (error, addresses) => {
      if (error) {
        callback(error, []);
        return;
      }
      const [first] = addresses;
      if (!first || !addresses.every(({ address }) => isAllowed(address))) {
        callback(new BlockedAddressError(), []);
      } else if (options.all) {
        callback(null, addresses);
      } else {
        callback(null, first.address, first.family);
      }
    });
  };
}

/** POSTs a webhook. Never follows redirects and never throws. */
export function sendWebhook({
  url,
  body,
  headers,
  timeoutMs,
  isAddressAllowed,
}: SendRequest): Promise<SendResult> {
  const startedAt = Date.now();
  const elapsed = (): number => Date.now() - startedAt;
  const target = new URL(url);

  // IP literals skip DNS, so they are checked here.
  const host = target.hostname.replace(/^\[|\]$/g, '');
  if (isAddressAllowed && isIP(host) && !isAddressAllowed(host)) {
    return Promise.resolve({
      error: new BlockedAddressError().message,
      blocked: true,
      latencyMs: null,
    });
  }

  return new Promise((resolve) => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    const chunks: Buffer[] = [];
    let size = 0;
    let statusCode: number | undefined;
    let settled = false;

    const finish = (failure?: Error): void => {
      if (settled) {
        return;
      }
      settled = true;
      clearTimeout(timer);
      const latencyMs = elapsed();
      const blocked = failure instanceof BlockedAddressError;

      // Once a status line arrived it is the outcome, even if the body broke.
      if (statusCode !== undefined) {
        const snippet = Buffer.concat(chunks)
          .subarray(0, RESPONSE_SNIPPET_BYTES)
          .toString('utf8')
          // PostgreSQL text columns cannot store NUL.
          .replaceAll('\u0000', '');
        resolve({ statusCode, responseSnippet: snippet, latencyMs });
        return;
      }
      resolve({
        error: controller.signal.aborted
          ? `Timed out after ${timeoutMs}ms`
          : (failure?.message ?? 'Connection closed'),
        blocked,
        latencyMs: blocked ? null : latencyMs,
      });
    };

    const transport = target.protocol === 'https:' ? https : http;
    const request = transport.request(
      target,
      {
        method: 'POST',
        agent: false,
        signal: controller.signal,
        headers: {
          ...headers,
          'Content-Type': 'application/json',
          'Content-Length': String(Buffer.byteLength(body)),
        },
        ...(isAddressAllowed && { lookup: guardedLookup(isAddressAllowed) }),
      },
      (response) => {
        statusCode = response.statusCode;
        response.on('data', (chunk: Buffer) => {
          chunks.push(chunk);
          size += chunk.length;
          if (size >= RESPONSE_SNIPPET_BYTES) {
            finish();
            request.destroy();
          }
        });
        response.on('end', () => finish());
        response.on('error', (error) => finish(error));
      },
    );
    request.on('error', (error) => finish(error));
    request.on('close', () => finish());
    request.end(body);
  });
}
