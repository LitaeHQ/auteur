// Runs a GTA-language script from a terminal: node tools/gta-run.mjs "<code>" [seconds] [--out <file>]
// The simulator's side of it, without a game: tools/sim-run.mjs.
// The code can also be a file path ending in .js: file.read("data.json") in it then counts from its folder. A result over 6,000 characters is cut on the screen, by this tool and
// not by the server: the last line then says how long it was and which file has all of it. --out writes the whole
// result to a file of your choice, whatever its length.
import { printRun, runArguments } from './lib/run-print.mjs';
import { LanguageHost } from '../mcp/lang/host.mjs';
const { code, file, seconds, out } = runArguments(process.argv.slice(2));
const host = new LanguageHost();
const r = await host.run(code, { file, timeoutMs: seconds * 1000, whole: true }).catch(e => ({ ok: false, error: e.message, logs: [], said: [], images: [] }));
await printRun(r, { out });
process.exit(0);
