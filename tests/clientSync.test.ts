import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  probeBackendHealthWithRetry,
  resolveSameOriginApiUrl,
} from '../src/api/client.ts';

describe('Client same-origin sync hardening', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('resolves API paths cleanly at both root and subpath deployments', () => {
    expect(resolveSameOriginApiUrl('/api/health', '/')).toBe('/api/health');
    expect(resolveSameOriginApiUrl('/api/workbook', '/index.html')).toBe('/api/workbook');
    expect(resolveSameOriginApiUrl('/api/events', '/yield/')).toBe('/yield/api/events');
    expect(resolveSameOriginApiUrl('/api/health', '/yield/index.html')).toBe('/yield/api/health');
  });

  it('retries transient /api/health failures before giving up', async () => {
    const fetchMock = vi
      .fn()
      .mockRejectedValueOnce(new Error('transient network blip'))
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            ok: true,
            version: 7,
            onlineCount: 2,
            realtime: 'sse',
            storage: 'node-sqlite',
          }),
          {
            status: 200,
            headers: { 'Content-Type': 'application/json; charset=utf-8' },
          },
        ),
      );
    vi.stubGlobal('fetch', fetchMock);

    const res = await probeBackendHealthWithRetry('http://127.0.0.1:8088', 1, 10);
    expect(res.ok).toBe(true);
    expect(res.info?.version).toBe(7);
    expect(res.info?.storage).toBe('node-sqlite');
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
});
