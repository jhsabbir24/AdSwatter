# AdSwatter

An ad and tracker blocker for Windows, Mac and Android. On a computer it works in every browser, on a phone in every app. No account, no subscription.

Developed by Sabbir.

- `npm install`, then `npm start` to run it. On Linux it uses a stand-in for the system settings.
- `npm test` runs the checks (needs Chrome and a display).
- `npm run dist` makes the installer: on a Mac the Mac version, otherwise the Windows one. When building on Linux, first run
  `npm i --no-save --force --os=win32 --cpu=x64 @koromix/koffi-win32-x64@<koffi version>`.

`src/core` is the filter, `src/win/system.js` is everything that touches Windows, `src/mac/system.js` everything that touches macOS, `src/ui` is the window.
`mockttp` is pinned because `src/core/step.js` builds on its internals.

`scripts/windows-test.sh` sends a finished Windows installer to GitHub's Windows machine, which installs it and uses it like a person would.
The pictures land on the branch `results`. The branch `download` keeps the newest Windows installer as a download of its run.

Pushing the branch `mac-test` builds the Mac version on GitHub's Mac, tests it there and keeps the disk image as a download of that run.
The pictures land on the branch `mac-results`.

## Android

`android` holds the app for Android 12 and newer. It works in two parts:

- `GuardService` is a VPN that only sees which names apps look up (DNS), and answers "no address" for ad and tracking companies. Nothing else goes through it.
- `FilterService` runs `src/core`, the same filter as on Windows and Mac, in Node.js in a process of its own. It starts once the person has added the app's certificate
  in Android's settings, and cleans pages in Chrome and browsers built on it. If it stops, browsers go straight to the internet until it is back.

`node android/filter/bundle.js` packs the filter and has to run before a build. `android/test/filter.test.js` tests it with the phone's version of Node.js (`NODE18=/path/to/node`).
Pushing the branch `android-test` builds the app, uses it on an Android 12 and an Android 16 phone in GitHub's cloud, and puts the pictures on `android-results-31` and `android-results-36`.
The build itself lands on `android-build`. `android/scripts/sign.sh` gives it the real signature. The key is not in this repository, and without it phones refuse an update.
Raise `versionCode` in `android/app/build.gradle` for every release.
