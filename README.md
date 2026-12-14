# Playlist Hub

A shared playlist collector. Each playlist has its own private link; anyone with it pastes a song share link from Spotify, Apple Music, Amazon Music, YouTube Music, Tidal, Deezer, SoundCloud or Pandora or searches for it, and it's added to the group playlist. Typing the song in by hand is still there behind "Type it in yourself". The search suits the device (2026-12-14): iPhone, iPad and Mac search Apple's catalogue and a pick links straight to Apple Music; other devices search Deezer's open catalogue and a pick opens in YouTube Music (built into Android). Spotify and YouTube can't be searched from a web page without a developer key. Each falls back to the other. The iTunes search must never include `media=music`: with it Apple redirects iPhones into the Music app instead of answering. Under the list, Copy as text and Copy as CSV copy the whole list. (A section that opened each song in your chosen music app was removed on 2026-12-14 at the user's request; it is in git history before that date.)

## Stack

- `index.html`: the whole page (vanilla JS, no build step), on GitHub Pages
- `config.js`: Firebase settings for the shared list (Firebase project `playlist-hub-cbb15`, owned by the
  same Google account gcloud is signed in to)
- `firestore.rules`: who may read and write what. Data: `playlists/<id>` holds the name, `playlists/<id>/songs`
  the songs. A playlist can be opened by its id (the long random part of its link) but never listed, so groups
  can't see each other's lists. If the page starts saving a new song field (marked `song-fields` in
  `index.html`), add it to the `hasOnly` list too and run `npm run rules`, or saving fails for everyone.
- `worker/`: the link reader on Cloudflare (`playlist-hub.mediavanity.workers.dev/resolve?url=…`). It opens a
  shared link on the server and reads the song and artist from the page, which a browser can't do for Spotify,
  Tidal, Deezer, SoundCloud or short links. `resolve.js` is copied from Song League (`DEV_SongLeague/worker/`)
  with Tidal/Deezer/SoundCloud title patterns added; keep the two in step. Amazon Music links can't be read (see below). If the reader is down, the page falls back to its old in-browser lookups.
- `scripts/`: local server, smoke test, rules publisher; `tests/`: the link reader's parsers

The page never quietly saves "on this device only" while Firebase is configured: if the shared list can't load
(blocker, bad network) it says so with Try again. Device-only storage is used only without a config (the tests).

## Run and test

    npm install
    npm start          # http://127.0.0.1:8790, uses the LIVE shared list from config.js
    npm test           # the link reader's parsers, offline
    npm run smoke      # must pass before pushing; SHOTS=<folder> saves phone screenshots

The smoke test runs offline in Edge at phone size: it swaps in an empty `config.js` (so it never writes to the live
list), answers the link reader and YouTube with recorded replies and blocks everything else. It checks pasting
links, duplicates (also across apps), edit/remove/rename, Share link, wrong and bare links, copying as text and CSV,
a reload, the "can't reach the shared list" screen, and that the rules allow exactly the fields the page saves.

## Live

- Site: https://mediavanity-dev.github.io/playlist-hub/ (GitHub Pages from `main`, root folder)
- Page change: `npm run smoke`, then push to `main`; Pages rebuilds in about a minute.
- Link reader change: `npm run deploy` (tests, smoke, then `wrangler deploy`; same Cloudflare account as Song League).
- Rules change: `npm run rules` (compiles, then publishes with gcloud's login).

History: until 2026-12-14 every playlist was listed to every visitor and songs sat in one top-level `songs`
collection. The one real playlist ("New Year's playlist", link `#p-mxnqd1a49ledk1`) kept its link; its 3 songs
were copied under it, and the old collection is closed. Two empty test playlists from that day remain (harmless).

ey don't deploy from this repo).

## Firebase setup (one time, about 5 minutes)

1. Go to https://console.firebase.google.com, choose **Add project**, and name it (e.g. playlist-hub). Google Analytics isn't needed.
2. In the project, open **Build > Firestore Database > Create database**. Pick a location near you and start in **production mode**.
3. Open the **Rules** tab, replace everything with the contents of `firestore.rules`, and click **Publish**.
4. Open **Project settings** (gear icon) > **Your apps** > the **</>** (Web) icon. Register the app (no hosting needed) and copy the `firebaseConfig` values into `config.js`.

The Firebase web config is meant to be public, so it's fine in a public repo. The rules above are what protect the data.

## Amazon Music links

Amazon Music links hold only codes (`albums/<album>?trackAsin=<track>&ref=dm_sh_…`), also when shared to
Messages, and Amazon's page is an empty app shell ("Tuning in") for everyone except the link-preview bots it
recognises (checked 2026-12-14). The reader doesn't pretend to be one of those bots. song.link's API, which mapped
these codes, stopped giving keys and was retired on 2026-07-31. So the page says the link holds no song name and
waits in the song box; typing the title looks up the artist (iTunes and Deezer search).

## Privacy note

Anyone who has a playlist's link can read it, add songs, rename it and remove songs. Without the link nobody can find it. Fine for a party playlist; don't put anything private in it.
