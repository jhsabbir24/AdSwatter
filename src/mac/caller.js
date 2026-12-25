'use strict';
// Safari doesn't say who it is when it asks the filter for a secure connection, and neither does
// any other program that uses macOS's own web parts. So this looks up which program is calling.
const koffi = require('koffi');
const lib = koffi.load('/usr/lib/libSystem.B.dylib');
const allPids = lib.func('int proc_listallpids(_Out_ int32 *list, int bytes)');
const pathOf = lib.func('int proc_pidpath(int pid, _Out_ uint8 *text, uint32 bytes)');
const pidInfo = lib.func('int proc_pidinfo(int pid, int kind, uint64 arg, _Out_ uint8 *data, int bytes)');
const socketInfo = lib.func('int proc_pidfdinfo(int pid, int fd, int kind, _Out_ uint8 *data, int bytes)');
let ownerOf = null; // the app that a helper process works for; not an official call, so it may be missing one day
try { ownerOf = lib.func('int responsibility_get_pid_responsible_for_pid(int pid)'); } catch {}

const SOCKETS = 3; const SIZE = 792; const KIND = 256; const REMOTE = 264; const LOCAL = 268; // struct socket_fdinfo in sys/proc_info.h
const text = Buffer.alloc(4096);
const program = (pid) => { const n = pathOf(pid, text, text.length); return n > 0 ? text.toString('utf8', 0, n) : ''; };
const port = (buffer, at) => buffer.readUInt16BE(at); // kept in network order in the first two bytes

function holds(pid, localPort, remotePort) {
  const list = Buffer.alloc(8 * 4096);
  const got = pidInfo(pid, 1, 0, list, list.length);
  const one = Buffer.alloc(SIZE);
  for (let i = got - 8; i >= 0; i -= 8) { // the newest are at the end
    if (list.readUInt32LE(i + 4) !== 2) continue;
    if (socketInfo(pid, list.readInt32LE(i), SOCKETS, one, SIZE) !== SIZE || one.readInt32LE(KIND) !== 2) continue;
    if (port(one, LOCAL) === localPort && port(one, REMOTE) === remotePort) return true;
  }
  return false;
}
const BROWSER = /\/(Safari|Safari Technology Preview|Orion|DuckDuckGo)\.app\/Contents\/MacOS\/|\/Contents\/MacOS\/Web App$/; // the last is a site that Safari added to the Dock

// Is this connection a page in Safari? Mail and other apps use the same helper, but work for someone else.
function isSafari(localPort, remotePort) {
  if (!ownerOf) return false;
  const pids = Buffer.alloc(4 * 8192);
  const count = allPids(pids, pids.length);
  for (let i = count - 1; i >= 0; i--) {
    const pid = pids.readInt32LE(i * 4);
    if (pid <= 0 || !program(pid).endsWith('/com.apple.WebKit.Networking')) continue;
    if (holds(pid, localPort, remotePort)) return BROWSER.test(program(ownerOf(pid)));
  }
  return false;
}
module.exports = { isSafari };
