# AdSwatter

An ad and tracker blocker for Windows that works in every browser. No account, no subscription.

Developed by Sabbir.

- `npm install`, then `npm start` to run it. On anything but Windows it uses a stand-in for the Windows settings.
- `npm test` runs the checks (needs Chrome and a display).
- `npm run dist` makes the installer. When building on Linux, first run
  `npm i --no-save --force --os=win32 --cpu=x64 @koromix/koffi-win32-x64@<koffi version>`.

`src/core` is the filter, `src/win/system.js` is everything that touches Windows, `src/ui` is the window.
`mockttp` is pinned because `src/core/step.js` builds on its internals.
