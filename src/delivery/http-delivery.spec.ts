import { createServer, Server } from 'node:http';
import { AddressInfo } from 'node:net';
import { isPublicAddress } from '../endpoints/url-policy';
import { RESPONSE_SNIPPET_BYTES, sendWebhook } from './http-delivery';

describe('sendWebhook', () => {
  let server: Server;
  let baseUrl: string;
  let hits = 0;

  beforeAll(async () => {
    server = createServer((request, response) => {
      hits += 1;
      if (request.url === '/slow') {
        return;
      }
      if (request.url === '/redirect') {
        response.writeHead(302, { Location: '/ok' }).end();
      } else if (request.url === '/large') {
        response.end('x'.repeat(10_000));
      } else if (request.url === '/nul') {
        response.end('a\u0000b');
      } else {
        response.end('received');
      }
    });
    await new Promise<void>((resolve) => server.listen(0, resolve));
    baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });

  afterAll(() => {
    server.closeAllConnections();
    server.close();
  });

  const send = (
    url: string,
    isAddressAllowed?: (address: string) => boolean,
  ): ReturnType<typeof sendWebhook> =>
    sendWebhook({
      url,
      body: '{}',
      headers: {},
      timeoutMs: 300,
      isAddressAllowed,
    });

  it('returns the status and body', async () => {
    await expect(send(`${baseUrl}/ok`)).resolves.toMatchObject({
      statusCode: 200,
      responseSnippet: 'received',
    });
  });

  it('truncates large responses and strips NUL characters', async () => {
    const large = await send(`${baseUrl}/large`);
    expect(large.responseSnippet).toHaveLength(RESPONSE_SNIPPET_BYTES);

    const nul = await send(`${baseUrl}/nul`);
    expect(nul.responseSnippet).toBe('ab');
  });

  it('does not follow redirects', async () => {
    const before = hits;

    await expect(send(`${baseUrl}/redirect`)).resolves.toMatchObject({
      statusCode: 302,
    });
    expect(hits).toBe(before + 1);
  });

  it('times out', async () => {
    await expect(send(`${baseUrl}/slow`)).resolves.toMatchObject({
      error: 'Timed out after 300ms',
      blocked: false,
    });
  });

  it('reports network errors', async () => {
    // A port that was just released has nothing listening on it.
    const closed = createServer();
    await new Promise<void>((resolve) => closed.listen(0, resolve));
    const { port } = closed.address() as AddressInfo;
    await new Promise((resolve) => closed.close(resolve));

    const result = await send(`http://127.0.0.1:${port}`);

    expect(result.statusCode).toBeUndefined();
    expect(result.error).toContain('ECONNREFUSED');
  });

  it('reports a host that cannot be resolved without sending anything', async () => {
    const result = await send('http://webhook-engine.invalid/in', () => true);

    expect(result.statusCode).toBeUndefined();
    expect(result.error).toBeDefined();
  });

  it.each(['127.0.0.1', 'localhost'])(
    'delivers to %s when every resolved address is allowed',
    async (host) => {
      const checked: string[] = [];
      const allow = (address: string): boolean => {
        checked.push(address);
        return true;
      };

      await expect(
        send(baseUrl.replace('127.0.0.1', host), allow),
      ).resolves.toMatchObject({ statusCode: 200 });
      expect(checked).toContain('127.0.0.1');
    },
  );

  it.each(['127.0.0.1', 'localhost'])(
    'never connects to the private host %s',
    async (host) => {
      const before = hits;
      const url = baseUrl.replace('127.0.0.1', host);

      await expect(send(url, isPublicAddress)).resolves.toMatchObject({
        blocked: true,
        latencyMs: null,
      });
      expect(hits).toBe(before);
    },
  );
});
