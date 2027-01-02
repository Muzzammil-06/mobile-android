# Reading Journal for Android

A personal reading journal: your books, the words you meet in them, and a built-in EPUB reader. This is the Android version, built with [Capacitor](https://capacitorjs.com).

Books, words and notes stay on the device. The app goes online only to look up word meanings, find covers, and search or download free classics from Project Gutenberg.

## What's where

| Path | What it holds |
| --- | --- |
| `www/index.html` | The app itself |
| `www/mobile-chapters.js` | Chapters, contents and the saved place in a book |
| `www/mobile-pages.js` | Full-screen reading, bookmarks and notes |
| `www/mobile-words.js` | Saved words: go to passage, review in the original line |
| `www/mobile-daily.js` | Today's words: ten a day across all books, and the daily reminder |
| `www/mobile-reader.js` | Android only: book files, downloads, touch lookup |
| `www/mobile-lexicon.js` | The Lexicon and Word Plates |
| `www/mobile-storage.js` | Android only: saves the journal to a file on the phone |
| `tools/build-desktop.js` | Builds the desktop app's `app.html` from the same source |
| `android/` | The Android project |

The daily reminder is made on the phone itself, so it sends nothing anywhere. On the desktop it appears only while the app is open.

## Build it

You need Node.js and Android Studio.

```
npm install
npx cap sync android
cd android
gradlew assembleDebug
```

The app lands in `android/app/build/outputs/apk/debug/`.

## Fonts

Inter and Playfair Display, both under the SIL Open Font License. Their licences are in `www/fonts/`.
