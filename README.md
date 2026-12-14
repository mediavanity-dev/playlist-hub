# Playlist Hub

A shared playlist collector. Anyone with the link pastes a song share link from Spotify, Apple Music, Amazon Music, YouTube Music, Tidal, Deezer, SoundCloud or Pandora, and it's added to a group playlist. When the list is ready, the "Build it in your app" section opens each song in the app you choose. It can also copy the whole list as text or CSV for tools like Soundiiz or TuneMyMusic.

## Files

- `index.html`: the whole app
- `config.js`: Firebase settings (the shared list)
- `firestore.rules`: database rules to paste into Firebase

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
