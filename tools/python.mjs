// The local Python 3 command, for tools and tests that reopen their output with Python libraries.
// `python3` is not on PATH in a normal Windows install (only the Microsoft Store stub, which exits 9009),
// where Python answers to `python` or the `py` launcher instead. AUTEUR_PYTHON names one explicitly.
// The first command that runs Python 3 wins; with none, `python3` is returned so callers fail or skip as before.
import { spawnSync } from 'node:child_process';

let found;
export function python() {
  if (found) return found;
  const named = process.env.AUTEUR_PYTHON;
  const candidates = named ? [named] : process.platform === 'win32' ? ['python', 'py', 'python3'] : ['python3', 'python'];
  for (const cmd of candidates) {
    const r = spawnSync(cmd, ['-c', 'import sys; sys.exit(0 if sys.version_info[0] == 3 else 1)'],
      { timeout: 300000, windowsHide: true, stdio: 'ignore' });
    if (!r.error && r.status === 0) return (found = cmd);
  }
  return (found = named || 'python3');
}
