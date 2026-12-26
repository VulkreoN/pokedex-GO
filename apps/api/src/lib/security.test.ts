import { Hono } from 'hono';
import { describe, expect, it } from 'vitest';
import { csrfGuard, sameOriginGetOnly } from './csrf.js';
import { createKeyedLimiter, normalizeIpKey } from './ratelimit.js';
import { isAllowedPushEndpoint } from '../notify/push.js';
import { hub } from '../notify/hub.js';
import { parseAllowedAssetUrl } from '../routes/game.js';

describe('rate limiter normalization and bounds', () => {
  it('masks IPv6 addresses to /64 so host-bit rotation shares one bucket', () => {
    expect(normalizeIpKey('2001:db8:abcd:0012::1')).toBe('2001:db8:abcd:12::/64');
    expect(normalizeIpKey('2001:db8:abcd:12:ffff:ffff:ffff:9999')).toBe('2001:db8:abcd:12::/64');
    expect(normalizeIpKey('::ffff:203.0.113.7')).toBe('203.0.113.7');
    expect(normalizeIpKey('198.51.100.5, 10.0.0.1')).toBe('198.51.100.5');
    expect(normalizeIpKey(undefined)).toBe('local');
  });

  it('caps tracked keys with FIFO eviction and tracks failures without breaking reset()', () => {
    const lim = createKeyedLimiter({ windowMs: 60_000, max: 2, maxKeys: 3 });
    expect(lim.consume('a')).toBe(true);
    expect(lim.consume('a')).toBe(true);
    expect(lim.consume('a')).toBe(false);
    expect(lim.isLimited('a')).toBe(true);
    lim.reset('a');
    expect(lim.isLimited('a')).toBe(false);
    lim.consume('k1');
    lim.consume('k2');
    lim.consume('k3');
    lim.consume('k4');
    expect(lim.size()).toBe(3);
  });
});

describe('CSRF protection middleware', () => {
  const app = new Hono();
  app.use('*', csrfGuard());
  app.post('/mutate', (c) => c.json({ ok: true }));
  app.get('/export', sameOriginGetOnly(), (c) => c.text('csv'));

  it('allows same-origin browser requests behind TLS reverse proxy and non-browser JSON clients', async () => {
    const proxied = await app.request('http://pogo.remynln.fr/mutate', {
      method: 'POST',
      headers: {
        host: 'pogo.remynln.fr',
        'x-forwarded-proto': 'https',
        origin: 'https://pogo.remynln.fr',
        'sec-fetch-site': 'same-origin',
        'content-type': 'application/json',
      },
      body: '{}',
    });
    expect(proxied.status).toBe(200);

    const apiClient = await app.request('http://localhost:3100/mutate', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: '{}',
    });
    expect(apiClient.status).toBe(200);
  });

  it('blocks cross-site, sibling-subdomain same-site, mismatched origin, and cross-site GET export', async () => {
    const crossSite = await app.request('http://pogo.remynln.fr/mutate', {
      method: 'POST',
      headers: {
        host: 'pogo.remynln.fr',
        'x-forwarded-proto': 'https',
        origin: 'https://evil.example',
        'sec-fetch-site': 'cross-site',
        'content-type': 'text/plain',
      },
      body: '{}',
    });
    expect(crossSite.status).toBe(403);

    const siblingSubdomain = await app.request('http://pogo.remynln.fr/mutate', {
      method: 'POST',
      headers: {
        host: 'pogo.remynln.fr',
        'x-forwarded-proto': 'https',
        origin: 'https://other.remynln.fr',
        'sec-fetch-site': 'same-site',
        'content-type': 'text/plain',
      },
      body: '{}',
    });
    expect(siblingSubdomain.status).toBe(403);

    const simplePlainNoOrigin = await app.request('http://pogo.remynln.fr/mutate', {
      method: 'POST',
      headers: { 'content-type': 'text/plain' },
      body: '{}',
    });
    expect(simplePlainNoOrigin.status).toBe(415);

    const crossGet = await app.request('http://pogo.remynln.fr/export', {
      method: 'GET',
      headers: { 'sec-fetch-site': 'cross-site' },
    });
    expect(crossGet.status).toBe(403);

    const sameGet = await app.request('http://pogo.remynln.fr/export', {
      method: 'GET',
      headers: { 'sec-fetch-site': 'same-origin' },
    });
    expect(sameGet.status).toBe(200);
  });
});

describe('SSRF defenses (Web Push & asset proxy)', () => {
  it('allows only known Web Push gateways and blocks internal/arbitrary HTTPS targets', () => {
    expect(isAllowedPushEndpoint('https://fcm.googleapis.com/fcm/send/abc', false)).toBe(true);
    expect(isAllowedPushEndpoint('https://updates.push.services.mozilla.com/wpush/v2/abc', false)).toBe(true);
    expect(isAllowedPushEndpoint('https://web.push.apple.com/QAAA', false)).toBe(true);
    expect(isAllowedPushEndpoint('https://wns2-par02p.notify.windows.com/w/?token=1', false)).toBe(true);
    expect(isAllowedPushEndpoint('https://kubernetes.default.svc/api/v1/secrets', false)).toBe(false);
    expect(isAllowedPushEndpoint('https://127.0.0.1/admin', false)).toBe(false);
    expect(isAllowedPushEndpoint('https://fcm.googleapis.com:8443/fcm/send/abc', false)).toBe(false);
    expect(isAllowedPushEndpoint('http://fcm.googleapis.com/fcm/send/abc', false)).toBe(false);
    expect(isAllowedPushEndpoint('https://push.example.test/dev1', false)).toBe(false);
    expect(isAllowedPushEndpoint('https://push.example.test/dev1', true)).toBe(true);
  });

  it('rejects non-default ports and unrelated GitHub repos on /api/game/asset', () => {
    expect(parseAllowedAssetUrl('https://cdn.leekduck.com/assets/img/pokemon_icons/pm25.icon.png')).not.toBeNull();
    expect(parseAllowedAssetUrl('https://cdn.leekduck.com:8443/assets/img/pokemon_icons/pm25.icon.png')).toBeNull();
    expect(parseAllowedAssetUrl('https://raw.githubusercontent.com/bigfoott/ScrapedDuck/data/events.json')).not.toBeNull();
    expect(parseAllowedAssetUrl('https://raw.githubusercontent.com/attacker/evil/main/img.png')).toBeNull();
  });
});

describe('SSE hub forced disconnect', () => {
  it('closes streams by session hash or user id', () => {
    let closedA = 0;
    let closedB = 0;
    const offA = hub.subscribe('u-sec', () => {}, { sidHash: 'sid-1', onClose: () => { closedA++; } });
    const offB = hub.subscribe('u-sec', () => {}, { sidHash: 'sid-2', onClose: () => { closedB++; } });
    expect(hub.countFor('u-sec')).toBe(2);
    hub.disconnectSession('sid-1');
    expect(closedA).toBe(1);
    expect(closedB).toBe(0);
    expect(hub.countFor('u-sec')).toBe(1);
    hub.disconnectUser('u-sec');
    expect(closedB).toBe(1);
    expect(hub.countFor('u-sec')).toBe(0);
    offA();
    offB();
  });
});
