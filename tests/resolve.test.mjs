// npm test: the link reader's parsers, offline, on page titles the services really served (2026-12-14).
import test from 'node:test';
import assert from 'node:assert/strict';
import { guessFromPage, guessFromVideo, cleanTitle, serviceOf, appleSongId, isServiceName } from '../worker/resolve.js';

test('Spotify: "Song - song and lyrics by Artist | Spotify"', () => {
  assert.deepEqual(guessFromPage('spotify', { title: 'Mr. Brightside - song and lyrics by The Killers | Spotify' }), { title: 'Mr. Brightside', artist: 'The Killers' });
});
test('Deezer: "Artist - Song | Deezer", also when the song holds " - "', () => {
  assert.deepEqual(guessFromPage('web', { title: 'Daft Punk - Harder, Better, Faster, Stronger | Deezer', 'og:title': 'Harder, Better, Faster, Stronger' }), { title: 'Harder, Better, Faster, Stronger', artist: 'Daft Punk' });
  assert.deepEqual(guessFromPage('web', { title: 'Tegan and Sara - Closer - The Knocks Remix | Deezer', 'og:title': 'Closer - The Knocks Remix' }), { title: 'Closer - The Knocks Remix', artist: 'Tegan and Sara' });
});
test('Tidal: <title> wins over its "Artist - Song" og:title', () => {
  assert.deepEqual(guessFromPage('web', { title: 'Internal Calm by Afterhour Chillout on TIDAL', 'og:title': 'Afterhour Chillout - Internal Calm' }), { title: 'Internal Calm', artist: 'Afterhour Chillout' });
});
test('SoundCloud: "Stream Song by Artist | Listen online…"', () => {
  assert.deepEqual(guessFromPage('web', { title: 'Stream A Moment Apart by ODESZA | Listen online for free on SoundCloud', 'og:title': 'A Moment Apart' }), { title: 'A Moment Apart', artist: 'ODESZA' });
});
test('YouTube: "Artist - Song (Official Music Video)"', () => {
  assert.deepEqual(guessFromVideo('The Killers - Mr. Brightside (Official Music Video)', 'TheKillersVEVO'), { title: 'Mr. Brightside', artist: 'The Killers' });
  assert.equal(cleanTitle('Mr. Brightside (Official Music Video)'), 'Mr. Brightside');
});
test('services and Apple ids', () => {
  assert.equal(serviceOf('https://spotify.link/abc'), 'spotify');
  assert.equal(serviceOf('javascript:alert(1)'), null);
  assert.equal(appleSongId('https://music.apple.com/us/album/hot-fuss/1440757818?i=1440758179'), '1440758179');
});

test('a blank page titled with the service name is not a song (Amazon Music share links)', () => {
  assert.ok(isServiceName('Amazon Music') && isServiceName('Spotify') && !isServiceName('Amazon'.padEnd(7, 's')));
  assert.ok(!isServiceName('Mr. Brightside'));
});
