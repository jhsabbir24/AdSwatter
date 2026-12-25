'use strict';
// Builds the installer: for the Mac on a Mac, otherwise for Windows. On Linux the uninstaller is taken out of the installer
// directly, the way electron-builder does it on a Mac, so Wine isn't needed.
if (process.platform === 'linux') {
  const { createRequire } = require('node:module');
  createRequire(require.resolve('app-builder-lib'))(require('node:path').join(require('node:path').dirname(require.resolve('app-builder-lib')), 'util/macosVersion.js')).isMacOsCatalina = () => true;
}
const { build, Platform, Arch } = require('electron-builder');
const targets = process.platform === 'darwin' ? Platform.MAC.createTarget('dmg', Arch.arm64) : Platform.WINDOWS.createTarget('nsis', Arch.x64);
build({ targets }).then((f) => console.log(f.join('\n')), (e) => { console.error(e); process.exit(1); });
