# AdSwatter

An ad and tracker blocker for Windows and Mac that works in every browser. No account, no subscription.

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
