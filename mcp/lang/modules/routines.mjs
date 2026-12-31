// Scripts, missions and rules that go on without the script that began them: until this server ends, or, with stay, as long as the
// game runs and without any agent (mcp/resident/).
import { aName, oneOrAll } from '../given.mjs';

export const api = [
  { name: 'routines.start', sig: 'routines.start(name, code: text | function, { stay = false, with: object, for: ms, undo: text | function, replace = false } = {})', returns: '{ name, kind, state, stays, value? }', changes: 'what the script does',
    tags: ['keep running after the chat closes', 'stay in the game', 'make it stay', 'permanent', 'mod', 'make a mod', 'goes on without you', 'keep it going when i close this', 'background script', 'forever', 'always', 'every night', 'from now on', 'run in the background', 'resident', 'persist'],
    summary: 'Start a script of its own that goes on when this one has ended. stay: true: it goes on as long as the game runs, also when the agent, its chat and this server are closed. code: a function, or the text of a script. It begins without the variables of this script: hand over what it needs as with: { car }, and read given.car in it. '
      + 'for: at most so many ms. undo: a function or text run when it is stopped, for what is not a thing in the world (the weather, a setting). It waits in a loop of its own: while (true) { await until(condition, { timeout: 600000, soft: true }); ... }. '
      + 'One that fails is started again twice, and what it had made is taken away first; at the third failure within ten minutes it is switched off, and routines.list() says why. The same goes for too much memory or processor time. Also with stay: true: mission.play, game.every, game.when; for a rule that only calls natives those cost nothing. Six scripts and missions can stay at once. The player ends everything that stays by holding Backspace for three seconds.',
    example: 'const r = await routines.start("night lights", async () => { while (true) { const { hours } = await game.clock(); const car = await me.vehicle(); if (car && (hours >= 21 || hours < 6)) await car.lights({ on: true }); await sleep(5000); } }, { stay: true }); const all = await routines.list(); await routines.stop("night lights"); return [r, all.length]' },
  { name: 'routines.list', sig: 'routines.list(name?)', returns: '[{ name, kind: "script" | "mission" | "rule", stays, state: "running" | "finished" | "stopped" | "off" | "lost" | "saved", by, since, seconds, error?, owns: { ped: 2, jobs, entities }, uses: { processorPct, memoryMB, requestsPerS }, mission?, fires?, logs }]',
    tags: ['what is still running', 'what stays', 'who made this', 'running mods', 'background scripts', 'active rules', 'what did the last agent leave', 'list mods'],
    summary: 'Everything that goes on by itself, also what other agents and earlier chats left: who began it and when, its state, its last error, and what it owns in the world. off: it was switched off, error says why. lost: the program that kept it was ended from outside while the game went on. saved: it stayed in the last game; routines.again(name) starts it in this one. '
      + 'Do not end or change what somebody else left there unless the user asks. For the jobs in the game with their results: game.jobs().',
    example: 'return (await routines.list()).map(r => [r.name, r.state, r.owns])' },
  { name: 'routines.stop', sig: 'routines.stop(name?, { keep = false } = {})', returns: '{ name, state, removed, left? } or a list of them', changes: 'ends it, and takes away what it made',
    tags: ['stop the mod', 'end what stays', 'stop everything', 'turn it off', 'remove the mod', 'kill switch', 'switch off all mods'],
    summary: 'End what goes on by itself, whoever began it: a script, a mission, a rule. The people, cars, things, marks and jobs it made go with it (left names what the game kept, such as the car the player sits in), and its undo runs; keep: true leaves them in the world. Without a name: everything that stays in the game. Weather, time, money and changes to what was there before stay as they are unless its undo puts them back.',
    example: 'await game.every(1000, [["GET_GAME_TIMER"]], { stay: true, name: "beat" }); return await routines.stop("beat")' },
  { name: 'routines.again', sig: 'routines.again(name?)', returns: '[{ name, state, error? }]', changes: 'starts it again',
    tags: ['bring back my mods', 'start it again', 'after a restart', 'restore what was running', 'resume the mod', 'same mods as yesterday'],
    summary: 'Start anew what stayed before: something switched off or stopped in this game, something lost, or what stayed in the last game. Without a name: all of it. A mission begins at its first stage. What names a car or person of a game that is gone cannot begin again, and says so. By itself nothing begins again after a restart of the game, unless the player said yes: setup.prefer({ stays: "every game" }).',
    example: 'return (await routines.list()).some(r => r.state === "saved") ? await routines.again() : "nothing is saved"' },
];

// A function or a text as the script it becomes, with what it was given.
const HANDLE = /0x[0-9a-f]{4,16}:0x[0-9a-f]+/i;

export function install(ctx) {
  const { E, s, GtaError, Entity, handleOf } = ctx;
  const only = (opts, keys, call) => { const no = Object.keys(opts).filter(k => !keys.includes(k)); if (no.length) throw new GtaError(`${call} has no option ${no.join(', ')}. It takes ${keys.join(', ')}.`); };
  const plain = async v => (v instanceof Entity ? { $entity: String(await handleOf(v)) } : Array.isArray(v) ? await Promise.all(v.map(plain)) : typeof v === 'function' ? Promise.reject(new GtaError('routines.start: with holds data and entities, no functions.')) : v && typeof v === 'object' ? Object.fromEntries(await Promise.all(Object.entries(v).map(async ([k, x]) => [k, await plain(x)]))) : v);
  const REVIVE = 'const revive = async v => v && typeof v === "object" ? typeof v.$entity === "string" ? await entity(v.$entity) : Array.isArray(v) ? await Promise.all(v.map(revive)) : Object.fromEntries(await Promise.all(Object.entries(v).map(async ([k, x]) => [k, await revive(x)]))) : v;';
  const bodyOf = (code, given, call) => {
    if (typeof code !== 'function' && (typeof code !== 'string' || !code.trim())) throw new GtaError(`${call}: code is a function, async () => { ... }, or the text of a script.`);
    const head = given === undefined ? '' : `const given = await (async () => { ${REVIVE} return await revive(${JSON.stringify(given)}); })(); `;
    if (typeof code === 'string') return head + code;
    const src = code.toString(), fn = /^(async\s*)?(\(|function\b|[\w$]+\s*=>)/.test(src) ? src : `async function ${src.replace(/^async\s+/, '')}`;
    return `${head}return await (${fn})(${given === undefined ? '' : 'given'})`;
  };
  // A variable of the script around it is the one thing a function loses on the way.
  const lostVariable = (e, code) => (typeof code === 'function' && /is not defined|there is no .* here|not a name/i.test(e.message) ? new GtaError(`${e.message} A script of its own begins without the variables of this one: routines.start(name, async given => { given.car ... }, { with: { car } }).`) : new GtaError(e.message));
  const told = r => ({ ...r, stays: r.stays ?? true });
  const routines = {
    async start(name, code, opts = {}) {
      aName(name, 'routines.start', 'the name it is listed and stopped by', GtaError); only(opts, ['stay', 'with', 'for', 'undo', 'replace'], 'routines.start');
      const { stay = false, with: given, for: forMs, undo, replace = false } = opts;
      if (forMs !== undefined && !(forMs >= 1000)) throw new GtaError('routines.start: for is milliseconds, 1000 or more.');
      const data = given === undefined ? undefined : await plain(given), body = bodyOf(code, data, 'routines.start'), back = undo === undefined ? null : bodyOf(undo, data, 'routines.start: undo');
      if (!stay) {
        if (E.routines.get(name)?.state === 'running' && !replace) throw new GtaError(`"${name}" runs already. routines.stop("${name}") ends it; replace: true puts this one in its place.`);
        if (undo !== undefined) throw new GtaError('routines.start: undo goes with stay: true.');
        E.start(String(name), body, { folder: s.folder, ...(forMs ? { timeoutMs: forMs } : {}) });
        return { name, kind: 'script', state: 'running', stays: `until this server ends${forMs ? '' : ', 30 minutes at most'}; stay: true goes on without it` };
      }
      const handles = HANDLE.test(body) || HANDLE.test(back ?? '');
      try { return await E.stays.keep({ kind: 'script', name: String(name), spec: { code: body, ...(s.folder ? { folder: s.folder } : {}) }, undo: back, forMs: forMs ?? null, replace, ...(handles ? { again: false, why: 'it names a car, person or thing of this game, so it cannot begin again in the next' } : {}) }); }
      catch (e) { throw lostVariable(e, code); }
    },
    async list(name) {
      const all = [...E.listRoutines().map(r => ({ name: r.name, kind: /^mission /.test(r.name) ? 'mission' : 'script', stays: false, state: r.state, by: 'this session', seconds: r.seconds, ...(r.result && !r.result.ok ? { error: r.result.error } : {}), logs: r.logs })), ...(await E.stays.list()).map(told)];
      return name === undefined ? all : all.filter(r => r.name === String(name));
    },
    async stop(...args) {
      const bare = args.length === 1 && args[0] && typeof args[0] === 'object', name = bare ? undefined : oneOrAll(args, 'routines.stop', 'the name of what is to end (routines.list() has them)', GtaError, 'everything that stays in the game'), opts = (bare ? args[0] : args[1]) ?? {};
      only(opts, ['keep'], 'routines.stop');
      return await E.stopRoutine(name, opts);
    },
    async again(...args) {
      const name = oneOrAll(args, 'routines.again', 'the name of what stayed', GtaError, 'all of it');
      const there = await E.stays.list();
      if (!there.some(r => r.state !== 'running')) { if (name === undefined) return []; throw new GtaError(`Nothing called "${name}" is on file.${there.length ? ` There is: ${there.map(r => `${r.name} (${r.state})`).join(', ')}.` : ''}`); }
      const out = await E.stays.ask('again', { names: name === undefined ? null : [].concat(name).map(String) }, { start: true, timeout: 180000 });
      if (typeof name === 'string' && out[0]?.state === 'failed') throw new GtaError(out[0].error);
      return out;
    },
  };
  return { globals: { routines } };
}

const beat = 'await game.every(100, [["GET_GAME_TIMER"]], { stay: true, name: NAME })';
export const checks = [
  { name: 'what stays is listed with who made it and what it owns, is not swept away in passing, and takes its own back when it is stopped', changes: true, in: ['sim', 'game'], timeoutS: 60, code: `
    const p = await me.pos(), at = [p[0] + 12, p[1] + 12, p[2]];
    await routines.stop("check stays").catch(() => {});
    const r = await routines.start("check stays", async given => { const c = await spawn.vehicle("emperor", { at: given.at, inside: false, keepPrevious: true }); await c.name("stays car"); log("made"); while (true) await sleep(1000); }, { stay: true, with: { at } });
    const car = await until(async () => entity("stays car").catch(() => null), { timeout: 15000 });
    const [row] = await routines.list("check stays"); log(row);
    await expect("it runs, with its maker, its time and its car", r.state === "running" && row.state === "running" && row.by && row.since && row.owns.vehicle === 1);
    const no = await car.delete(), swept = await world.clear({ radius: 40, center: at }); log(no, swept);
    await expect("another script neither deletes its car in passing nor sweeps it away, and is told whose it is", no.state === "refused" && /check stays/.test(no.reason) && swept.keptStays === 1 && await car.exists());
    let twice = "it began"; try { await routines.start("check stays", async () => {}, { stay: true }); } catch (e) { twice = e.message; }
    await expect("the same name is not taken twice", /stays in the game already/.test(twice));
    const end = await routines.stop("check stays"); log(end);
    await expect("stopped, its car is gone", end.state === "stopped" && end.removed === 1 && !(await car.exists()));
    return true` },
  { name: 'a rule that stays is held beyond two hours, and one without stay says that it was cut to two', in: ['sim', 'game'], timeoutS: 40, code: `
    const cut = await game.every(1000, [["GET_GAME_TIMER"]], { for: 18000000, name: "check cut" }); await game.stopJob("check cut");
    await expect("without stay the answer says two hours", cut.forMs === 7200000 && /two hours/.test(cut.limited));
    const r = ${beat.replace('NAME', '"check beat"')}; await sleep(2500);
    const [row] = await routines.list("check beat"), all = await game.stopJob(); log(r, row, all);
    await expect("it runs, and stopping every job leaves it", row.state === "running" && row.ticks > 3 && (await game.job("check beat")).state === "running");
    let no = "it was stopped"; try { await game.stopJob("check beat"); } catch (e) { no = e.message; }
    await expect("its job is not ended by name either, and the way to end it is told", /routines\\.stop/.test(no));
    await routines.stop("check beat"); await expect("stopped, its job is over", (await game.job("check beat")).state === "stopped"); return true` },
  { name: 'a script that stays and fails is told at once, and nothing is left of it', in: ['sim', 'game'], timeoutS: 40, code: `
    const car = 5; let said = "it stays"; try { await routines.start("check wrong", async () => { await sleep(10); return car + 1; }, { stay: true }); } catch (e) { said = e.message; } log(said);
    return /does not stay/.test(said) && /with: \\{ car \\}/.test(said) && !(await routines.list("check wrong")).length` },
];
