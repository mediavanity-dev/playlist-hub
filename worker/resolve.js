// Copied from DEV_SongLeague/worker/resolve.js (2026-12-14); keep the two in step when one improves.
// Finding a song from whatever someone shares: a link from any music service, or typed words.
// No service's private API is used (Spotify's is closed to small developers since 2025):
//  - Apple Music links carry the song's catalogue id, looked up with Apple's public iTunes Search API;
//  - YouTube links: YouTube's public oEmbed (the video title and channel);
//  - any other page (Spotify, Tidal, Deezer, SoundCloud, Amazon...): its <title> and Open Graph tags,
//    the same text a chat app shows in a link preview.
// Then the words are searched in the iTunes catalogue, which gives artwork, a 30-second preview and the
// Apple Music link; other services get a search link built from the title and artist (links.js).
// The parsers below take text and return text, so they are tested in Node without the network.

export function serviceOf(url) {
  let u;
  try { u = new URL(url); } catch { return null; }
  if (u.protocol !== 'https:' && u.protocol !== 'http:') return null;
  const h = u.hostname.replace(/^www\./, '');
  if (/(^|\.)music\.apple\.com$|(^|\.)itunes\.apple\.com$/.test(h)) return 'apple';
  if (/(^|\.)spotify\.com$|^spotify\.link$/.test(h)) return 'spotify';
  if (/(^|\.)youtube\.com$|^youtu\.be$/.test(h)) return 'youtube';
  return 'web';
}

// The song id in an Apple Music link: ?i=<id> on an album link, or the last number of a /song/ link.
export function appleSongId(url) {
  try {
    const u = new URL(url);
    const i = u.searchParams.get('i');
    if (i && /^\d+$/.test(i)) return i;
    const m = u.pathname.match(/\/song\/(?:[^/]+\/)?(\d+)\/?$/);
    return m ? m[1] : null;
  } catch { return null; }
}

const decode = (s) => s.replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;|&#x27;|&apos;/g, "'")
  .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(+n))
  .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)));

export function metaTags(html) {
  const out = {};
  const t = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  if (t) out.title = decode(t[1].trim());
  for (const m of html.matchAll(/<meta\s+[^>]*>/gi)) {
    const tag = m[0];
    const key = (tag.match(/(?:property|name)\s*=\s*["']([^"']+)["']/i) || [])[1];
    const val = (tag.match(/content\s*=\s*["']([^"']*)["']/i) || [])[1];
    if (key && val != null && !(key.toLowerCase() in out)) out[key.toLowerCase()] = decode(val.trim());
  }
  return out;
}

// Removes the decorations videos and pages add around a song name.
export function cleanTitle(s) {
  return String(s || '')
    .replace(/\s*[([](\d{4}\s+)?(official|lyric|lyrics|audio|video|visualizer|music video|hd|4k|remaster(ed)?( \d{4})?|live)[^)\]]*[)\]]/gi, '')
    .replace(/\s*\|\s*(official|lyric).*$/i, '')
    .replace(/\s+/g, ' ').trim();
}
const cleanChannel = (s) => String(s || '').replace(/\s*-\s*Topic$/i, '').replace(/VEVO$/i, '').replace(/\s*(Official)$/i, '').trim();

// { title, artist } from a page's tags, for each service's way of writing them.
export function guessFromPage(service, tags) {
  const t = tags.title || '', og = tags['og:title'] || '', desc = tags['og:description'] || tags.description || '';
  if (service === 'spotify') {
    // <title>Song - song and lyrics by Artist | Spotify</title>  (also "song by", "Single by")
    let m = t.match(/^(.*?) - (?:song(?: and lyrics)?|single|ep|album) by (.*?) \| Spotify$/i);
    if (m) return { title: m[1].trim(), artist: m[2].replace(/,\s*/g, ', ').trim() };
    // og:description "Artist · Album · Song · 2020"
    const parts = desc.split(' · ').map((x) => x.trim()).filter(Boolean);
    if (og && parts.length >= 2) return { title: og, artist: parts[0] };
    return og ? { title: og, artist: '' } : null;
  }
  if (service === 'youtube') return guessFromVideo(og || t.replace(/ - YouTube( Music)?$/i, ''), '');
  // Page titles whose order is known (checked 2026-12-14). Tidal's og:title is "Artist - Song", so its
  // <title> must win over the generic "Song - Artist" rule below.
  let m = t.match(/^Stream (.+) by (.+?) \| Listen online/i); // SoundCloud
  if (m) return { title: cleanTitle(m[1]), artist: m[2].trim() };
  m = t.match(/^(.+) by (.+?) on TIDAL$/i);
  if (m) return { title: cleanTitle(m[1]), artist: m[2].trim() };
  m = t.match(/^(.+?) - (.+) \| Deezer$/i); // "Artist - Song | Deezer"; the song may itself hold " - "
  if (m) return og && t === `${m[1]} - ${og} | Deezer` ? { title: cleanTitle(og), artist: m[1].trim() } : { title: cleanTitle(m[2]), artist: m[1].trim() };
  // Other services: "Song by Artist" / "Song - Artist" / og:title with "by" in the description.
  const base = og || t;
  m = base.match(/^(.*?)\s+by\s+(.*?)(?:\s+(?:on|\|)\s+.*)?$/i);
  if (m) return { title: cleanTitle(m[1]), artist: m[2].trim() };
  m = base.match(/^(.*?)\s+[-–—]\s+(.*?)(?:\s+[|-]\s+.*)?$/);
  if (m) return { title: cleanTitle(m[1]), artist: m[2].trim() };
  return base ? { title: cleanTitle(base), artist: '' } : null;
}

export const isServiceName = (t) => /^(amazon( music)?|spotify|tidal|deezer|soundcloud|youtube( music)?|pandora|apple music|music)$/i.test(String(t || '').trim());

// YouTube: "Artist - Song (Official Video)" by channel "ArtistVEVO" / "Artist - Topic".
export function guessFromVideo(videoTitle, channel) {
  const title = cleanTitle(videoTitle);
  const m = title.match(/^(.*?)\s+[-–—]\s+(.*)$/);
  if (m) return { title: cleanTitle(m[2]), artist: m[1].trim() };
  return { title, artist: cleanChannel(channel) };
}

// One iTunes search result as a song card.
export function fromItunes(r) {
  if (!r || r.kind !== 'song') return null;
  return {
    title: r.trackName, artist: r.artistName, album: r.collectionName || '',
    appleUrl: (r.trackViewUrl || '').replace(/[?&]uo=\d+/, '').replace(/\?$/, ''),
    previewUrl: r.previewUrl || '',
    artwork: (r.artworkUrl100 || '').replace(/100x100bb/, '300x300bb'),
    year: (r.releaseDate || '').slice(0, 4),
  };
}

/* ---------- network (worker only) ---------- */

const UA = 'Mozilla/5.0 (compatible; PlaylistHub/1.0; +https://mediavanity-dev.github.io/playlist-hub/)';

async function cachedJson(url, ttl = 86400) {
  const cache = globalThis.caches?.default;
  const req = new Request(url);
  if (cache) { const hit = await cache.match(req); if (hit) return hit.json(); }
  const r = await fetch(url, { headers: { 'user-agent': UA, accept: 'application/json' } });
  if (!r.ok) throw new Error(`lookup failed (${r.status})`);
  const data = await r.json();
  if (cache) await cache.put(req, new Response(JSON.stringify(data), { headers: { 'content-type': 'application/json', 'cache-control': `max-age=${ttl}` } }));
  return data;
}

export async function searchItunes(terms, country = 'us', limit = 8) {
  const q = String(terms || '').trim().slice(0, 200);
  if (!q) return [];
  const data = await cachedJson(`https://itunes.apple.com/search?term=${encodeURIComponent(q)}&entity=song&limit=${limit}&country=${country}`);
  return (data.results || []).map(fromItunes).filter(Boolean);
}

async function pageTags(url) {
  const r = await fetch(url, { headers: { 'user-agent': UA, accept: 'text/html' }, redirect: 'follow' });
  if (!r.ok) throw new Error(`page failed (${r.status})`);
  const html = (await r.text()).slice(0, 300000);
  return metaTags(html);
}

// { guess: {title, artist} | null, results: [song cards], service }
export async function resolveLink(url, country = 'us') {
  const service = serviceOf(url);
  if (!service) return { service: null, guess: null, results: [] };
  if (service === 'apple') {
    const id = appleSongId(url);
    if (id) {
      // Apple rate-limits shared Cloudflare addresses (429); then the page's own tags are read instead.
      const data = await cachedJson(`https://itunes.apple.com/lookup?id=${id}&country=${country}&entity=song`).catch(() => ({}));
      const results = (data.results || []).map(fromItunes).filter(Boolean);
      if (results.length) return { service, guess: { title: results[0].title, artist: results[0].artist }, results: results.slice(0, 1) };
    }
  }
  let guess = null;
  if (service === 'youtube') {
    try {
      const o = await cachedJson(`https://www.youtube.com/oembed?format=json&url=${encodeURIComponent(url)}`);
      guess = guessFromVideo(o.title, o.author_name);
    } catch {}
  }
  if (!guess) {
    try { guess = guessFromPage(service, await pageTags(url)); } catch {}
  }
  // A blank app shell (Amazon Music's page for anyone but known preview bots) only gives the service's own
  // name as its title; that is not a song.
  if (guess && isServiceName(guess.title)) guess = null;
  if (!guess?.title) return { service, guess: null, results: [] };
  // The iTunes search only adds an Apple Music link and fills a missing artist: a failure (often 429) must
  // not lose the song already read from the link.
  let results = await searchItunes(`${guess.title} ${guess.artist}`.trim(), country).catch(() => []);
  if (!results.length && guess.artist) results = await searchItunes(guess.title, country).catch(() => []);
  return { service, guess, results };
}
