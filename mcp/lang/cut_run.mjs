// Starts the cutting table (auteur-capture.exe cut, capture/cut.cpp) for one request: a process of its own, a long film
// below normal priority, with at most 1 GB of memory, that ends with its answer. The capture helper that takes pictures goes on beside it.
import { spawn } from 'node:child_process';
import { HELPER, built } from '../capture.mjs';

export const MAX_MB = 1024;
const TRIES = 3;
// { done: the answer, stop() }. onFrame(frame, of) says how far it is. A process whose decoder got stuck ends by itself
// (endWhenStuck in cut.cpp) and the request is asked again: it hangs by chance, not by what is in the clip.
export function table(request, { onFrame, exe = HELPER } = {}) {
  if (exe === HELPER && !built()) throw new Error('the capture helper is not built (run capture\\build.bat)');
  let p, stopped = false;
  const once = () => new Promise((resolve, reject) => {
    p = spawn(exe, ['cut'], { stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true });
    let said = '', wrong = '', answer = null;
    const read = line => {
      let m; try { m = JSON.parse(line); } catch { return; }
      if (m.frame !== undefined && m.of !== undefined && m.ok === undefined) onFrame?.(m.frame, m.of); else answer = m;
      // A helper from before the cutting table takes no notice of "cut" and waits for more.
      if (/unknown command "/.test(m.error ?? '')) { answer.error = 'the capture helper is older than the cutting table: build it again (capture\\build.bat)'; p.kill(); }
    };
    p.stdout.setEncoding('utf8').on('data', d => { said += d; let nl; while ((nl = said.indexOf('\n')) >= 0) { read(said.slice(0, nl)); said = said.slice(nl + 1); } });
    p.stderr.setEncoding('utf8').on('data', d => { wrong = (wrong + d).slice(-500); });
    p.stdin.on('error', () => {});
    p.on('error', e => reject(new Error(`the cutting table did not start: ${e.message}`)));
    p.on('close', code => (answer?.ok ? resolve(answer) : reject(Object.assign(new Error(answer?.error ?? `the cutting table ended (exit code ${code})${wrong.trim() ? `: ${wrong.trim()}` : ''}`), { stuck: !!answer?.stuck }))));
    p.stdin.write(JSON.stringify({ maxMB: MAX_MB, ...request }) + '\n');
  });
  const done = (async () => {
    for (let n = 1; ; n++) try { return await once(); } catch (e) {
      if (!e.stuck || stopped) throw e;
      if (n === TRIES) throw new Error(`${e.message}, ${TRIES} times`);
    }
  })();
  return { done, stop: () => { stopped = true; p.kill(); return done.catch(() => {}); } };
}
export const ask = request => table(request).done;
