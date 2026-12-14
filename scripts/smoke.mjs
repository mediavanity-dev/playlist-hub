// Headless smoke test (npm run smoke): must pass before pushing (pushing to main publishes the site).
// Serves the folder locally and drives the page in the installed Edge at phone size, offline:
// config.js is swapped for an empty one so the page uses "this device only" storage and never writes
// to the live Firebase list, and every request off this machine (Firebase, fonts, song lookups) is blocked.
//  - static: the Firestore rules allow exactly the fields the page saves; config.js holds a real config
//  - make a playlist; a pasted Spotify share text fills title and artist; a SoundCloud link fills both from the URL
//  - duplicate warning, typed-in song, edit, two-tap remove, rename; HTML in a title shows as text
//  - build view: Open for the song's own app, Find (search) for others; ticks, Select all / Clear all; CSV copy
//  - everything survives a reload; no page errors; no sideways scroll at phone width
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
const saved = ((html.match(/const s=\{(id:.*?)\};/) || [, ''])[1]).split(',').map((k) => (k.match(/^(\w+)/) || [])[1]).filter((k) => k && k !== 'id');
const allowed = (rules.match(/match \/songs\/[\s\S]*?hasOnly\(\[([^\]]*)\]/) || [, ''])[1].match(/'(\w+)'/g)?.map((k) => k.slice(1, -1)) || [];
check(saved.length > 5 && saved.sort().join() === allowed.sort().join(), `Firestore rules allow exactly the song fields the page saves (${saved.join(', ')})`);
check(/projectId:\s*"[\w-]+"/.test(config) && !/PASTE/.test(config), 'config.js holds the live Firebase config');

const server = await serve(PORT);
const browser = await chromium.launch({ channel: process.platform === 'win32' ? 'msedge' : 'chrome' });
try {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true });
  await ctx.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: BASE.slice(0, -1) });
  await ctx.route('**/*', (r) => {
    const u = r.request().url();
    if (u === BASE + 'config.js') return r.fulfill({ contentType: 'text/javascript', body: 'window.FIREBASE_CONFIG=null;' });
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
  check(/^#p-[a-z0-9]+$/.test(await p.evaluate(() => location.hash)), 'new playlist opens with its own link (#p-…)');

  // a Spotify share text: title and artist come from the text, no lookup needed
  await p.fill('#paste', 'Mr. Brightside by The Killers https://open.spotify.com/track/003vvx7Niy0yvhvHt4a68B?si=abc');
  await p.click('#addBtn');
  await p.waitForSelector('#songForm:not(.hide)');
  check(await p.textContent('#fSvc') === 'Spotify' && await p.inputValue('#fTitle') === 'Mr. Brightside' && await p.inputValue('#fArtist') === 'The Killers', 'Spotify share text fills service, title and artist');
  await p.fill('#fBy', 'Sam');
  await p.click('#saveBtn');
  await p.waitForSelector('#songForm.hide', { state: 'attached' });
  check((await titles()).join('|') === 'Mr. Brightside', 'song added to the list');

  // SoundCloud: artist and title from the URL path
  await p.fill('#paste', 'https://soundcloud.com/odesza/a-moment-apart');
  await p.click('#addBtn');
  await p.waitForSelector('#songForm:not(.hide)');
  check(await p.inputValue('#fTitle') === 'A Moment Apart' && await p.inputValue('#fArtist') === 'Odesza', 'SoundCloud link fills title and artist from the address');
  check(await p.inputValue('#fBy') === 'Sam', '"added by" remembers your name');
  await p.click('#saveBtn');
  await p.waitForFunction(() => document.querySelectorAll('#list li').length === 2);
  check(await p.textContent('#count') === '2 songs' && /2 songs from 1 person/.test(await p.textContent('#plSub')), 'count and "from 1 person" line');

  // the same Spotify track again: warned, then cancelled
  await p.fill('#paste', 'https://open.spotify.com/track/003vvx7Niy0yvhvHt4a68B');
  await p.click('#addBtn');
  await p.waitForSelector('#songForm:not(.hide)');
  check(/Already on the list \(added by Sam\)/.test(await p.textContent('#dupe')), 'pasting a song twice warns who added it');
  await p.click('#cancelBtn');

  // typed in by hand, with HTML in the title
  await p.click('#manualBtn');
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

  // build view
  check(await p.isVisible('#buildSec'), 'build section shows once there is a playlist');
  await p.selectOption('#app', 'spotify');
  const links = () => p.$$eval('#blist li a', (as) => as.map((a) => [a.textContent, a.href]));
  let l = await links();
  check(l[0][0] === 'Open' && l[0][1].startsWith('https://open.spotify.com/track/'), 'Spotify song opens its own Spotify link');
  check(l[1][0] === 'Find' && l[1][1] === 'https://open.spotify.com/search/Odesza%20A%20Moment%20Apart', 'other songs get a Spotify search');
  await p.selectOption('#app', 'apple');
  l = await links();
  check(l.every(([t, h]) => t === 'Find' && h.startsWith('https://music.apple.com/us/search?term=')), 'switching app to Apple Music changes every button');
  await p.check('#blist li >> nth=0 >> input');
  check(await p.textContent('#progTx') === '1 of 3 added in Apple Music', 'ticking a song moves the progress');
  await p.click('#tickAll');
  check(await p.textContent('#progTx') === '3 of 3 added in Apple Music' && await p.textContent('#tickAll') === 'Clear all', 'Select all ticks everything, then offers Clear all');
  await p.click('#copyCsv');
  const csv = await p.evaluate(async () => { const b = document.querySelector('#copyBox'); return b.classList.contains('hide') ? navigator.clipboard.readText() : b.value; });
  check(csv.split(/\r?\n/)[0] === 'Title,Artist,Added by,Link' && csv.includes('"Mr. Brightside","The Killers","Sam","https://open.spotify.com/track/'), 'Copy as CSV gives a header and quoted rows');
  await p.evaluate(() => document.querySelector('#buildSec').scrollIntoView());
  await shot(p, '1-build');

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
  check(await p.textContent('#plName') === 'Saturday Night' && await p.textContent('#progTx') === '2 of 2 added in Apple Music', 'songs, name, chosen app and ticks survive a reload');
  await p.evaluate(() => scrollTo(0, 0));
  await shot(p, '2-list');

  check(await noSideScroll(), 'no sideways page scroll at phone width');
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
