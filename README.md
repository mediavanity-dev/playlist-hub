# Playlist Hub

A shared playlist collector. Anyone with the link pastes a song share link from Spotify, Apple Music, Amazon Music, YouTube Music, Tidal, Deezer, SoundCloud or Pandora, and it's added to a group playlist. When the list is ready, the "Build it in your app" section opens each song in the app you choose. It can also copy the whole list as text or CSV for tools like Soundiiz or TuneMyMusic.

## Stack

- `index.html`: the whole app (vanilla JS, no build step)
- `config.js`: Firebase settings (the shared list; Firebase project `playlist-hub-cbb15`)
- `firestore.rules`: database rules to paste into Firebase (Firestore > Rules). If the page starts saving a new
  song field, add it to the `hasOnly` list here too and publish the rules, or saving fails for everyone.
- `scripts/serve.mjs`, `scripts/smoke.mjs`: local server and the smoke test (not part of the site)

Without a Firebase config the page falls back to "Saved on this device only" (browser storage).

## Run and test

    npm install
    npm start          # http://127.0.0.1:8790, uses the LIVE shared list from config.js
    npm run smoke      # must pass before pushing; SHOTS=<folder> saves phone screenshots

The smoke test runs offline in Edge at phone size: it swaps in an empty `config.js` (so it never writes to the live
list) and blocks every outside request, then checks pasting links, duplicates, edit/remove/rename, the build view,
CSV copy, a reload, and that the Firestore rules allow exactly the fields the page saves.

## Live

- Site: https://mediavanity-dev.github.io/playlist-hub/ (GitHub Pages from `main`, root folder)
- Publish a change: run `npm run smoke`, then push to `main`; Pages rebuilds in about a minute.
- Database rule changes are published by hand in the Firebase console (they don't deploy from this repo).

## Firebase setup (one time, about 5 minutes)

1. Go to https://console.firebase.google.com, choose **Add project**, and name it (e.g. playlist-hub). Google Analytics isn't needed.
2. In the project, open **Build > Firestore Database > Create database**. Pick a location near you and start in **production mode**.
3. Open the **Rules** tab, replace everything with the contents of `firestore.rules`, and click **Publish**.
4. Open **Project settings** (gear icon) > **Your apps** > the **</>** (Web) icon. Register the app (no hosting needed) and copy the `firebaseConfig` values into `config.js`.

The Firebase web config is meant to be public, so it's fine in a public repo. The rules above are what protect the data.

## Optional: song.link key

Email developers@song.link for an API key, then paste it under **Settings** on the site. It fills in song details for every service, including Amazon and Tidal, plus direct links on every app. The key is stored only in your browser.

## Privacy note

Anyone who has the site address can read and add songs. Fine for a party playlist; don't put anything private in it.
