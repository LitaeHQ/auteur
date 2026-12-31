// vision.check: a verdict on what the game shows now, in one call. It finds the people and things a sentence names,
// takes a quick look (vision_judge.mjs records it), says what is right, what is wrong, where, and which code repairs it.
// What only an eye can tell comes back as one question with the smallest picture that answers it: vision.answer folds
// the answer in. vision.repair runs the repairs and looks again. The deciding is in ../judge, without the game.
import fs from 'node:fs';
import path from 'node:path';
import { decodePng } from './capture.mjs';
import * as captureHelper from '../../capture.mjs';
import { axesFromRotation, obbCorners } from './spatial.mjs';
import { viewOf, project, bonePoints, decide, measure } from '../judge/decide.mjs';
import { claimsOf } from '../judge/sentence.mjs';
import { searchClips } from '../../knowledge/clips_index.mjs';
import { stateOf } from '../judge/state.mjs';
import { groundOf } from '../judge/ground.mjs';
import { PLACES } from '../judge/words.mjs';
import { judged, verdictOf, eyePicture } from '../judge/verdict.mjs';

const VERDICT = '{ verdict: "right" | "wrong" | "look", right: [text], wrong: [{ what, why, where?: [left, top, right, bottom], atS?, repair?, by? }], ask?: { question, items: [{ n, text }] }, id, cast, ms, notes? }';
export const api = [{
  name: 'vision.check', sig: 'await vision.check(sentence?, { cast: object, seconds = 0, act, perSecond = 6, attach = true, dir } = {})',
  returns: VERDICT, changes: 'hides each of the cast for a moment, and shows them again',
  tags: ['vision', 'check', 'verdict', 'does it look right', 'is the picture right', 'what is wrong with the picture', 'check the shot', 'check the clip', 'check the scene', 'looks broken', 'floating', 'frozen', 'sliding feet', 't-pose', 'mood', 'expression', 'gesture', 'clothes', 'light', 'framing', 'headroom', 'horizon', 'verify the scene', 'how do I fix the picture'],
  summary: 'Does the game show what the sentence says, and does nothing look broken? One call on the view as it is now: no take to build, no cast to name. It finds the people, vehicles and things the sentence names (what Auteur made first), looks for about a second and answers short: right lists what holds; wrong what does not, why, where in the picture (0 to 1), and repair, code that puts it right as it stands. verdict "right": everything said and expected holds. "wrong": see wrong. "look", or an ask beside something wrong: the rest only an eye can tell: ask.question is about the attached picture (cut to what matters); look at it and call vision.answer(id, { 1: "yes", 2: "no" }). ' +
    'It decides faces and moods, crossed arms, pointing, poses, clothes and their colours, open doors, lights, dirt, colours, how many, where things stand to each other, day, night, weather, warm, dark and black and white pictures, close, wide, from above, left, right, how the camera moves, walking, running, stopping, falling. It always looks for what nobody asks for and everybody sees: floating, sunk in, inside something, arms straight out, missing head, flat tyres, see-through, upside down, covered, cut off, too small, too dark, a hanging horizon, the camera in the bodywork; in a clip gliding, walking on the spot, frozen, jumps. ' +
    'For what happens give seconds, and act (an async function) that lets it happen while it records. cast: { woman: entity, car: entity } when it should not search by itself. Without a sentence it only looks for what is broken in what Auteur made in view. shot, capture.clip, film.shoot and prefab.build take shows: "sentence" and carry the same verdict.',
  example: 'const p = await me.pos(); const car = await spawn.vehicle("sultan", { inside: false, at: [p[0] + 6, p[1], p[2]] }); await car.paint("red"); await cam.lookAt(car, { distance: 7, angleDeg: 40, height: 1.5 }); await sleep(800); try { const v = await vision.check("a red car with its hood open"); return v.verdict === "wrong" ? await vision.repair(v) : v } finally { await cam.release() }',
}, {
  name: 'vision.answer', sig: 'await vision.answer(verdict | id, { 1: "yes" | "no", 2: ..., broken?: text })', returns: VERDICT,
  tags: ['vision', 'answer', 'look at the picture', 'eye', 'verdict', 'yes or no'],
  summary: 'Your eyes for what vision.check cannot measure. It answered verdict "look" with a question and a picture; say yes or no to each numbered item, and in broken what looks broken, if anything. Gives the whole verdict back with your answers in it, and the repair of what you said no to where there is one. Works from a later script too: the id is enough.',
  example: 'const v = await vision.check("the woman stands on the beach"); if (!v.ask) return v; return await vision.answer(v.id, { 1: "yes" })',
}, {
  name: 'vision.repair', sig: 'await vision.repair(verdict | id, { rounds = 3, attach = true } = {})', returns: '{ did: [text], failed?: [text], verdict: ' + 'the verdict of a new look }',
  tags: ['vision', 'repair', 'fix the picture', 'put it right', 'correct the scene', 'fix what is wrong'], changes: 'what the verdict says is wrong: places, poses, clothes, light, clock, weather, camera',
  summary: 'Run what vision.check named as repairs, things first, then light, then the camera, and look again with the same sentence. For a clip the scene is set back and what should have happened is done while it records again. rounds: how often at most. Read a repair first (verdict.wrong[0].repair) when you want to do only one of them: it is plain code.',
  example: 'const v = await vision.check("a red car on the road"); return v.verdict === "wrong" ? await vision.repair(v) : v',
}, {
  name: 'vision.frame', sig: 'await vision.frame(entity | [entities], { size = 0.62, side = "middle" | "left" | "right", from: "front" | "above" | "below", close = false | "waist", keep = false, fov = 40 } = {})', returns: '{ pos, target, fov, clear, tried, state }',
  tags: ['camera', 'frame', 'framing', 'compose', 'clear view', 'portrait', 'nothing in the way', 'headroom', 'horizon', 'find a good camera position'], changes: 'camera',
  summary: 'Put the camera where all of them show: whole, level, nothing in between, large enough (size: the part of the picture they take), with room over the head. It keeps to the side the camera looks from now, or a person\'s front, and goes round or higher only when something is in the way. side puts them off the middle, close is a head and shoulders portrait ("waist": from the hips up), from: "above" looks down on them, keep: true never goes round. The camera stays until cam.release().',
  example: 'const w = await spawn.ped("s_f_x_aa_officeworkermid_00", { hold: true }); await sleep(600); const f = await vision.frame(w); await shot(); await cam.release(); return f',
}, {
  name: 'vision.settle', sig: 'await vision.settle(entity)', returns: '{ movedM, gapM, state }', changes: 'position', required: ['state'],
  tags: ['on the ground', 'floating', 'set it down', 'stand on the floor', 'straight down'],
  summary: 'Set a thing down on what is under it, whatever way it was turned, at once and without letting it fall: straight down (or up) until its lowest side touches. A vehicle or a person stands better with vision.repair. place.settle lets it fall instead.',
  example: 'const p = await me.pos(); const c = await spawn.model("prop_am_con_crate_01a", { at: [p[0] + 2, p[1], p[2] + 0.6] }); await c.freeze(true); return await vision.settle(c)',
}, {
  name: 'vision.bring', sig: 'await vision.bring(entity | [entities], "beach" | "grass" | "water" | "street" | "indoors" | "bar" | ..., { far = 90 } = {})', returns: '{ at, place?, ground, camera, state, reason? }', changes: 'positions, the player, camera', required: ['state'],
  tags: ['bring them to', 'move the scene', 'to the beach', 'on the grass', 'on a lawn', 'indoors', 'in a bar', 'at the water', 'by the sea', 'another place', 'relocate', 'move everybody', 'somewhere else'],
  summary: 'Take people, vehicles and things that stand together to another kind of place, as they stand to each other and to the camera: onto sand or grass, to the water, onto a street, indoors, or to a kind of venue (bar, shop, hotel, gas station). The nearest level spot with room for all of them is taken: within far metres of where they are, else at the nearest such place of the map. The player goes along and stands behind the camera, which shows them all, with the sea behind them where there is one.',
  example: 'const w = await spawn.ped("s_f_x_aa_officeworkermid_00", { hold: true }); await sleep(600); const r = await vision.bring(w, "beach"); await shot(); await cam.release(); return r',
}, {
  name: 'Ped.pointAt', sig: 'await ped.pointAt(entity | [x, y, z], { arm = "auto" | "left" | "right" } = {})', returns: '{ arm, offDeg, state }', changes: 'ped', required: ['state'],
  tags: ['point', 'point at', 'point an arm at', 'gesture', 'show the way', 'finger'],
  summary: 'Stretch an arm out at something, and read back from the bones how many degrees it is off. Goes on top of what the ped plays and stays until ped.unpose(). Somebody who would have to point backwards is turned round first.',
  example: 'const m = await spawn.ped("s_m_x_aa_officeworkermid_00", { hold: true }); await sleep(600); const p = await m.pos(); const r = await m.pointAt([p[0] + 5, p[1] + 5, p[2]]); return r',
}];

const D = Math.PI / 180, r2 = v => Math.round(v * 100) / 100, r3 = v => Math.round(v * 1000) / 1000, dist = (a, b) => Math.hypot(...a.map((v, i) => v - b[i])), sub = (a, b) => a.map((v, i) => v - b[i]), dot = (a, b) => a.reduce((s, v, i) => s + v * b[i], 0);
export const checks = [{
  name: 'vision.check: a red car is right, a blue one is wrong with a repair, and the repair makes it right', in: ['game'], changes: true,
  code: `const car = await spawn.vehicle("sultan", { inside: false }), hour = await game.clock(); try { await game.setClock(13, 0); await car.paint("blue"); await cam.steady(); const f = await vision.frame(car); log(f); await expect("the camera has a clear view", f.state === "verified" && f.clear > 0.8);
const v = await vision.check("a red car by day", { cast: { car } }); log(v); await expect("the wrong colour is found, with where and a repair", v.verdict === "wrong" && v.wrong.some(w => /red/.test(w.what) && w.repair && w.where));
const r = await vision.repair(v); log(r.did, r.failed, r.verdict); await expect("after the repair the colour is right", !!r.verdict && !r.verdict.wrong.some(w => /red/.test(w.what)));
const sh = await shot({ shows: "a red car" }); log(sh.verdict); return !!sh.verdict && !sh.verdict.wrong?.some(w => /red/.test(w.what)); } finally { await cam.release().catch(() => {}); await car.delete().catch(() => {}); await game.setClock(hour.hours, hour.minutes).catch(() => {}); }`,
}, {
  name: 'ped.pointAt: an arm points within 15 degrees of a place beside and in front', in: ['game'], changes: true,
  code: `const p = await me.pos(), m = await spawn.ped("s_m_x_aa_officeworkermid_00", { at: [p[0] + 3, p[1], p[2]], hold: true }); try { await sleep(900); const q = await m.pos(), h = await m.heading() * Math.PI / 180, got = [];
for (const off of [-60, 0, 60]) { const a = h + off * Math.PI / 180; got.push(await m.pointAt([q[0] - 6 * Math.sin(a), q[1] + 6 * Math.cos(a), q[2] + 0.4])); } log(got); return got.every(g => g.state === "verified" && g.offDeg <= 15); } finally { await m.delete().catch(() => {}); }`,
}, {
  name: 'vision.check: a sentence that is none, an unknown option and an answer without a question are refused', in: ['sim'],
  code: `const said = []; for (const f of [() => vision.check(5), () => vision.check("a car", { second: 3 }), () => vision.answer("nothing-there", { 1: "yes" }), () => vision.repair({}), () => vision.frame("car")]) try { await f(); said.push("went through"); } catch (e) { said.push(e.message); }
log(said); return /in words/.test(said[0]) && /no option "second"/.test(said[1]) && said.slice(2).every(m => m !== "went through");`,
}, {
  name: 'vision.settle: a crate that hangs still in the air stands on what is under it', in: ['game'], changes: true,
  code: `const p = await me.pos(), c = await spawn.model("prop_am_con_crate_01a", { at: [p[0] + 2, p[1], p[2] + 0.8] }); try { await c.freeze(true); const a = await c.pos(), r = await vision.settle(c), b = await c.pos(); log(r, a, b);
return r.state === "verified" && a[2] - b[2] > 0.3 && Math.hypot(a[0] - b[0], a[1] - b[1]) < 0.05; } finally { await c.delete().catch(() => {}); }`,
}, {
  name: 'vision.bring: somebody is taken to the beach, the player along with them', in: ['game'], changes: true, timeoutS: 120,
  code: `const home = await me.pos(), w = await spawn.ped("s_f_x_aa_officeworkermid_00", { hold: true }); try { await sleep(600); const from = await w.pos(), r = await vision.bring(w, "beach"), at = await w.pos(), mine = await me.distance(w); log(r, from, at, mine);
await expect("it says so, and they went", r.state === "verified" && Math.hypot(at[0] - from[0], at[1] - from[1]) > 5); await expect("they stand where it says", Math.hypot(at[0] - r.at[0], at[1] - r.at[1]) < 3); return mine < 40; } finally { await cam.release().catch(() => {}); await w.delete().catch(() => {}); await me.teleport(home); }`,
}, {
  name: 'vision.answer: what only an eye can tell is asked, and a no makes the verdict wrong', in: ['game'], changes: true,
  code: `const p = await me.pos(), w = await spawn.ped("s_m_x_aa_officeworkermid_00", { at: [p[0] + 3, p[1], p[2]], hold: true }); try { await sleep(600); await vision.frame(w); const v = await vision.check("a man who looks proud of himself", { cast: { man: w } }); log(v.verdict, v.ask);
await expect("it asks", v.verdict === "look" && !!v.ask && !!v.id); const no = await vision.answer(v.id, { 1: "no" }); log(no.verdict, no.wrong); return no.verdict === "wrong"; } finally { await cam.release().catch(() => {}); await w.delete().catch(() => {}); }`,
}, {
  name: 'vision.frame: a person and a car are taken as they are, and the camera stands before them', in: ['sim'], changes: true,
  code: `const p = await me.pos(), w = await spawn.ped("s_f_x_aa_officeworkermid_00", { at: [p[0], p[1] + 6, p[2]], hold: true }), car = await spawn.vehicle("sultan", { inside: false, at: [p[0] + 9, p[1] + 9, p[2]] }), got = [];
try { for (const e of [w, car]) got.push(await vision.frame(e)); log(got); return got.every(f => f.pos?.length === 3 && f.target?.length === 3); } finally { await cam.release().catch(() => {}); await w.delete().catch(() => {}); await car.delete().catch(() => {}); }`,
}];

export function install(ctx) {
  const { globals, GtaError, s, Entity, sleep, handleOf } = ctx, g = globals, J = () => ctx.judging, batch = c => g.native.batch(c);
  const fail = m => { throw new GtaError(m); }, known = (o, list, name) => { for (const k of Object.keys(o)) if (!list.includes(k)) fail(`${name}: no option "${k}". It takes ${list.join(', ')}.`); };
  const outDir = async () => (await g.capture.status()).outDir;
  const camNow = async () => { const { row } = J(); return (await row({})).cam; };

  // ---- who the sentence is about ----
  // What Auteur made or a script named and is in view, then what else is there of the kinds the sentence asks for.
  async function inView(all) {
    const cam = await camNow(), view = viewOf(cam), out = [];
    if (!all.length) return { cam, view, out }; const r = await batch(all.flatMap(e => [['DOES_ENTITY_EXIST', e], ['GET_ENTITY_COORDS', e, false], ['GET_ENTITY_TYPE', e]]));
    all.forEach((e, i) => { if (!r[3 * i]) return; const p = r[3 * i + 1], q = project(view, p), d = dist(p, cam.pos); if (d < 4 || (q && q[0] > -0.35 && q[0] < 1.35 && q[1] > -0.5 && q[1] < 1.5)) out.push({ e, p, d, q, type: r[3 * i + 2], off: q ? Math.hypot(q[0] - 0.5, q[1] - 0.5) : 2 }); });
    return { cam, view, out };
  }
  async function find(sentence) {
    const cam = await camNow(), made = await g.world.find({ near: cam.pos, within: 150, limit: 64 }).catch(() => []), mine = (await inView([...made])).out.sort((a, b) => a.off - b.off).slice(0, 14);
    const { castOf } = J(), cast = {}, count = new Map(), labels = [], given = {};
    const keyOf = async (list) => { const tmp = Object.fromEntries(list.map((x, i) => ['x' + String.fromCharCode(97 + (i >> 4), 97 + (i & 15)), x.e])), facts = list.length ? await castOf(tmp, { many: true, light: true }) : {}; return Object.values(facts).map((c, i) => ({ ...list[i], c })); };
    const label = ({ e, c }) => { const n = typeof e.name === 'string' && /^[a-z][a-z0-9 _-]*$/i.test(e.name) ? e.name.toLowerCase().replace(/[_-]/g, ' ') : null; if (n) return n; return c.kind === 'ped' ? c.animal || (c.gender === 'female' ? 'woman' : 'man') : c.kind === 'vehicle' ? c.type || 'car' : c.words.at(-1) || 'thing'; };
    const add = x => { const w = label(x); labels.push({ ...x, w }); count.set(w, (count.get(w) || 0) + 1); };
    for (const x of await keyOf(mine)) add(x);
    const name = () => { const n = new Map(); for (const k of Object.keys(cast)) delete cast[k]; for (const x of labels) { const i = (n.get(x.w) || 0) + 1; n.set(x.w, i); x.key = count.get(x.w) > 1 ? `${x.w} ${i}` : x.w; cast[x.key] = { ...x.c, called: [] }; given[x.key] = x.e; } }; name();
    let said = claimsOf(sentence, cast);
    if (said.claims.some(c => !c.who && !c.unsure && c.kind === 'present' && c.want) || said.claims.some(c => c.kind === 'count' && c.whoAll.length < (c.n || 2))) {
      // Somebody or something of the sentence is not among them: look among all that is there.
      const w = await g.world.scan({ radius: 80 }).catch(() => null), have = new Set(labels.map(x => String(x.e.handle))), others = w ? [...w.peds, ...w.vehicles].filter(e => !have.has(String(e.handle))) : [];
      const near = (await inView(others)).out.filter(x => x.q && x.q[0] > 0 && x.q[0] < 1 && x.q[1] > 0 && x.q[1] < 1).sort((a, b) => a.off + a.d / 40 - b.off - b.d / 40).slice(0, 10);
      for (const x of await keyOf(near)) add(x); name(); said = claimsOf(sentence, cast);
    }
    const named = new Set(said.claims.flatMap(c => [c.who, c.with, ...(c.whoAll || []), ...(c.others || []), ...(c.of || []), ...(c.all || [])]).concat((said.meant || []).flat()).filter(k => cast[k]));
    // The rest of what was made stays in the record, so that what covers or touches somebody has a name.
    const pick = labels.filter(x => named.has(x.key)).slice(0, 8), rest = labels.filter(x => !named.has(x.key) && x.d < 40).slice(0, Math.max(0, 4 - pick.length)); if (!pick.length && !rest.length) return {};
    return Object.fromEntries([...pick.map(x => [x.key, x.e]), ...rest.map(x => [x.key, { entity: x.e, aside: true }])]);
  }

  // ---- the verdict ----
  const readPng = f => decodePng(fs.readFileSync(f)), idFile = id => path.join(id, 'check.json');
  const folder = async v => { const id = typeof v === 'string' ? v : v?.verdict?.id || v?.id; if (!id) fail('give the verdict of vision.check, or its id.'); const dir = path.isAbsolute(id) ? id : path.join(await outDir(), id); if (!fs.existsSync(idFile(dir))) fail(`no check called "${id}".`); return dir; };
  // A repair as it is read: the code, and for a clip what to do while it records again.
  const codeOf = r => r && (r.act ? `${r.code ? r.code + '; ' : ''}and while it records: ${r.act}` : r.code);
  async function tell(dir, C, attach, t0) {
    const T = JSON.parse(fs.readFileSync(path.join(dir, 'take.json'), 'utf8')), x = judged(T, f => readPng(path.join(dir, f)), C.sentence), v = verdictOf(x, C.sentence, C.answers), root = await outDir().catch(() => null);
    C.repairs = v.wrong.filter(w => w.repair).map(w => ({ ...w.repair, what: w.what })); C.results = x.results; if (v.ask) C.items = v.ask.items; fs.writeFileSync(idFile(dir), JSON.stringify(C));
    const out = { verdict: v.verdict, right: v.right, wrong: v.wrong.map(w => ({ ...w, ...(w.repair ? { repair: codeOf(w.repair) } : {}) })), id: root && path.dirname(dir) === path.resolve(root) ? path.basename(dir) : dir, cast: Object.keys(T.cast).filter(k => !T.cast[k].aside) };
    if (v.ask) { const pic = eyePicture(x, v.ask.items); fs.writeFileSync(path.join(dir, 'ask.png'), pic.png); if (attach) ctx.judging.attach(pic.png, v.ask.question.slice(0, 900)); out.ask = { question: v.ask.question, items: v.ask.items.map(({ n, text }) => ({ n, text })), picture: path.join(dir, 'ask.png') }; }
    if (T.notes?.length) out.notes = T.notes; out.ms = Math.round(performance.now() - t0); C.ms = out.ms; fs.writeFileSync(idFile(dir), JSON.stringify(C)); return out;
  }
  async function check(sentence, { cast, seconds = 0, act, perSecond, attach = true, dir, hide = true, film = false, until, ...rest } = {}) {
    const t0 = performance.now(); known(rest, ['cast', 'seconds', 'act', 'perSecond', 'attach', 'dir'], 'vision.check');
    if (sentence !== undefined && sentence !== null && (typeof sentence !== 'string' || !sentence.trim())) fail('vision.check(sentence): what it should show, in words.');
    if (s.offline || s.h?.simulator) fail('vision.check needs the game: the simulator has no picture.');
    if (!sentence) return await health();
    if (act && !seconds) seconds = 5; const who = cast || await find(sentence), found = Math.round(performance.now() - t0);
    // Nobody and nothing of it in view: a place, the weather or something of the map can still be right, and what is missing can be brought.
    const nobody = !Object.keys(who).length;
    // Fourteen pictures tell what happens in a clip, and are judged within a second; the state is read all the time anyway.
    const often = perSecond ?? Math.min(6, 14 / Math.max(1, seconds)), clips = await playing(sentence, who);
    const t = await J().take(who, { seconds, act, perSecond: often, quick: true, hide, ...(dir ? { dir } : {}) }, until || nobody ? { ...clips, ...(until ? { until } : {}), nobody } : clips);
    return await tell(t.dir, { sentence, seconds, perSecond: often, ...(film ? { film } : {}), found, taken: Math.round(performance.now() - t0) }, attach, t0);
  }
  // "Dances", "stretches": the game cannot say which clip somebody plays, but it says of a clip whether it plays. So the
  // clips its files have under that word are asked for, before and, in a clip, while it is recorded.
  const CLIP_WORDS = { 'push-ups': 'pushups', stretches: 'stretch', dances: 'dance', cheers: 'cheer', waves: 'wave', claps: 'clap', salutes: 'salute', talks: 'talk', smokes: 'smoke', drinks: 'drink', fights: 'fight', leans: 'lean', exercises: 'exercise' };
  async function playing(sentence, who) {
    const plain = Object.fromEntries(Object.entries(who).map(([n, v]) => [n, v instanceof Entity ? v : v?.entity]).filter(([, e]) => e instanceof Entity)), kinds = Object.fromEntries(Object.entries(plain).map(([n, e]) => [n, { kind: e instanceof ctx.Ped ? 'ped' : e.constructor.name === 'Vehicle' ? 'vehicle' : 'object', words: [], called: [], gender: null }]));
    const asked = claimsOf(sentence, kinds).claims.filter(c => c.kind === 'gesture' && CLIP_WORDS[c.is] && plain[c.who]); if (!asked.length) return null; const plays = {}, list = [];
    for (const c of asked) { const full = searchClips(CLIP_WORDS[c.is], { limit: 5000, clipsPerDict: 200 }).matches.flatMap(d => (d.clips || []).map(x => [d.dict, x.clip ?? x])), all = full.slice(0, 600); (plays[c.who] ??= {})[c.is] = { asked: all.length, all: all.length > 0 && all.length === full.length, clip: null }; for (const p of all) list.push([c, p, p.map(x => J().joaat(x))]); }
    const look = async () => { const r = await batch(list.map(([c, , [d, n]]) => ['IS_ENTITY_PLAYING_ANIM', plain[c.who], d, n, 1])).catch(() => []); r.forEach((on, i) => { if (on === true || on === 1) plays[list[i][0].who][list[i][0].is].clip ??= `${list[i][1][0]}@${list[i][1][1]}`; }); };
    await look(); return { plays, after: look };
  }
  async function answer(v, answers) {
    const t0 = performance.now(), dir = await folder(v); if (!answers || typeof answers !== 'object') fail('vision.answer(verdict, { 1: "yes", 2: "no" }): the number of each item of the question.');
    const C = JSON.parse(fs.readFileSync(idFile(dir), 'utf8')); for (const k of Object.keys(answers)) if (k !== 'broken' && !C.items?.some(q => String(q.n) === k)) fail(`vision.answer: there is no item ${k} in that question${C.items ? `; it has ${C.items.map(q => q.n).join(', ')}` : ''}.`);
    C.answers = { ...C.answers, ...answers }; return await tell(dir, C, false, t0);
  }
  const PUTS = /intent\.place\(\(await entity\("([^"]+)"\)\)|\(await entity\("([^"]+)"\)\)\.(?:sitOn|setPos|turn|\$\.SET_PED_INTO_VEHICLE)\(|const who = \(await entity\("([^"]+)"\)\)/g;
  const Run = Object.getPrototypeOf(async () => {}).constructor;
  const run = async code => { const names = Object.keys(g).filter(k => /^[a-z]\w*$/i.test(k)); return await new Run(...names, code)(...names.map(k => g[k])); };
  async function repair(v, { rounds = 3, attach = true, ...rest } = {}) {
    known(rest, ['rounds', 'attach'], 'vision.repair'); let dir = await folder(v); const did = [], failed = []; let now = null;
    for (let i = 0; i < rounds; i++) {
      const C = JSON.parse(fs.readFileSync(idFile(dir), 'utf8')), T = JSON.parse(fs.readFileSync(path.join(dir, 'take.json'), 'utf8')), seen = new Set(), list = (C.repairs || []).filter(r => !seen.has(r.code + r.act) && seen.add(r.code + r.act)).sort((a, b) => a.rank - b.rank || !!a.assumed - !!b.assumed), placed = new Set();
      if (!list.length) break; const acts = [];
      // What happens in a clip is set out for the place where they were: after a move it is done in the next round.
      const moves = list.some(r => /vision\.bring/.test(r.code || '')), across = list.some(r => r.across);
      // Who takes the place of another has a handle of their own: what is still to be done goes to them.
      const now_ = new Map(), to = code => [...now_].reduce((c, [old, h]) => c.replaceAll(old, h), code), made = async () => await g.world.find({ limit: 64, owner: 'auteur' }).catch(() => []);
      // What passes through the picture is seen by the camera as it stands: one that went to it would lose it again.
      for (const r of list) { if ((r.act && (acts.length || moves)) || (across && r.rank === 9)) continue;
        // Somebody is put in one place a round, first where the sentence has them: a second repair knows only where they stood.
        const puts = [...(r.code || '').matchAll(PUTS)].map(x => x[1] || x[2] || x[3]); if (r.rank === 3 && i < rounds - 1 && puts.length && puts.some(h => placed.has(h))) continue; puts.forEach(h => placed.add(h)); try {
        const had = r.replaces ? new Set((await made()).map(e => String(e.handle))) : null; if (r.code) await run(to(r.code));
        if (had) { const e = (await made()).find(e => !had.has(String(e.handle))); if (e) { now_.set(r.replaces, String(e.handle)); if (r.with) await run(`const car = await entity(${JSON.stringify(String(e.handle))}); ${r.with}`); } }
        if (r.act) acts.push(to(r.act)); did.push(r.say); } catch (e) { if (s.controller?.signal?.aborted) throw e; failed.push(`${r.say}: ${e.message}`); } }
      if (C.film) return { did, ...(failed.length ? { failed } : {}), verdict: null, note: 'this was a film: take it again with the same shows to see whether it is right now' };
      if (list.some(r => r.rank >= 6 && r.rank < 9)) { await sleep(1200); await g.cam.steady({ timeout: 11 }).catch(() => {}); } else await sleep(800);
      const cast = {}; for (const [n, c] of Object.entries(T.cast)) if (c.handle) { const e = await ctx.entity(now_.get(c.handle) ?? c.handle).catch(() => null); if (e && await e.exists?.().catch(() => false)) cast[n] = c.aside ? { entity: e, aside: true } : e; }
      // More people than before, or somebody gone: then it looks for them again.
      const fresh = list.some(r => r.rank === 4 || r.rank === 0 || /spawn\.model/.test(r.code || '')) || !Object.keys(cast).length; now = await check(C.sentence, { ...(fresh ? {} : { cast }), seconds: C.seconds, perSecond: C.perSecond, attach, ...(acts.length ? { act: async () => { for (const a of acts) await run(a); } } : {}) });
      if (now.verdict !== 'wrong' || !now.id) break; dir = await folder(now);
    }
    if (!now) return { did, ...(failed.length ? { failed } : {}), verdict: null, note: 'none of what is wrong has a repair this call knows: see wrong in the verdict' };
    return { did: [...new Set(did)], ...(failed.length ? { failed } : {}), verdict: now };
  }

  // Without a picture and a sentence: is anything Auteur made here broken? State and rays only, a fraction of a second.
  async function health(only) {
    const t0 = performance.now(), { row, probe, castOf } = J(), cam = await camNow(), made = only || await g.world.find({ near: cam.pos, within: 60, limit: 40, owner: 'auteur' }).catch(() => []), near = only ? only.map(e => ({ e })) : (await inView([...made])).out.sort((a, b) => a.d - b.d).slice(0, 8);
    const none = { verdict: 'right', right: [], wrong: [], id: null, cast: [], ms: 0 }; if (!near.length) return { ...none, ms: Math.round(performance.now() - t0) };
    const given = {}, n = {}; for (const { e } of near.slice(0, 8)) { const w = (typeof e.name === 'string' && /^[a-z][a-z0-9 _-]*$/i.test(e.name) && e.name) || (e.constructor?.name || 'thing').toLowerCase().replace('entity', 'thing'); n[w] = (n[w] || 0) + 1; given[n[w] > 1 ? `${w} ${n[w]}` : w] = e; }
    const cast = await castOf(given), st = await row(cast), hung = await batch(Object.values(cast).map(c => ['IS_ENTITY_ATTACHED', c.entity])), pr = await probe(cast, st), T = { width: 160, height: 90, still: true, cameraStill: true, cast, rows: [st], probes: [pr], frames: [{ t: st.t, file: 'none' }], solo: [], quiet: [], extra: await stateOf(ctx, cast, st, { near: true }) };
    const claims = []; Object.keys(cast).forEach((k, i) => { const c = cast[k], x = st.c[k]; if (!x?.p || x.vis === false || x.in) return; const free = !hung[i], g0 = pr.c[k]?.gap?.least, moving = false; void moving; for (const kind of ['posed', 'complete', 'grounded', 'solid', 'upright', 'lens']) { if (kind === 'posed' && (c.kind !== 'ped' || c.animal)) continue; if (!free && ['grounded', 'solid', 'upright'].includes(kind)) continue; if (kind === 'upright' && c.kind !== 'vehicle') continue; if (kind === 'grounded' && c.kind === 'object' && !(g0 > 0.04 && g0 < 0.5)) continue; if (kind === 'solid' && c.kind === 'object') continue; claims.push({ id: claims.length, kind, who: k, assumed: true, text: `${k} ${kind}` }); } });
    const blank = { width: 160, height: 90, channels: 3, px: Buffer.alloc(160 * 90 * 3, 90) }, m = measure(T, () => blank), results = decide(m, claims), v = verdictOf({ m, claims, said: { claims: [], notJudged: [] }, results }, '');
    const WORDS = { posed: 'has no pose', complete: 'is not drawn in full', grounded: 'does not stand on the ground', solid: 'sticks in something', upright: 'does not stand upright', lens: 'has the camera inside it' };
    return { verdict: v.wrong.length ? 'wrong' : 'right', right: [], wrong: v.wrong.map(w => ({ ...w, what: w.what.replace(/ (\w+)$/, (_, k) => ` ${WORDS[k] || k}`), ...(w.repair ? { repair: codeOf(w.repair) } : {}) })), id: null, cast: Object.keys(cast), ms: Math.round(performance.now() - t0) };
  }

  // ---- to another kind of place ----
  const WHERE = { beach: 'sand', sand: 'sand', grass: 'grass', lawn: 'grass', park: 'grass', field: 'grass', water: 'water', sea: 'water', shore: 'water', ocean: 'water', road: 'road', street: 'road', sidewalk: 'road', pavement: 'road', outside: 'road', outdoors: 'road', indoors: 'inside', inside: 'inside' };
  const VENUES = { sand: ['beach'], grass: ['park', 'golf course'], water: ['beach', 'marina'], inside: ['bar', 'diner or cafe', 'convenience store', 'clothes shop'], road: [] };
  const down = async pts => (await Promise.all(pts.map(q => g.world.raycast([q[0], q[1], q[2] + 25], [q[0], q[1], q[2] - 25], { flags: 'map' }).catch(() => null))));
  const waterZ = async pts => (await batch(pts.map(q => ({ name: 'GET_WATER_HEIGHT', args: [[q[0], q[1], q[2] + 4], { buf: 8 }] }))).catch(() => [])).map(r => r?.value ? r.bufs?.[0]?.floats?.[0] ?? null : null);
  // A level spot of that kind near c, open to the sky, with room for a group r metres wide: the nearest one.
  async function spotNear(c, kind, r, far) {
    const cand = []; for (let d = 0; d <= far; d += d < 24 ? 4 : 10) for (let i = 0, n = d ? 16 : 1; i < n; i++) cand.push([c[0] + d * Math.sin(2 * Math.PI * i / n), c[1] + d * Math.cos(2 * Math.PI * i / n), c[2]]);
    const hit = await down(cand), wet = kind === 'water' ? await waterZ(hit.map((h, i) => h?.pos || cand[i])) : null, road = kind === 'road' ? await batch(cand.map((q, i) => ['IS_POINT_ON_ROAD', hit[i]?.pos || q, 'none'])).catch(() => []) : null;
    const dry = hit.map((h, i) => h?.hit && !(wet && wet[i] !== null && wet[i] > h.pos[2] - 0.15) ? h.pos : null), is = i => kind === 'road' ? road[i] === true : kind === 'water' ? cand.some((q, k) => wet[k] !== null && (!hit[k]?.hit || wet[k] > hit[k].pos[2] + 0.1) && Math.hypot(q[0] - cand[i][0], q[1] - cand[i][1]) < 14 && dry[i][2] - wet[k] < 3) : groundOf(hit[i].material) === kind;
    const good = cand.map((q, i) => i).filter(i => dry[i] && Math.abs(dry[i][2] - c[2]) < 20 && is(i)).slice(0, 40);
    for (const i of good) {
      const p = dry[i], ring = Array.from({ length: 8 }, (_, k) => [p[0] + r * Math.sin(k * Math.PI / 4), p[1] + r * Math.cos(k * Math.PI / 4), p[2]]), round = await down(ring);
      if (!round.every(h => h?.hit && Math.abs(h.pos[2] - p[2]) < 0.35 + 0.12 * r && (['road', 'water'].includes(kind) || groundOf(h.material) === kind))) continue;
      const up = await Promise.all([p, ...ring].map(q => g.world.raycast([q[0], q[1], p[2] + 0.6], [q[0], q[1], p[2] + 7], { flags: 'map' }).catch(() => null))); if (!up.every(h => !h?.hit)) continue;
      // Nothing stands there either, a post or a crate, and a camera has room on one side at least.
      const side = await Promise.all([0.5, 1.3].flatMap(z => ring.map(q => g.world.raycast([p[0], p[1], p[2] + z], [p[0] + (q[0] - p[0]) * (r + 0.8) / r, p[1] + (q[1] - p[1]) * (r + 0.8) / r, p[2] + z], { flags: 'map,objects,vehicles' }).catch(() => null))));
      if (side.every(h => !h?.hit)) return p;
    }
    return null;
  }
  async function bring(what, where, { far = 90, ...rest } = {}) {
    known(rest, ['far'], 'vision.bring'); const list = Array.isArray(what) ? what : [what], word = String(where ?? '').toLowerCase().trim().replace(/^(?:to |at |in |on )?(?:the |a |an )?/, ''); if (!list.length || list.some(e => !(e instanceof Entity))) fail('vision.bring(entity | [entities], where): whom or what to bring.');
    const kind = WHERE[word] || (PLACES[word] ? 'venue' : null); if (!kind) fail(`vision.bring: where is one of ${Object.keys(WHERE).join(', ')}, or a kind of venue such as bar, shop, gas station, hotel.`);
    const { row, castOf } = J(), cast = await castOf(Object.fromEntries(list.slice(0, 16).map((e, i) => ['m' + 'abcdefghijklmnop'[i], e]))), st = await row(cast), all = Object.keys(cast).filter(k => st.c[k]?.p && !st.c[k].in); if (!all.length) fail('vision.bring: none of them is there.');
    const mid = [0, 1, 2].map(i => all.reduce((a, k) => a + st.c[k].p[i], 0) / all.length), wide = Math.max(...all.map(k => Math.hypot(st.c[k].p[0] - mid[0], st.c[k].p[1] - mid[1]) + (cast[k].kind === 'vehicle' ? 2.5 : 0.5)));
    // How high each stands over what is under it, so that it stands the same there.
    const over = {}; await Promise.all(all.map(async k => { const p = st.c[k].p, h = await g.world.raycast([p[0], p[1], p[2] + 0.1], [p[0], p[1], p[2] - 4], { flags: 'map' }).catch(() => null), usual = cast[k].kind === 'ped' ? 1 : cast[k].min ? -cast[k].min[2] : 0.5; over[k] = h?.hit && Math.abs(p[2] - h.pos[2] - usual) < 0.6 ? p[2] - h.pos[2] : usual; }));
    const inside = kind === 'inside' || (kind === 'venue' && !/station|marina|plaza|stadium|beach|park/.test(word)); let spot = inside || kind === 'venue' ? null : await spotNear(mid, kind, Math.max(1.5, wide), far), place = null, face = null;
    const home = spot ? null : await g.me.pos();
    if (!spot) {
      const kindsOf = kind === 'venue' ? [...new Set((await g.world.venues({ near: mid, limit: 400 })).map(v => v.kind))].filter(x => PLACES[word].test(x)) : VENUES[kind], at = (await Promise.all(kindsOf.map(x => g.world.venues({ kind: x, near: mid, limit: 3 }).catch(() => [])))).flat().sort((a, b) => a.distanceM - b.distanceM).slice(0, 4);
      // The venues called a beach are two parties 10 km away, with little sand: the beach me.goto knows comes first.
      if (['sand', 'water'].includes(kind)) at.unshift({ name: 'the beach', pos: 'the beach' });
      for (const v of at) {
        const got = await g.me.goto(inside ? v.name : v.pos, { arrive: inside ? 'inside' : kind === 'venue' ? 'entrance' : 'auto' }).catch(e => { if (s.controller?.signal?.aborted) throw e; return null; }); if (!got) continue; await sleep(1200); const p = await g.me.pos();
        if (inside) { if (!(await g.world.interior(p).catch(() => null))?.inside) continue; spot = [p[0], p[1], p[2] - 1]; } else spot = kind === 'venue' ? await spotNear([p[0], p[1], p[2] - 1], 'road', Math.max(1.5, wide), 40) || [p[0], p[1], p[2] - 1] : await spotNear([p[0], p[1], p[2] - 1], kind, Math.max(1.5, wide), 160);
        if (spot) { place = v.name; if (kind === 'venue' && !inside) face = v.pos; break; }
      }
    }
    if (!spot) { if (home) await g.me.teleport(home).catch(() => {}); return { state: 'failed', reason: `no ${word} with room for them was found near here` }; }
    // The side the camera takes: a clear line of sight, the water or the venue behind them, and as they stood before it.
    const eye = 1.1, reach = inside ? 7 : 14, dirs = Array.from({ length: 16 }, (_, i) => [Math.sin(i * Math.PI / 8), Math.cos(i * Math.PI / 8)]), free = await Promise.all(dirs.map(async d => { const a = [spot[0], spot[1], spot[2] + eye], h = await g.world.raycast(a, [a[0] + d[0] * reach, a[1] + d[1] * reach, a[2] + (inside ? 0 : 0.5)], { flags: 'map,objects' }).catch(() => null); return h?.hit ? h.distanceM : reach; }));
    const wetTo = kind === 'water' || word === 'beach' ? await waterZ(dirs.flatMap(d => [12, 30, 60].map(m => [spot[0] + d[0] * m, spot[1] + d[1] * m, spot[2]]))) : null, sea = i => wetTo ? [0, 1, 2].filter(m => wetTo[3 * i + m] !== null && wetTo[3 * i + m] > spot[2] - 6).length : 0, old = [st.cam.pos[0] - mid[0], st.cam.pos[1] - mid[1]], on = Math.hypot(...old) || 1;
    const score = dirs.map((d, i) => free[i] / reach * 3 + sea((i + 8) % 16) * 0.8 - sea(i) * 0.5 + (face ? -(d[0] * (face[0] - spot[0]) + d[1] * (face[1] - spot[1])) / Math.max(1, Math.hypot(face[0] - spot[0], face[1] - spot[1])) : 0) + 0.2 * (d[0] * old[0] + d[1] * old[1]) / on), i = score.indexOf(Math.max(...score)), d = dirs[i], turn = Math.atan2(old[0], old[1]) - Math.atan2(d[0], d[1]), [c, n] = [Math.cos(turn), Math.sin(turn)];
    // In a room they stand at the far end of the free line, and the camera and the player at the near one.
    const back = free[(i + 8) % 16], centre = inside ? [spot[0] - d[0] * Math.max(0, Math.min(back - wide - 0.3, 2.5)), spot[1] - d[1] * Math.max(0, Math.min(back - wide - 0.3, 2.5)), spot[2]] : spot;
    const to = all.map(k => { const x = st.c[k].p[0] - mid[0], y = st.c[k].p[1] - mid[1]; return [centre[0] + x * c - y * n, centre[1] + x * n + y * c, spot[2]]; }), floor = await Promise.all(to.map(q => g.world.raycast([q[0], q[1], q[2] + (inside ? 1 : 8)], [q[0], q[1], q[2] - 4], { flags: 'map' }).catch(() => null)));
    const behind = inside ? Math.max(0.4, Math.min(free[i] - 0.4, 6)) : 15, stand = [spot[0] + d[0] * behind, spot[1] + d[1] * behind, spot[2]], under = await g.world.raycast([stand[0], stand[1], stand[2] + (inside ? 1 : 12)], [stand[0], stand[1], stand[2] - 12], { flags: 'map' }).catch(() => null);
    await g.me.setPos([stand[0], stand[1], (under?.hit ? under.pos[2] : stand[2]) + 1]).catch(() => {}); if (!place) await sleep(300);
    for (const [q, k] of all.entries()) {
      const e = cast[k].entity, p = [to[q][0], to[q][1], (floor[q]?.hit ? floor[q].pos[2] : to[q][2]) + over[k]]; await g.intent.place(e, p, ((st.c[k].r[2] + turn / D) % 360 + 360) % 360);
      if (cast[k].kind === 'vehicle' && Math.abs(st.c[k].r[0]) < 25 && Math.abs(st.c[k].r[1]) < 25) await e.$.SET_VEHICLE_ON_GROUND_PROPERLY(true, false, false).catch(() => {});
    }
    const ents = all.map(k => cast[k].entity), far_ = inside ? Math.max(1.2, Math.min(free[i], 5)) : 6; await g.cam.acquire(); await g.cam.set({ pos: [centre[0] + d[0] * far_, centre[1] + d[1] * far_, spot[2] + 1.6], target: [centre[0], centre[1], spot[2] + 1], roll: 0, fov: 45, frame: false }); await sleep(inside ? 900 : 500);
    const f = await frame(ents), at_ = await Promise.all(ents.map(e => e.pos())), ok = at_.every((p, q) => Math.hypot(p[0] - to[q][0], p[1] - to[q][1]) < 1);
    return { at: centre.map(r2), ...(place ? { place } : {}), ground: groundOf(floor.find(h => h?.hit)?.material) ?? 'not known', camera: f.state, state: ok ? 'verified' : 'partial' };
  }

  // ---- a camera position from which they all show ----
  async function frame(what, { size = 0.62, side = 'middle', from, close = false, keep = false, fov = 40, ...rest } = {}) {
    known(rest, ['size', 'side', 'from', 'close', 'keep', 'fov'], 'vision.frame'); const list = Array.isArray(what) ? what : [what]; if (!list.length || list.some(e => !(e instanceof Entity))) fail('vision.frame(entity) or vision.frame([entities]).'); if (!['left', 'right', 'middle'].includes(side)) fail('vision.frame: side is "left", "right" or "middle".');
    const { row, castOf, rays } = J(), cast = await castOf(Object.fromEntries(list.slice(0, 8).map((e, i) => ['m' + 'abcdefgh'[i], e]))), st = await row(cast), now = st.cam, all = Object.keys(cast).filter(k => st.c[k]?.p), one = all.length === 1 ? all[0] : null, head = close && one && st.c[one].b?.head;
    const pts = [], look = []; for (const k of all) { const e = st.c[k], b = e.b && Object.keys(e.b).length >= 6 ? e.b : null; if (head && close === 'waist' && b?.pelvis) { pts.push([head[0], head[1], head[2] + 0.2], b.pelvis); look.push(head, b.neck || head, b.pelvis); } else if (head) { const n = b.neck || head; pts.push([head[0], head[1], head[2] + 0.2], [n[0], n[1], n[2] - 0.12]); look.push(head, n); } else if (b) { const up = Object.values(b); pts.push(...up, [b.head[0], b.head[1], b.head[2] + 0.2]); look.push(...bonePoints(b)); } else { const c = obbCorners({ pos: e.p, ...axesFromRotation(e.r) }, cast[k].min, cast[k].max); pts.push(...c); const mid = [0, 1, 2].map(i => c.reduce((a, q) => a + q[i], 0) / c.length); look.push(...c.map(q => q.map((v, i) => mid[i] + (v - mid[i]) * 0.75)), mid); } }
    const lo = [0, 1, 2].map(i => Math.min(...pts.map(p => p[i]))), hi = [0, 1, 2].map(i => Math.max(...pts.map(p => p[i]))), mid = lo.map((v, i) => (v + hi[i]) / 2), bear = (a, b) => ((Math.atan2(-(b[0] - a[0]), b[1] - a[1]) / D) + 360) % 360;
    // From the side the camera is on now, but a person's face is what one wants to see of a person.
    let base = bear(mid, now.pos); if (one && cast[one].kind === 'ped' && !keep && from !== 'above') { const f = st.c[one].b?.lelbow ? st.c[one].r[2] : st.c[one].r[2], off = Math.abs(((base - f + 540) % 360) - 180); if (off > (head ? 35 : 60)) base = f + (((base - f + 540) % 360) - 180 > 0 ? 20 : -20); }
    const fill = close === 'waist' ? 0.84 : head ? 0.6 : size, aspect = 16 / 9, tries = [], ups = from === 'above' ? [62, 75] : from === 'below' ? [-6, -2] : head ? [2, 8] : one && cast[one].kind === 'ped' ? [4, 12, 22] : [12, 20, 32];
    for (const up of ups) for (const a of keep ? [0, 10, -10, 20, -20] : [0, 18, -18, 36, -36, 60, -60, 90, -90, 130, -130, 180]) {
      const yaw = (base + a) * D, dir = [-Math.sin(yaw) * Math.cos(up * D), Math.cos(yaw) * Math.cos(up * D), Math.sin(up * D)], rot = [-up, 0, ((base + a + 180) % 360)], ax = axesFromRotation(rot), ty = Math.tan(fov * D / 2), tx = ty * aspect; let d = 0;
      for (const p of pts) { const l = sub(p, mid), x = Math.abs(dot(l, ax.right)), z = Math.abs(dot(l, ax.up)), y = dot(l, ax.forward); d = Math.max(d, z / (ty * fill) - y, x / (tx * Math.min(0.86, fill * 1.15) * (side === 'middle' ? 1 : 0.62)) - y); } d = Math.max(d, head ? 0.6 : 1.2);
      // Off the middle: the camera slides aside; and a person has a little more room over the head than under the feet.
      const shift = side === 'middle' ? 0 : (side === 'left' ? 1 : -1) * 0.4 * d * tx, lift = one && cast[one].kind === 'ped' ? (head ? -0.06 : 0.03) * d * ty * 2 : 0, target = mid.map((v, i) => v + ax.right[i] * shift + (i === 2 ? lift : 0)), pos = target.map((v, i) => v + dir[i] * d); tries.push({ pos, target, a, up, d, cost: Math.abs(a) / 90 + Math.abs(up - ups[0]) / 40 });
    }
    // Rays from each place to all of them: the first to show nearly everything wins. A little room round the lens too.
    const per = look.length, ground = tries.map(t => ({ from: mid, to: t.pos, flags: 1 | 2 | 16, not: cast[one || all[0]].entity })), hits = await rays([...tries.flatMap(t => look.map(p => ({ from: t.pos, to: p, flags: 1 | 2 | 4 | 8 | 16, not: 0 }))), ...ground]), mine = all.map(k => cast[k].handle);
    const isMine = h => h.entity && mine.some(m => { const q = /^(0x[0-9a-f]+):(0x[0-9a-f]+)$/i.exec(m); return q && BigInt(q[1]) === h.entity[0] && BigInt(q[2]) === h.entity[1]; });
    tries.forEach((t, i) => { const see = look.filter((p, k) => { const h = hits[i * per + k]; return h && (!h.hit || isMine(h) || dist(h.pos, p) < 0.25); }).length / per; t.see = see; t.score = see >= 0.93 ? 1 - 0.3 * t.cost : see - 0.4 - 0.1 * t.cost; const h = hits[tries.length * per + i]; if (h?.hit && !isMine(h) && all.length === 1 && dist(h.pos, t.pos) < 0.3) t.score -= 0.5; });
    const best = tries.reduce((a, b) => b.score > a.score ? b : a); await g.cam.acquire(); await g.cam.set({ pos: best.pos.map(r3), target: best.target.map(r3), roll: 0, fov, frame: false }); await sleep(450);
    const after = await camNow(), ok = dist(after.pos, best.pos) < 0.1; return { pos: best.pos.map(r2), target: best.target.map(r2), fov, clear: r2(best.see), tried: tries.length, state: ok ? 'verified' : 'partial' };
  }
  // A thing down onto what is under it, whatever way it was turned.
  async function settle(e) { if (!(e instanceof Entity)) fail('vision.settle(entity).'); const ends = async () => { const b = await g.spatial.box(e), z = b.corners.map(c => c[2]); return { mid: b.centre.slice(0, 2), low: Math.min(...z), high: Math.max(...z) }; }, b = await ends(), h = await g.world.raycast([...b.mid, b.high + 0.3], [...b.mid, b.low - 6], { flags: 'map', ignore: e }), p = await e.pos(); if (!h.hit) return { state: 'failed', reason: 'nothing under it' }; await g.intent.place(e, [p[0], p[1], p[2] + h.pos[2] - b.low]); const gap = r3((await ends()).low - h.pos[2]); return { movedM: r3(b.low - h.pos[2]), gapM: gap, state: Math.abs(gap) < 0.05 ? 'verified' : 'partial' }; }

  // Three turns of the upper arm, asked of the bones: what a small turn about each axis does, then the step that closes the gap.
  // Bones say where they are in the frame drawn last, however long a frame takes.
  const frames = async n => { const now = async () => Number(await g.native.GET_FRAME_COUNT()), from = await now(), end = performance.now() + 1500; while (await now() < from + n && performance.now() < end) await sleep(8); };
  async function pointAt(at, { arm = 'auto', ...rest } = {}) {
    known(rest, ['arm'], 'ped.pointAt'); if (!['auto', 'left', 'right'].includes(arm)) fail('ped.pointAt: arm is "left", "right" or "auto".'); const self = this, goal = at instanceof Entity ? null : at; if (!goal && !(at instanceof Entity) || (goal && !(Array.isArray(goal) && goal.length === 3 && goal.every(Number.isFinite)))) fail('ped.pointAt(entity | [x, y, z]).');
    const target = goal || await at.pos(), p = await self.pos(), h = await self.heading(), want = ((Math.atan2(-(target[0] - p[0]), target[1] - p[1]) / D) + 360) % 360, off = ((want - h + 540) % 360) - 180; if (Math.abs(off) > 115) { await self.setHeading((want - Math.sign(off) * 40 + 360) % 360); await sleep(900); }
    const turned = Math.abs(off) > 115 ? Math.sign(off) * 40 : off, which = arm === 'auto' ? (turned > 0 ? 'left' : 'right') : arm, S = which === 'left' ? 'L' : 'R', upper = `${which}UpperArm`, fore = `${which}Forearm`, idx = await batch([`SKEL_${S}_UpperArm`, `SKEL_${S}_Hand`, `SKEL_${S}_Forearm`].map(b => ['GET_ENTITY_BONE_INDEX_BY_NAME', self, J().joaat(b.toLowerCase())]));
    const measureIt = async x => { await self.pose({ [upper]: x.slice(0, 3), [fore]: [0, 0, x[3]] }); await frames(2); const [a, b, c] = await batch(idx.map(i => ['GET_WORLD_POSITION_OF_ENTITY_BONE', self, i])), u = sub(b, a), n = Math.hypot(...u), w = sub(target, a), wn = Math.hypot(...w), straight = n / (dist(a, c) + dist(c, b)); return { e: [...u.map((v, i) => v / n - w[i] / wn), 1.2 * (1 - straight)], deg: Math.acos(Math.min(1, Math.max(-1, dot(u, w) / n / wn))) / D }; };
    let x = [0, 0, 0, 0], got = await measureIt(x); let top = { x, ...got };
    // High above or far below, the arm that hangs is too far off for small steps: it starts from the best of some raised ones.
    if (top.deg > 100) for (const y of [[70, 0, 0, 0], [-70, 0, 0, 0], [0, 70, 0, 0], [0, -70, 0, 0], [0, 0, 70, 0], [0, 0, -70, 0], [0, 110, 0, 0], [0, -110, 0, 0], [0, 0, 110, 0], [0, 0, -110, 0]]) { const m = await measureIt(y); if (m.deg < top.deg) top = { x: y, ...m }; }
    // How each angle moves the arm is measured, and after that every try corrects it by what it did; an arm that is
    // still far off is measured once more from its best place.
    for (let round = 0; round < 3 && top.deg > 12; round++) { x = [...top.x]; got = await measureIt(x); const A = []; for (let q = 0; q < 4; q++) { const y = [...x]; y[q] += 14; const e = (await measureIt(y)).e; A.push(e.map((v, i) => (v - got.e[i]) / 14)); }
    for (let k = 0; k < 9 && top.deg > 5; k++) {
      const N = A.map((a, i) => [...A.map((b, l) => dot(a, b) + (i === l ? 4e-6 : 0)), -dot(a, got.e)]);
      for (let i = 0; i < 4; i++) { const pv = N[i][i] || 1e-9; for (let l = 0; l < 4; l++) if (l !== i) { const f = N[l][i] / pv; for (let c = 0; c < 5; c++) N[l][c] -= f * N[i][c]; } }
      const d = N.map((n, i) => n[4] / (n[i] || 1e-9)), f = Math.min(1, 55 / Math.max(...d.map(Math.abs))), dx = d.map(v => v * f), was = got; x = x.map((v, i) => v + dx[i]); got = await measureIt(x); if (got.deg < top.deg) top = { x, ...got };
      const len = dot(dx, dx) || 1e-9; got.e.forEach((v, r) => { const miss = v - was.e[r] - A.reduce((a, col, q) => a + col[r] * dx[q], 0); A.forEach((col, q) => { col[r] += miss * dx[q] / len; }); });
      if (got.deg > top.deg + 25) { x = top.x; got = { e: top.e, deg: top.deg }; }
    } }
    const end = await measureIt(top.x); return { arm: which, offDeg: r2(end.deg), state: end.deg <= 15 ? 'verified' : 'partial' };
  }
  // What shot, clips, films and builds carry along: the sentence they were given, or a look for what is broken.
  let looked = 0;
  const built = async (a, sentence) => {
    // The point a thing hangs on is there and drawn by nobody, so it is none of the cast.
    const [plain, alpha] = a.root ? await batch([['IS_ENTITY_VISIBLE', a.root], ['GET_ENTITY_ALPHA', a.root]]).catch(() => []) : [];
    const parts = Object.entries(a.parts || {}).filter(([n]) => !(n === 'root' && a.root) && /^[a-z][a-z0-9 _-]*$/i.test(n)).slice(0, 7), cast = { ...Object.fromEntries(parts), ...(plain === false || plain === 0 || alpha === 0 ? {} : a.root ? { [/^[a-z][a-z0-9 _-]*$/i.test(a.name || '') && !a.parts?.[a.name] ? a.name : 'root'] : a.root } : {}) }, held = (await g.cam.status().catch(() => null))?.value?.leaseHeld;
    if (!Object.keys(cast).length) return null; try { await frame(Object.values(cast)); return await check(sentence, { cast }); } catch (e) { if (s.controller?.signal?.aborted) throw e; return { verdict: 'look', failed: e.message }; } finally { if (!held) await g.cam.release().catch(() => {}); }
  };
  // A film sets each of its frames itself, so nothing can be recorded beside it afterwards: while it films, the state and
  // the rays are read now and then, each with the frame it belongs to, and at the end a few of its pictures are judged.
  function filming(sentence, fps, plan = null) {
    if (typeof sentence !== 'string' || !sentence.trim()) fail('film.shoot({ shows }): what it should show, in words.');
    const T = { format: 'auteur.take/1', still: false, lagMs: 0, rows: [], probes: [], frames: [], solo: [], quiet: [], notes: [] }, seen = []; let cast = null, busy = null, last = -1;
    // The film goes on while the game answers: which of its frames was read is told by where the camera stood.
    const nearest = (cam, done) => { if (!plan) return done; let best = null, least = 0.4; for (let k = Math.max(0, done - 2); k <= Math.min(plan.length - 1, done + 5); k++) { const c = plan[k].cam; if (!c?.pos) return done; const d = dist(c.pos, cam.pos) + (c.rot ? Math.abs((((c.rot[2] - cam.rot[2]) % 360) + 540) % 360 - 180) / 60 : 0) + Math.abs(k - done - 1) * 1e-4; if (d < least) { least = d; best = k; } } return best; };
    const look = async done => {
      if (!cast) { const who = await find(sentence); if (!Object.keys(who).length) { cast = {}; return; } cast = await J().castOf(who); T.cast = cast; const st = await J().row(cast), inn = await g.world.interior(st.cam.pos).catch(() => null), [H, M] = await batch([['GET_CLOCK_HOURS'], ['GET_CLOCK_MINUTES']]), wx = await g.game.weather().catch(() => null); T.world = { hour: H, minute: M, weather: wx?.name || null, inside: inn ? !!inn.inside : null, venues: await J().venuesAt(st.cam.pos) }; T.extra = await stateOf(ctx, cast, st).catch(() => ({})); return; }
      if (!Object.keys(cast).length) return; const st = await J().row(cast), k = nearest(st.cam, done); if (k === null) return; const t = 1000 * k / fps; st.t = t; const p = await J().probe(cast, st, { extra: T.probes.length % 3 === 0 }); T.rows.push(st); T.probes.push({ ...p, t }); seen.push(k);
    };
    return {
      // Called at each look at how far the film is; it never holds the film up, and a fault in it is no fault of the film.
      at(done) { if (busy || done === last) return; last = done; busy = look(done).catch(e => { T.notes.push(e.message); }).finally(() => { busy = null; }); },
      async end(files, attach) {
        await busy; const t0 = performance.now(); if (!cast || !Object.keys(cast).length) return { verdict: 'look', right: [], wrong: [], notes: ['nobody and nothing the sentence names was found while it was filmed'] };
        if (T.rows.length < 2) return { verdict: 'look', right: [], wrong: [], notes: ['the film was over before the game could be asked twice: vision.check looks at the scene itself'] };
        const dir = path.join(await outDir(), `film-look-${Date.now().toString(36)}`); fs.mkdirSync(dir, { recursive: true }); const near = [...new Set(seen)].filter(n => files[n]), n = Math.min(8, near.length), pick = Array.from({ length: n }, (_, i) => near[Math.round(i * (near.length - 1) / Math.max(1, n - 1))]);
        T.frames = await Promise.all([...new Set(pick)].map(async k => { const file = `frame-${k}.png`, r = await captureHelper.call('file', { path: files[k], maxWidth: 960, format: 'png', out: path.join(dir, file) }, { timeoutMs: 20000 }); T.width = r.width; T.height = r.height; return { t: 1000 * k / fps, file }; }));
        T.rows.sort((a, b) => a.t - b.t); T.probes.sort((a, b) => a.t - b.t); if (plan?.every(f => f.cam?.pos && f.cam.rot)) T.path = plan.map((f, k) => ({ t: 1000 * k / fps, cam: f.cam })); const c0 = T.rows[0].cam; T.cameraStill = T.rows.every(r => dist(r.cam.pos, c0.pos) < 0.02 && r.cam.rot.every((v, i) => Math.abs((((v - c0.rot[i]) % 360) + 540) % 360 - 180) < 0.15)); fs.writeFileSync(path.join(dir, 'take.json'), JSON.stringify(T, (k, v) => typeof v === 'bigint' ? String(v) : v));
        return await tell(dir, { sentence, seconds: T.rows.at(-1).t / 1000, perSecond: 6, film: true }, attach !== false, t0);
      },
    };
  }
  // Beside a shot that plays at its own speed: it is over before the last frame, for then everybody is put back.
  const along = (sentence, seconds, attach, until) => check(sentence, { seconds: Math.min(40, Math.max(0.8, seconds - 1)), hide: false, film: true, until, attach: attach !== false }).catch(e => ({ verdict: 'look', failed: e.message }));
  ctx.carry = { check, built, filming, along, health: async only => { if (!J() || s.offline || s.h?.simulator || Date.now() - looked < 4000) return null; looked = Date.now(); const v = await health(only).catch(() => null); return v?.wrong?.length ? { verdict: v.verdict, wrong: v.wrong, ms: v.ms } : null; } };
  void handleOf;
  return { into: { vision: { check, answer, repair, frame, settle, bring }, Ped: { pointAt } } };
}
