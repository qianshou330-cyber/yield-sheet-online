import { afterEach, describe, expect, it, vi } from 'vitest';
import { CURRENT_APP_VERSION, LATEST_RELEASE_NOTE, RELEASE_NOTES } from '../shared/releaseNotes.ts';
import {
  detectConnection,
  probeBackendHealthWithRetry,
  resetStorageDetection,
  resolveSameOriginApiUrl,
} from '../src/api/client.ts';
import { formatSignedRate, parseRateInput } from '../src/utils/format.ts';

describe('Client same-origin sync, formatting & release notes', () => {
  afterEach(() => {
    resetStorageDetection();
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
            appVersion: CURRENT_APP_VERSION,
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
    expect(res.info?.appVersion).toBe(CURRENT_APP_VERSION);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('never silently falls back to GitHub or localStorage on self-hosted server origin', async () => {
    vi.stubGlobal('window', {
      location: {
        href: 'http://177.201.235.194:8088/',
        hostname: '177.201.235.194',
        pathname: '/',
        origin: 'http://177.201.235.194:8088',
        protocol: 'http:',
        host: '177.201.235.194:8088',
      },
      history: { replaceState: vi.fn() },
    });
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('network down')));

    await expect(detectConnection()).rejects.toThrow(/暂时无法连接到服务器/);
  });

  it('rejects loss-comp text without a number and formats signed rates without +-', () => {
    expect(parseRateInput('亏损补', false).valid).toBe(false);
    expect(parseRateInput('补%', false).valid).toBe(false);
    expect(parseRateInput('亏损补0.5%', false)).toEqual({
      rate: 0.5,
      isLossComp: true,
      valid: true,
    });
    expect(formatSignedRate(12.34)).toBe('+12.34%');
    expect(formatSignedRate(-0.5)).toBe('-0.50%');
    expect(formatSignedRate(0)).toBe('0.00%');
  });

  it('keeps release notes aligned with CURRENT_APP_VERSION', () => {
    expect(RELEASE_NOTES.length).toBeGreaterThanOrEqual(1);
    expect(LATEST_RELEASE_NOTE.appVersion).toBe(CURRENT_APP_VERSION);
    expect(LATEST_RELEASE_NOTE.title.trim().length).toBeGreaterThan(0);
    expect(
      LATEST_RELEASE_NOTE.added.length +
        LATEST_RELEASE_NOTE.improved.length +
        LATEST_RELEASE_NOTE.fixed.length,
    ).toBeGreaterThan(0);
  });
});
