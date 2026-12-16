// Playlist Hub's link reader on Cloudflare: GET /resolve?url=<a song share link>
// -> { service, guess: {title, artist} | null, results: [iTunes song cards] }
// Only music services' links are read (so this is not an open proxy), answers are cached for a day,
// and only Playlist Hub's own pages, its iPhone app (and a local test server) may call it from a browser.
import { resolveLink } from './resolve.js';

const MUSIC_HOSTS = /(^|\.)(spotify\.com|spotify\.link|apple\.com|youtube\.com|youtu\.be|tidal\.com|deezer\.com|deezer\.page\.link|dzr\.page\.link|soundcloud\.com|pandora\.com|pandora\.app\.link|amazon\.[a-z.]+|amzn\.to)$/i;
// capacitor://localhost is the iPhone app (LIVE_PlaylistHub).
const ORIGINS = /^(https:\/\/mediavanity-dev\.github\.io|capacitor:\/\/localhost|http:\/\/(127\.0\.0\.1|localhost)(:\d+)?)$/;

export default {
  async fetch(req, env, ctx) {
    const origin = req.headers.get('origin') || '';
    const cors = ORIGINS.test(origin) ? { 'access-control-allow-origin': origin, vary: 'origin' } : {};
    const json = (data, status = 200, maxAge = 0) => new Response(JSON.stringify(data), { status,
      headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': maxAge ? `public, max-age=${maxAge}` : 'no-store', ...cors } });
    const u = new URL(req.url);
    if (req.method === 'OPTIONS') return new Response(null, { headers: { ...cors, 'access-control-allow-methods': 'GET' } });
    if (u.pathname !== '/resolve' || req.method !== 'GET') return json({ error: 'not found' }, 404);
    let link;
    try { link = new URL(u.searchParams.get('url') || ''); } catch { return json({ error: 'not a link' }, 400); }
    if (!/^https?:$/.test(link.protocol) || !MUSIC_HOSTS.test(link.hostname)) return json({ error: 'not a music link' }, 400);

    const cache = caches.default, key = new Request(`https://cache.playlist-hub/resolve?url=${encodeURIComponent(link.href)}`);
    const hit = await cache.match(key);
    if (hit) return json(await hit.json(), 200, 3600);
    try {
      const r = await resolveLink(link.href, (u.searchParams.get('country') || 'us').slice(0, 2).toLowerCase());
      const out = { service: r.service, guess: r.guess, results: r.results.slice(0, 5) };
      if (out.guess) ctx.waitUntil(cache.put(key, new Response(JSON.stringify(out), { headers: { 'cache-control': 'max-age=86400' } })));
      return json(out, 200, out.guess ? 3600 : 0);
    } catch (e) {
      return json({ error: String(e.message || e).slice(0, 120) }, 502);
    }
  },
};
