// Loaded into the programs of a test run (tools/test.mjs, NODE_OPTIONS). Every hidden program Windows starts gets a hidden
// console of its own, conhost.exe: a third of what a short ffmpeg call costs, some two and a half thousand times in a run.
// A test file has a hidden console already. What it starts shares that one, so no window appears either.
// Not for a program that is started detached: it has no console, and what that one started would open a window.
const child = require('node:child_process'), path = require('node:path');
const { syncBuiltinESMExports } = require('node:module');
// These leave the console as it is. PowerShell and cmd may change its letters and colours for everybody in it.
const QUIET = new Set(['node', 'ffmpeg', 'ffprobe', 'git']);
const mine = ' ' + (process.env.AUTEUR_ONE_CONSOLE || '');
const shared = (file, o) => {
  if (o.detached) {
    const env = { ...(o.env ?? process.env) };
    if (env.NODE_OPTIONS) env.NODE_OPTIONS = env.NODE_OPTIONS.replace(mine, '');
    return { ...o, env };
  }
  return o.windowsHide && !o.shell && QUIET.has(path.basename(String(file)).replace(/\.exe$/i, '').toLowerCase()) ? { ...o, windowsHide: false } : o;
};
if (process.platform === 'win32' && mine !== ' ') {
  for (const name of ['spawn', 'spawnSync', 'execFile', 'execFileSync', 'fork']) {
    const was = child[name];
    child[name] = function (file, ...rest) {
      const i = rest.findIndex(x => x && typeof x === 'object' && !Array.isArray(x));
      if (i >= 0) rest[i] = shared(name === 'fork' ? 'node' : file, rest[i]);
      return was.call(this, file, ...rest);
    };
    // execFile answers util.promisify with a function of its own.
    for (const key of Object.getOwnPropertySymbols(was)) Object.defineProperty(child[name], key, Object.getOwnPropertyDescriptor(was, key));
  }
  syncBuiltinESMExports();
}
