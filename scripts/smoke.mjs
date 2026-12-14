// Headless smoke test (npm run smoke): must pass before pushing (pushing to main publishes the site).
// Serves the folder locally and drives the page in the installed Edge at phone size, offline:
// config.js is swapped for an empty one so the page uses "this device only" storage and never writes
// to the live Firebase list, and every request off this machine is blocked or answered with a recorded reply
// (the Cloudflare link reader and YouTube's oEmbed).
//  - static: the Firestore rules allow exactly the fields the page saves; config.js holds a real config
//  - make a playlist; a pasted Spotify share text fills title and artist; a SoundCloud link fills both from the URL
//  - duplicate warning, typed-in song, edit, two-tap remove, rename; HTML in a title shows as text
//  - Copy as text and Copy as CSV under the list; the music-app section is gone
//  - everything survives a reload; a bare link opens this device's last playlist; a wrong link says so
//  - the link reader fills a bare Spotify link's artist and Apple Music link; YouTube titles lose "(Official…)";
//    the same song from another app is flagged; Share link copies the playlist's link
//  - with Firebase configured but unreachable it says so instead of saving on the device
//  - no page errors; no sideways scroll at phone width
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { chromium } from 'playwright-core';
import { serve } from './serve.mjs';

const ROOT = new URL('..', import.meta.url);
const PORT = 8799, BASE = `http://127.0.0.1:${PORT}/`;
const SHOTS = process.env.SHOTS; // a folder: saves phone screenshots along the way
let failures = 0;
const check = (ok, what) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}`); if (!ok) failures++; };
const shot = async (p, name) => { if (SHOTS) await p.screenshot({ path: join(SHOTS, `${name}.png`) }); };

// static checks
const html = readFileSync(new URL('index.html', ROOT), 'utf8');
const rules = readFileSync(new URL('firestore.rules', ROOT), 'utf8');
const config = readFileSync(new URL('config.js', ROOT), 'utf8');
const saved = [...((html.match(/const song=\{(.*?)\}; \/\*song-fields/) || [, ''])[1]).split(',').map((k) => (k.match(/^([a-zA-Z]\w*)(?=:|$)/) || [])[1]).filter(Boolean), 'addedAt'];
const allowed = (rules.match(/match \/songs\/[\s\S]*?hasOnly\(\[([^\]]*)\]/) || [, ''])[1].match(/'(\w+)'/g)?.map((k) => k.slice(1, -1)) || [];
check(saved.length > 5 && saved.sort().join() === allowed.sort().join(), `Firestore rules allow exactly the song fields the page saves (${saved.join(', ')})`);
check(/match \/playlists\/\{pid\}[\s\S]*?allow delete: if true;/.test(rules), 'Firestore rules let a playlist be deleted');
check(/projectId:\s*"[\w-]+"/.test(config) && !/PASTE/.test(config), 'config.js holds the live Firebase config');

const server = await serve(PORT);
let deezerDown = false;
const browser = await chromium.launch({ channel: process.platform === 'win32' ? 'msedge' : 'chrome' });
try {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true });
  await ctx.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: BASE.slice(0, -1) });
  await ctx.route('**/*', (r) => {
    const u = r.request().url();
    if (u === BASE + 'config.js') return r.fulfill({ contentType: 'text/javascript', body: 'window.FIREBASE_CONFIG=null;' });
    if (u.startsWith('https://playlist-hub.mediavanity.workers.dev/resolve')) {
      const link = new URL(u).searchParams.get('url');
      if (/7qiZfU4dY1lWllzX7mPBI3/.test(link)) return r.fulfill({ json: { service: 'spotify', guess: { title: 'Shape of You', artist: 'Ed Sheeran' }, results: [{ title: 'Shape of You', artist: 'Ed Sheeran', appleUrl: 'https://music.apple.com/us/album/x/1193701079?i=1193701392' }] }, headers: { 'access-control-allow-origin': '*' } });
      return r.fulfill({ status: 502, json: { error: 'down' }, headers: { 'access-control-allow-origin': '*' } });
    }
    if (u.startsWith('https://api.deezer.com/search')) {
      if (deezerDown) return r.abort();
      const q = new URL(u), cb = q.searchParams.get('callback');
      const data = /dancing queen/i.test(q.searchParams.get('q')) ? [{ id: 3135556, title: 'Dancing Queen', artist: { name: 'ABBA' }, album: { title: 'Arrival' } }] : [];
      return r.fulfill({ contentType: 'text/javascript', body: `${cb}(${JSON.stringify({ data })})` });
    }
    if (u.startsWith('https://itunes.apple.com/search')) return r.fulfill({ json: { results: /Brightside/i.test(decodeURIComponent(u)) ? [{ kind: 'song', trackId: 123, trackName: 'Mr. Brightside', artistName: 'The Killers', collectionName: 'Hot Fuss', trackViewUrl: 'https://music.apple.com/us/album/mr-brightside/1?i=123&uo=4' }] : [] }, headers: { 'access-control-allow-origin': '*' } });
    if (u.startsWith('https://www.youtube.com/oembed')) return r.fulfill({ json: { title: 'The Killers - Mr. Brightside (Official Music Video)', author_name: 'TheKillersVEVO' }, headers: { 'access-control-allow-origin': '*' } });
    return u.startsWith(BASE) ? r.continue() : r.abort();
  });
  const errors = [];
  const p = await ctx.newPage();
  p.on('pageerror', (e) => errors.push(e.message));
  p.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource|ERR_FAILED/.test(m.text())) errors.push(m.text()); });
  await p.goto(BASE);
  const noSideScroll = () => p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1);
  const titles = () => p.locator('#list li b').allTextContents();

  check(/this device only/.test(await p.textContent('#mode')), 'without Firebase it says the list is on this device only');
  check(await p.isVisible('#noPl') && !(await p.isVisible('#listSec')), 'first visit asks for a playlist name');
  await shot(p, '0-start');

  await p.fill('#newName', 'Saturday Party');
  await p.press('#newName', 'Enter');
  await p.waitForFunction(() => document.querySelector('#plName')?.textContent === 'Saturday Party');
  const plHash = await p.evaluate(() => location.hash);
  check(/^#p-[a-z0-9]{22}$/.test(plHash), `new playlist opens with its own long private link (${plHash})`);
  check(await p.textContent('#plSub') === 'Paste a share link or search for a song.', 'empty playlist: "Paste a share link or search for a song."');
  check(!(await p.isVisible('#fTitle')) && await p.isVisible('#typeBtn'), 'paste and search come first; typing a song in waits behind "Type it in yourself"');
  check(!(await p.$('.drop .hint')), 'no text under the paste box');
  check(!(await p.$('#buildSec')) && !(await p.$('#app')) && !/Open this playlist in your music app|TuneMyMusic|Soundiiz/i.test(await p.textContent('body')), 'the music-app section is gone (Settings stays)');
  check(await p.isVisible('.set summary') && !(await p.isVisible('#copyRow')), 'Settings is there; copy buttons wait for songs');

  // a Spotify share text: title and artist come from the text, no lookup needed
  await p.fill('#paste', 'Mr. Brightside by The Killers https://open.spotify.com/track/003vvx7Niy0yvhvHt4a68B?si=abc');
  await p.click('#addBtn');
  await p.waitForSelector('#songForm:not(.hide)');
  check(await p.textContent('#fSvc') === 'Spotify' && await p.inputValue('#fTitle') === 'Mr. Brightside' && await p.inputValue('#fArtist') === 'The Killers', 'Spotify share text fills service, title and artist');
  await p.fill('#fBy', 'Sam');
  await p.click('#saveBtn');
  await p.waitForFunction(() => document.querySelectorAll('#list li').length === 1);
  check((await titles()).join('|') === 'Mr. Brightside', 'song added to the list');
  check(!(await p.isVisible('#fTitle')) && await p.inputValue('#paste') === '' && await p.isVisible('#typeBtn'), 'after adding, the box is empty and ready for the next song');

  // SoundCloud: artist and title from the URL path
  await p.fill('#paste', 'https://soundcloud.com/odesza/a-moment-apart');
  await p.click('#addBtn');
  await p.waitForSelector('#songForm:not(.hide)');
  check(await p.inputValue('#fTitle') === 'A Moment Apart' && await p.inputValue('#fArtist') === 'Odesza', 'SoundCloud link fills title and artist from the address');
  check(await p.inputValue('#fBy') === 'Sam', '"added by" remembers your name');
  await p.click('#saveBtn');
  await p.waitForFunction(() => document.querySelectorAll('#list li').length === 2);
  check(await p.textContent('#count') === '2 songs' && /2 songs from 1 person/.test(await p.textContent('#plSub')), 'count and "from 1 person" line');

  // the same Spotify track again: warned, then canceled
  await p.fill('#paste', 'https://open.spotify.com/track/003vvx7Niy0yvhvHt4a68B');
  await p.click('#addBtn');
  await p.waitForSelector('#songForm:not(.hide)');
  check(/Already on the list \(added by Sam\)/.test(await p.textContent('#dupe')), 'pasting a song twice warns who added it');
  await p.click('#cancelBtn');

  // typed in by hand, with HTML in the title
  await p.click('#typeBtn');
  await p.fill('#fTitle', '<img src=x onerror="window.__xss=1">Song');
  await p.fill('#fArtist', 'Nobody');
  await p.click('#saveBtn');
  await p.waitForFunction(() => document.querySelectorAll('#list li').length === 3);
  check(!(await p.evaluate(() => window.__xss)) && (await titles())[2].startsWith('<img'), 'HTML in a title shows as text and never runs');

  // edit
  await p.click('#list li >> nth=2 >> [data-edit]');
  await p.fill('#fTitle', 'Dreams');
  await p.fill('#fArtist', 'Fleetwood Mac');
  await p.click('#saveBtn');
  await p.waitForFunction(() => document.querySelectorAll('#list li b')[2]?.textContent === 'Dreams');
  check((await titles()).length === 3, 'edit changes the song in place');

  // copy the list, below it
  check(await p.isVisible('#copyTxt') && await p.isVisible('#copyCsv'), 'Copy as text and Copy as CSV sit under the list');
  await p.click('#copyTxt');
  const txt = await p.evaluate(async () => { const b = document.querySelector('#copyBox'); return b.classList.contains('hide') ? navigator.clipboard.readText() : b.value; });
  check(txt.split(/\r?\n/).join('|') === 'The Killers - Mr. Brightside|Odesza - A Moment Apart|Fleetwood Mac - Dreams', 'Copy as text gives "Artist - Song" lines');
  await p.click('#copyCsv');
  const csv = await p.evaluate(async () => { const b = document.querySelector('#copyBox'); return b.classList.contains('hide') ? navigator.clipboard.readText() : b.value; });
  check(csv.split(/\r?\n/)[0] === 'Title,Artist,Added by,Link' && csv.includes('"Mr. Brightside","The Killers","Sam","https://open.spotify.com/track/'), 'Copy as CSV gives a header and quoted rows');
  await p.evaluate(() => document.querySelector('#copyRow').scrollIntoView({ block: 'end' }));
  await shot(p, '1-copy');

  // remove takes two taps
  await p.click('#list li >> nth=1 >> [data-del]');
  check(await p.textContent('#list li >> nth=1 >> [data-del]') === 'Tap to confirm' && (await titles()).length === 3, 'first tap on Remove only asks to confirm');
  await p.click('#list li >> nth=1 >> [data-del]');
  await p.waitForFunction(() => document.querySelectorAll('#list li').length === 2);
  check((await titles()).join('|') === 'Mr. Brightside|Dreams', 'second tap removes it');

  // rename
  await p.click('#renameBtn');
  await p.fill('#renameIn', 'Saturday Night');
  await p.press('#renameIn', 'Enter');
  await p.waitForFunction(() => document.querySelector('#plName')?.textContent === 'Saturday Night');
  check(true, 'playlist renamed');

  // reload: all kept on this device
  await p.reload();
  await p.waitForFunction(() => document.querySelectorAll('#list li').length === 2);
  check(await p.textContent('#plName') === 'Saturday Night', 'songs and name survive a reload');
  await p.evaluate(() => scrollTo(0, 0));
  await shot(p, '2-list');

  // the link reader: a bare Spotify link gets its artist and an Apple Music link
  await p.fill('#paste', 'https://open.spotify.com/track/7qiZfU4dY1lWllzX7mPBI3');
  await p.click('#addBtn');
  await p.waitForFunction(() => document.querySelector('#fArtist').value === 'Ed Sheeran', null, { timeout: 5000 }).catch(() => {});
  check(await p.inputValue('#fTitle') === 'Shape of You' && await p.inputValue('#fArtist') === 'Ed Sheeran', 'a bare Spotify link fills title and artist through the link reader');
  await p.click('#saveBtn');
  await p.waitForFunction(() => document.querySelectorAll('#list li').length === 3);
  check(await p.evaluate(() => { const l = JSON.parse(localStorage.getItem('pl.songs')).at(-1).links; return /^https:\/\/music\.apple\.com\/us\/album\/x\//.test(l.appleMusic || ''); }), 'the reader\'s Apple Music link is kept with the song');

  // reader down: YouTube falls back to the in-browser lookup, title cleaned, flagged as already on the list
  await p.fill('#paste', 'https://youtu.be/gGdGFtwCNBE');
  await p.click('#addBtn');
  await p.waitForFunction(() => document.querySelector('#fTitle').value, null, { timeout: 15000 }).catch(() => {});
  check(await p.inputValue('#fTitle') === 'Mr. Brightside' && await p.inputValue('#fArtist') === 'The Killers', `YouTube title loses "(Official Music Video)" (${await p.inputValue('#fTitle')})`);
  check(/Already on the list from Spotify/.test(await p.textContent('#dupe')), 'the same song from another app is flagged');
  await p.click('#cancelBtn');

  // Amazon: a real shared link holds only codes; it says so, and typing the title finds the artist
  await p.fill('#paste', 'https://music.amazon.com/albums/B0HN1X3QTF?do=play&trackAsin=B0HN1Q6VGQ&ts=1797283865&ref=dm_sh_mNqdu6uepPcek7QnRKuZQpf5u&referrer=dm_sh_messages');
  await p.click('#addBtn');
  await p.waitForFunction(() => /Amazon Music links don't include/.test(document.querySelector('#status').textContent), null, { timeout: 5000 }).catch(() => {});
  check(await p.inputValue('#fTitle') === '' && /Amazon Music links don't include the song name/.test(await p.textContent('#status')) && await p.isVisible('#fOpen'), 'an Amazon link says it holds no song name, with Open link');
  check(await p.evaluate(() => document.activeElement?.id) === 'fTitle', 'the cursor waits in the song box');
  await p.fill('#fTitle', 'Mr. Brightside');
  await p.click('#fBy');
  await p.waitForFunction(() => document.querySelector('#fArtist').value, null, { timeout: 5000 }).catch(() => {});
  check(await p.inputValue('#fArtist') === 'The Killers', 'typing the title fills the artist');
  await p.click('#cancelBtn');
  check(!(await p.isVisible('#odKey')) && (await p.textContent('.set')).indexOf('song.link') < 0, 'the retired song.link setting is gone');

  // search: words go to a catalog that suits the device
  await p.fill('#paste', 'dancing queen');
  await p.waitForSelector('#found [data-pick]', { timeout: 5000 }).catch(() => {});
  await p.evaluate(() => document.querySelector('.drop').scrollIntoView());
  await shot(p, '3-search');
  check(/Dancing Queen[\s\S]*ABBA/.test(await p.textContent('#found')), 'on a non-Apple device typing searches the open catalog (Deezer)');
  await p.click('#found [data-pick="0"]');
  check(await p.inputValue('#fTitle') === 'Dancing Queen' && await p.inputValue('#fArtist') === 'ABBA' && await p.textContent('#fSvc') === 'YouTube Music', 'picking it fills the song, to open in YouTube Music');
  await p.click('#saveBtn');
  await p.waitForFunction(() => document.querySelectorAll('#list li').length === 4);
  check(await p.evaluate(() => /^https:\/\/music\.youtube\.com\/search\?q=Dancing%20Queen%20ABBA$/.test(JSON.parse(localStorage.getItem('pl.songs')).at(-1).url)), 'its Open link searches YouTube Music for it');
  check(await p.textContent('#found') === '' && await p.inputValue('#paste') === '', 'the results clear after adding');

  await p.evaluate(() => Object.defineProperty(navigator, 'userAgent', { configurable: true, get: () => 'Mozilla/5.0 (iPhone; CPU iPhone OS 26_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.1 Mobile/15E148 Safari/604.1' }));
  const asked = [];
  p.on('request', (rq) => { if (/itunes\.apple\.com\/search|api\.deezer\.com\/search/.test(rq.url())) asked.push(rq.url()); });
  await p.fill('#paste', 'brightside');
  await p.press('#paste', 'Enter');
  await p.waitForSelector('#found [data-pick]', { timeout: 5000 }).catch(() => {});
  check(/itunes\.apple\.com/.test(asked[0] || '') && !/media=music/.test(asked[0] || ''), 'on an iPhone it searches Apple\'s catalog first (without media=music)');
  await p.click('#found [data-pick="0"]');
  check(await p.textContent('#fSvc') === 'Apple Music' && /^Already on the list/.test(await p.textContent('#dupe')), 'an Apple pick links to Apple Music, and a song already there is flagged');
  await p.click('#cancelBtn');

  deezerDown = true;
  await p.evaluate(() => Object.defineProperty(navigator, 'userAgent', { configurable: true, get: () => 'Mozilla/5.0 (Linux; Android 15) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140 Mobile Safari/537.36' }));
  await p.fill('#paste', 'brightside');
  await p.press('#paste', 'Enter');
  await p.waitForSelector('#found [data-pick]', { timeout: 15000 }).catch(() => {});
  check(/Mr\. Brightside/.test(await p.textContent('#found')), 'if the open catalog is down, Apple\'s is used instead');
  await p.fill('#paste', 'qqqzzz nothing');
  await p.press('#paste', 'Enter');
  await p.waitForFunction(() => /Nothing found/.test(document.querySelector('#foundMsg').textContent), null, { timeout: 15000 }).catch(() => {});
  check(/Nothing found/.test(await p.textContent('#foundMsg')) && await p.isVisible('#typeBtn'), 'nothing found says so and offers "Type it in yourself"');
  await p.fill('#paste', '');
  deezerDown = false;

  // Share link copies this playlist's link
  await p.evaluate(() => { navigator.share = async (d) => { window.__shared = d; }; });
  await p.click('#shareBtn');
  const shared = await p.evaluate(() => window.__shared);
  check(shared?.url === BASE + plHash && shared.title === 'Saturday Night', 'Share link hands the playlist link to the phone\'s share sheet');
  await p.evaluate(() => { delete navigator.share; Object.defineProperty(navigator, 'share', { value: undefined }); });
  await p.click('#shareBtn');
  check(await p.evaluate(() => navigator.clipboard.readText()) === BASE + plHash, 'without a share sheet it copies the link');

  // a wrong link says so; a bare address opens this device's last playlist
  await p.goto(BASE + '#p-doesnotexist0000000000');
  await p.waitForSelector('#badLink:not(.hide)');
  check(await p.isVisible('#noPl') && !(await p.isVisible('#listSec')), 'a wrong playlist link says so and offers a new one');
  await p.goto(BASE + 'index.html');
  await p.waitForFunction(() => document.querySelector('#plName')?.textContent === 'Saturday Night');
  check(await p.evaluate(() => location.hash) === plHash, 'the bare address opens the last playlist used on this device');

  // deleting: "Remove from this device" only forgets it here; "Delete for everyone" takes two taps
  await p.click('#newBtn');
  await p.fill('#newName', 'Throwaway');
  await p.press('#newName', 'Enter');
  await p.waitForFunction(() => document.querySelector('#plName')?.textContent === 'Throwaway');
  const throwHash = await p.evaluate(() => location.hash);
  await p.click('#typeBtn');
  await p.fill('#fTitle', 'Temporary Song');
  await p.fill('#fArtist', 'Nobody');
  await p.click('#saveBtn');
  await p.waitForFunction(() => document.querySelectorAll('#list li').length === 1);
  await p.click('#delBtn');
  check(/Delete "Throwaway"\?/.test(await p.textContent('#delQ')) && await p.isVisible('#delHere') && await p.isVisible('#delAll'), 'Delete asks: remove from this device, or delete for everyone');
  await p.click('#delHere');
  await p.waitForFunction(() => document.querySelector('#plName')?.textContent === 'Saturday Night');
  check(!(await p.evaluate(() => JSON.parse(localStorage.getItem('pl.recent')).some((r) => r.name === 'Throwaway'))), 'Remove from this device drops it from the list here and opens the next playlist');
  check(await p.evaluate(() => JSON.parse(localStorage.getItem('pl.playlists')).some((r) => r.name === 'Throwaway')), '...but the playlist itself still exists for others');
  await p.goto(BASE + throwHash);
  await p.waitForFunction(() => document.querySelector('#plName')?.textContent === 'Throwaway');
  await p.click('#delBtn');
  await p.click('#delAll');
  check(await p.evaluate(() => JSON.parse(localStorage.getItem('pl.playlists')).some((r) => r.name === 'Throwaway')) && /Tap again/.test(await p.textContent('#delAll')), 'the first tap on Delete for everyone only asks to confirm');
  await p.click('#delAll');
  await p.waitForFunction(() => document.querySelector('#plName')?.textContent === 'Saturday Night');
  check(await p.evaluate(() => !JSON.parse(localStorage.getItem('pl.playlists')).some((r) => r.name === 'Throwaway') && !JSON.parse(localStorage.getItem('pl.songs')).some((s) => s.title === 'Temporary Song')), 'the second tap deletes the playlist and its songs');
  await p.goto(BASE + throwHash);
  await p.waitForSelector('#badLink:not(.hide)');
  check(/may have been deleted/.test(await p.textContent('#badLink')), 'its old link says it may have been deleted');
  await p.goto(BASE + plHash);
  await p.waitForFunction(() => document.querySelector('#plName')?.textContent === 'Saturday Night');

  check(await noSideScroll(), 'no sideways page scroll at phone width');
  // Firebase configured but its code can't load (blocker, bad network): an error, never device-only saving
  const ctx2 = await browser.newContext({ viewport: { width: 390, height: 844 } });
  await ctx2.route('**/*', (r) => (r.request().url().startsWith(BASE) ? r.continue() : r.abort()));
  const d = await ctx2.newPage();
  d.on('pageerror', (e) => errors.push(e.message));
  await d.goto(BASE + plHash);
  await d.waitForSelector('#down:not(.hide)', { timeout: 5000 }).catch(() => {});
  check(await d.isVisible('#down') && !(await d.isVisible('#hasPl')) && !/this device/.test(await d.textContent('#mode')), 'when the shared list can\'t load it says so instead of saving on the device');
  await shot(d, '3-down');

  check(errors.length === 0, `no page errors${errors.length ? ': ' + errors.join(' | ') : ''}`);
} catch (e) {
  console.error(e);
  failures++;
} finally {
  await browser.close();
  server.close();
}
console.log(failures ? `\n${failures} check(s) failed` : '\nAll checks passed');
process.exit(failures ? 1 : 0);
