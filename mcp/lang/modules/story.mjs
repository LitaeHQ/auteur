// Where the story stands, its money and phone, holding saves while a scene is staged, and the game's events as they happen.
import { nearestOf } from '../options.mjs';
import { tidy } from '../check_tidy.mjs';
export const api = [
  { name: 'story.status', sig: 'story.status({ nodes = 0 } = {})', returns: '{ missionInProgress, mission, missionFrom, flow: { running, ticking, busy, activeNodes }, money: { wallet, stash, checking, savings }, autosaving, savesHeld, savesHeldForS, savesHoldEnded: { agoS, why } | null, storyChanged: { by, agoS } | null, activeMissionScripts }', tags: ['mission', 'story', 'progress', 'chapter', 'money', 'cash', 'am I on a mission', 'save'],
    summary: 'Is a mission in progress, what the story flow is doing, the money in each place, whether the game is saving, and which scripts of the story are running. Look before you teleport or spawn: a mission can fail.', example: 'const s = await story.status(); return { busy: s.missionInProgress, cash: s.money.wallet }' },
  { name: 'story.addMoney', sig: 'story.addMoney(amount, { to = "wallet" | "stash" | "checking" } = {})', returns: '{ before, after, amount, paid?, stash?: { before, after }, state, reason? }', changes: 'save', tags: ['money', 'cash', 'rich', 'give money', 'bank', 'pay'],
    summary: 'Pay money in the way the game does (a negative amount takes it out of the wallet), read before and after. The game has a most: 20,000 in the wallet, and what does not fit goes to the stash, which holds 100,000. So a million cannot be had before the story opens checking: ask for it all the same, it fills both, and tell the player what the answer says (paid, reason). It is part of the save. What goes to the stash stays there: the game does not let it be taken out this way. checking works once the story has opened the account.', example: 'return await story.addMoney(5000)' },
  { name: 'story.holdSaves', sig: 'story.holdSaves(seconds)  |  story.holdSaves(0, { everyone = false, keepStory = false } = {})  |  story.holdSaves()', returns: '{ held, storyChanged, ms, waiting, goesOn?: [{ by, leftS }], note?, state } | reading: { savesHeld, savesHeldForS, savesHoldEnded: { agoS, why } | null, storyChanged, waiting, holds: [{ by, leftS }], state }', changes: 'saves', tags: ['autosave', 'do not save', 'protect save', 'prevent saving', 'safe'],
    summary: 'Keep the game\'s autosaves waiting while a scene is staged, so an experiment does not end up in the save. Saves asked for meanwhile are made when it ends. It lasts for `seconds`, also when this script, chat or connection ends and over any number of new ones, and then ends by itself; asking again counts from now. 0 ends your own. One that another connection asked for goes on (goesOn says how long), unless everyone: true. A hold that ended is told with the next answer, and story.holdSaves() without a number reads how it stands and how the last one ended. A pause does not end it, loading the plugins again neither. Only what the game\'s own scripts ask for is held, not a save asked for through native.call. The game does not know a save is held, so a hold does not bring up "Couldn\'t Autosave". A save the player makes in the pause menu is not held. After a call that changes the story (story.pass, skip, jump, flow) the saves stay held by themselves, whatever hold ends and whoever disconnects, until the save is loaded again or the game is started again: that brings the old story back. Only story.holdSaves(0, { keepStory: true }) lets a changed story into the save; do that when the user wants to keep it.', example: 'await story.holdSaves(300); return (await story.status()).savesHeld' },
  { name: 'story.flow', sig: 'story.flow(line = "", { confirm = false } = {})', returns: '{ output, state }', changes: 'story', tags: ['mission skip', 'pass mission', 'start mission', 'story node', 'jump', 'unlock', 'chapter', 'progress story'],
    summary: 'The story\'s own graph, through ViceHook\'s flow command: "" for the status, "active 40" lists active nodes, "ctl" the controller. Lines that change the story ("pass 0x...", "arm 0x...", "stop", "start", "post") need confirm: true, can lock missions: only when the user asked for it. The game then stops saving until it is started again, so nothing of it is kept unless you call story.holdSaves(0, { keepStory: true }).', example: 'return (await story.flow()).output' },
  { name: 'story.missions', sig: 'story.missions({ near } = {})', returns: '[{ title, id, node, name, guid, at, distance, unlocked, waiting }]', tags: ['missions', 'which missions', 'available missions', 'next mission', 'mission list', 'story beats', 'quests', 'jobs'],
    summary: 'The missions and beats the story offers right now, from its own graph: title, id, story node, marker and distance; those with a title first, nearest first. Beats without a title are the story\'s small steps.', example: 'return (await story.missions()).filter(m => m.title).map(m => [m.title, m.distance])' },
  { name: 'story.running', sig: 'story.running()', returns: '{ inProgress, mission: { id, title, name, kind, node, stage, phase, script, guid, loaded } | null, ready, objective, content: [{ name, guid, script }] }', tags: ['current mission', 'what mission am I on', 'objective', 'mission stage', 'mission progress', 'what do I have to do'],
    summary: 'The mission that is running, read from its own script object: which one, the stage it is at, and the objective text on the screen. ready lists beats whose script is there but which have not begun, and activities that go on beside the story; content every script the story has running, intros too.', example: 'const r = await story.running(); return r.inProgress ? `${r.mission.title}: ${r.objective}` : "free roam"' },
  { name: 'story.start', sig: 'story.start(mission, { confirm = false, seconds = 40 } = {})', returns: '{ mission, objective, script, changes, before, state, needs?: { prompt, first, where, who }, met?: [{ who, marked, held, talked }], as?: { character }, opening? }', changes: 'story', tags: ['start mission', 'play mission', 'begin mission', 'launch mission', 'trigger mission', 'story beat'],
    summary: 'Start an offered mission or beat, named by title, id or story node, or by words that fit just one of them ("the acid lab"), the way the game does: the player is put at its marker (in the vehicle, when in one), and when it waits for its person, beside them, where the player holds them and talks (met says whom), and the game starts it. A mission that only Jason or only Lucia plays is started as them (as says so). One the story began by itself is known too (already, itself). Needs confirm: true. verified = its own script runs and is at a stage; partial = only its script is there, and it still waits for the player: needs says for what (the prompt on the screen, or the first thing there is to do).', example: 'const s = await story.start("Gear Up", { confirm: true }); return [s.state, s.objective]' },
  { name: 'story.pass / leave / fail / skip / retry / restart', sig: 'story.pass({ mission: name | number, confirm, result = 0, seconds })  |  story.leave({ confirm })  |  story.fail({ confirm })  |  story.skip({ confirm })  |  story.retry({ confirm })  |  story.restart({ confirm })', returns: '{ action, before, changes: { done, opened, closed, undone, money, mission, same }, saves, state }', changes: 'story', tags: ['pass mission', 'complete mission', 'finish mission', 'fail mission', 'abandon mission', 'quit mission', 'skip section', 'restart checkpoint', 'mission skip'],
    summary: 'End or move the running mission through its own functions: pass it (with mission: one on offer, without playing it), give it up, fail it (the player dies), skip to its next stage, begin the stage it is at again (retry), begin the whole mission again (restart). One that the story began by itself, without a marker, begins again soon after it was given up: only a pass moves the story on. Each needs confirm: true and says what the story shows afterwards. After pass and skip, saves says how the save stands: the game does not save the changed story until story.holdSaves(0, { keepStory: true }); without that, starting the game again brings the old story back. Tell the user which it is.', example: 'const [m] = await story.missions(); const r = await story.pass({ mission: m.node, confirm: true }); await check("its node is no longer open", () => [...r.changes.done, ...r.changes.closed].some(n => n.node === m.node)); return { state: r.state, opened: r.changes.opened }' },
  { name: 'story.jump', sig: 'story.jump(where, { confirm = false, seconds = 90 } = {})', returns: '{ what, nodes, chapter: { chapter, complete }, passed: [titles], output, changes, saves, state }', changes: 'story', tags: ['jump to mission', 'chapter', 'go to chapter three', 'bring me to chapter', 'story progress', 'unlock mission', 'go to chapter', 'mission select', 'skip the story'],
    summary: 'Move the whole story to a chapter ("chapter three" or { chapter: 3 }), to a mission by its title, or to a story node, with the game\'s own jump: what lies before it counts as played. story.way(where) says first, without changing anything, which missions that are. From free roam, with confirm: true. It only goes forward. The game does not save the changed story until story.holdSaves(0, { keepStory: true }): without that, starting the game again brings the old one back.', example: 'return (await story.jump("chapter three", { confirm: false }).catch(e => e.message))' },
  { name: 'story.snapshot / changes', sig: 'const before = await story.snapshot(); ... await story.changes(before)', returns: '{ active, done, names, money, mission, objective }  |  { done, opened, closed, undone, money, mission, same }', tags: ['what changed', 'story progress', 'compare', 'before and after'],
    summary: 'Which story nodes are active and done, the money and the running mission; and later what is different: beats done, opened, gone or undone.', example: 'const a = await story.snapshot(); await story.addMoney(10); return (await story.changes(a)).money' },
  { name: 'story.phone', sig: 'story.phone()  |  story.phone(thread, { limit = 40 } = {})', returns: '{ open, app, threads: [{ thread, messages, unread, newest }], contacts }  |  { messages: [{ text, read, reply }] }', tags: ['phone', 'text messages', 'contacts', 'messages', 'sms', 'who texted'],
    summary: 'The in-game phone: whether it is open, its message threads with the newest text of each, and the messages of one thread. Read only.', example: 'const p = await story.phone(); return p.threads.slice(0, 5).map(t => t.newest)' },
  { name: 'events.next', sig: 'events.next(names?, { seconds = 30, since } = {})', returns: '{ event, data, seq, agoMs, state } (event null when none came)', tags: ['tell me when', 'notify me when', 'gets into a car', 'the player dies', 'as soon as', 'wait for', 'when', 'event', 'react', 'trigger', 'player died', 'mission started', 'entered vehicle', 'wanted changed', 'on event'],
    summary: 'Wait for something to happen, without asking over and over: player_spawned, player_died, entered_vehicle, left_vehicle, wanted_changed { level, was }, mission_started, mission_ended, save_started, save_done, wheel_item_chosen, and what other mods emit. No names: any of them. Pass since: seq of the last one seen to miss none.', example: 'const car = await spawn.vehicle("bogan", { inside: false }); const next = events.next(["entered_vehicle", "player_died"], { seconds: 10 }); await me.enter(car); return await next' },
  { name: 'events.recent', sig: 'events.recent({ names, since, limit = 100 } = {})', returns: '{ events: [{ event, data, seq, agoMs }], headSeq, omitted }', tags: ['history', 'what happened', 'log', 'event', 'recent'],
    summary: 'What happened lately (the last 1,024 events since the addon loaded), oldest first.', example: 'return (await events.recent({ limit: 10 })).events' },
];
// The names the game's own scripts give the story's missions: a script knows its mission by the hash of one of these.
const MISSION_IDS = `air_beach air_bus air_cater air_drone air_final air_gang air_hack air_recru air_scope air_tail air_train
air_truck ant_chase ant_give ant_intro ant_recov ant_srch ban_carte ban_explo ban_final ban_pkbmb ban_rescu
ban_safe ban_setup bil_boss bil_confr bil_final bil_fun bil_house bil_law bil_motel bil_pent bil_pick
bil_pick_day_time_start bil_pick_night_time_start bil_preci bil_preg bil_red bil_wheel clb_deal clb_evi clb_heli
clb_meet clb_party clb_promo clb_scuff clb_steal clb_tower clb_video coa_dog coa_helis coa_raid coa_ship
collehunttut com_cbo_cbint com_deal_intr com_dlr_cook com_dlr_miss com_kbos_clean com_kbos_colat com_kbos_neighb
com_kbos_plndate com_kbos_plndate_plane_n_dinner_date com_kbos_radr com_kbos_shop com_mech_intr
com_rob_driveprep com_rob_kill com_sfh_fltpk com_sfh_mvfn com_show_ferry com_show_trailer com_smglr_rp
csc_dig_data csc_drt_cnvy csc_drt_final csc_drt_mall csc_drt_prep csc_eco_final csc_eco_frack csc_eco_moint
csc_eco_monk csc_eco_whale csc_mlm_dlvr1 csc_mlm_dlvr2 csc_mlm_dlvr3 csc_mlm_initi csc_mlm_ledr2 csc_mlm_wrhs
csc_mom_flip csc_mom_msevn csc_srs_bybst csc_srs_meet csc_srs_ropes csc_stu_fstnt csc_stu_intro csc_stu_party
csc_stu_plane csc_stu_stadm csc_stu_stn06 csc_stu_stn08 csc_stu_veh01 csc_trh_chart csc_trh_plane css_miscl
css_rmdppk cti_cbn_vault fin_cont ho_par_keyco int_air int_bank int_chase int_plnsh int_priso
int_priso_trigger_early int_priso_trigger_late int_prolo mny_car mny_escrt mny_hotel mny_kidnp mny_party
mtl_ambul mtl_check mtl_cont mtl_drive mtl_mont mtl_mud mtl_pain mtl_wake rob_bank rob_boat rob_death rob_drive
rob_veh sfh_taxi`.split(/\s+/);
const joaat = s => { let h = 0; for (const c of Buffer.from(String(s).toLowerCase())) { h = (h + c) >>> 0; h = (h + (h << 10)) >>> 0; h ^= h >>> 6; h >>>= 0; } h = (h + (h << 3)) >>> 0; h ^= h >>> 11; h >>>= 0; return (h + (h << 15)) >>> 0; };
const hex32 = n => '0x' + (n >>> 0).toString(16).toUpperCase().padStart(8, '0');
const IDS = new Map(MISSION_IDS.map(id => [hex32(joaat(id)), id]));
export function install({ also = () => {}, log, op, req, GtaError, E, globals, sleep, Ped }) {
  const need = (confirm, what) => { if (!confirm) throw new GtaError(`${what}. Pass { confirm: true } when the user asked for exactly that.`); };
  const poll = async (seconds, look) => { const until = Date.now() + seconds * 1000; for (;;) { const got = await look(); if (got || Date.now() >= until) return got; await sleep(700); } };
  const offer = (m, me) => ({ title: m.title, id: IDS.get(m.name) || null, node: m.node, name: m.name, guid: m.guid, at: m.at, distance: me && m.at ? Math.round(Math.hypot(m.at[0] - me[0], m.at[1] - me[1], m.at[2] - me[2])) : null, unlocked: m.unlocked, waiting: m.waiting });
  const find = async which => {
    const key = String(which?.node || which || '').trim().toLowerCase(), all = await story.missions();
    const hit = key && (all.find(m => [m.node, m.id, m.name, m.guid].some(v => v && String(v).toLowerCase() === key)) || all.find(m => m.title?.toLowerCase() === key));
    if (hit) return hit;
    const offer = `On offer: ${all.filter(m => m.title).map(m => m.title).join(', ') || 'nothing with a title'}.`;
    if (!key || /^0x/.test(key)) throw new GtaError(`"${which}" is not on offer now. ${offer}`);
    // By words: only when one mission on offer fits, and clearly better than the others. Else the caller chooses.
    const fits = await globals.story.find(key, { limit: 40 }), open = fits.filter(m => m.offered), best = open[0];
    if (best && best.score >= 0.7 * fits[0].score && (!open[1] || best.score >= 1.3 * open[1].score) && best.fits.length * 2 >= key.split(/\s+/).filter(w => !/^(the|a|an|mission|with|of|in|to|one)$/.test(w)).length) return all.find(m => m.node === best.node);
    const say = m => `${m.title}${m.chapter ? ` (chapter ${m.chapter})` : ''}${m.about ? `: ${m.about}` : ''}`;
    throw new GtaError(best && best.score >= 0.7 * fits[0].score ? `"${which}" fits more than one mission on offer. Name one: ${open.slice(0, 3).map(say).join('  |  ')}` : fits.length ? `"${which}" fits a mission that is not on offer now: ${say(fits[0])}${fits[0].after ? ` It comes after ${fits[0].after}.` : ''} story.jump("${fits[0].title}") brings the story there. ${offer}` : `No mission fits "${which}". ${offer}`);
  };
  // What is different between two snapshots: nodes that got done, opened or went away, the money, the running mission.
  const diff = (a, b) => {
    const was = { active: new Set(a.active), done: new Set(a.done) }, now = { active: new Set(b.active), done: new Set(b.done) }, names = { ...a.names, ...b.names };
    const show = ids => ids.map(node => ({ node, mission: names[node] || null }));
    const money = Object.fromEntries(Object.keys(b.money || {}).filter(k => b.money[k] !== a.money?.[k]).map(k => [k, { was: a.money?.[k] ?? null, now: b.money[k] }]));
    return { done: show(b.done.filter(n => !was.done.has(n))), opened: show(b.active.filter(n => !was.active.has(n))), closed: show(a.active.filter(n => !now.active.has(n) && !now.done.has(n))), undone: show(a.done.filter(n => !now.done.has(n))), money, mission: { was: a.mission, now: b.mission }, same: ![[b.done, was.done], [b.active, was.active], [a.done, now.done], [a.active, now.active]].some(([ids, set]) => ids.some(n => !set.has(n))) };
  };
  // The node of a content that is active now, null for a stunt run, a race or a thing the story does not have.
  const SIDE = /^0x(23BC0E2067BBCB8D|9D0A8BB4AEA6BE69)$/i;
  const nodeOf = async guid => {
    const g = await globals.story.graph().catch(() => null), nodes = g ? g.rows.filter(x => x.guid === guid && !SIDE.test(x.kind || '')).map(x => x.node) : [];
    if (!nodes.length) return null;
    const { asked } = await op('story.nodes', { nodes }, { timeout: 15000 });
    return nodes.find(n => asked[n] === 'active') || null;
  };
  // No beat has opened or closed for some four seconds. After a jump that is not enough: the story sorts out its beats in one go
  // 5 to 9 s after it arrived (measured with nobody doing anything), so there it is that change, or twelve quiet seconds.
  const QUIET = E.storyQuietMs || { any: 4000, afterJump: 12000 };
  const holdsStill = (seconds, late = false) => { const t0 = Date.now(); let since = t0, last = null, moved = false; return poll(seconds, async () => { const n = await op('story.nodes', { ids: true }, { timeout: 15000 }), now = [...n.activeIds].sort().join() + '|' + n.doneIds.length; if (last !== null && now !== last) { moved = true; since = Date.now(); } last = now; return Date.now() - since > (late && !moved ? QUIET.afterJump : QUIET.any); }); };
  // What is written about the mission of that title: who plays it, where, what there is to do.
  const pageOf = async m => { const bare = t => t.toLowerCase().replace(/ \([^)]*\)$/, ''), page = m.title ? (await globals.story.find(m.title, { limit: 1 }).catch(() => []))[0] : null; return page && bare(page.title) === bare(m.title) ? page : null; };
  // What a beat that lies ready waits for: the prompt on the screen, else the first thing its page says there is to do.
  const waitsFor = async m => {
    const r = await story.running().catch(() => null), prompt = r?.objective?.replace(/~INPUT_[^~]*~/g, 'the button').replace(/~[^~]*~/g, '').replace(/\s+/g, ' ').trim();
    const known = await pageOf(m);
    return { prompt: prompt || null, first: known?.objectives?.[0] || null, where: known?.where || null, who: known?.who || null };
  };
  // The player on a street with nothing of the story near, once nothing of it is loaded around them any more. Null when there
  // was nothing to get away from, or nowhere to go.
  const alone = async () => {
    const loaded = async () => (await globals.story.running().catch(() => null))?.content?.length ?? 0;
    if (!globals.me.goto || !await loaded()) return null;
    const pos = await globals.me.pos(), marks = (await globals.story.missions().catch(() => [])).map(m => m.at).filter(Boolean), clear = p => Math.min(Infinity, ...marks.map(m => Math.hypot(m[0] - p[0], m[1] - p[1])));
    for (const far of [500, 900, 1500, 2500]) {
      const spots = Array.from({ length: 12 }, (_, i) => [pos[0] + Math.cos(i * Math.PI / 6) * far, pos[1] + Math.sin(i * Math.PI / 6) * far]).filter(p => clear(p) > 350).sort((a, b) => clear(b) - clear(a)).slice(0, 2);
      for (const p of spots) {
        if (!await globals.me.goto(p, { arrive: 'street', within: 250, vehicle: false }).then(() => true, () => false)) continue;
        const to = await globals.me.pos(); if (clear(to) < 200) continue;
        await poll(15, async () => !await loaded());
        return { pos, to, still: await loaded() };
      }
    }
    return null;
  };
  // The game's own flags of a content, before and after: a pass adds one.
  const flagsOf = async (name, before) => ({ was: before.flags?.[name] ?? null, now: (await op('story.nodes', { names: [name] }, { timeout: 15000 }).catch(() => null))?.asked?.flags?.[name] ?? null });
  const end = async (action, confirm, what, seconds, more = {}) => {
    need(confirm, `story.${action}() ${what}`);
    const before = await story.snapshot(), m = before.mission;
    if (!m) throw new GtaError(`story.${action}: no story mission is running.`);
    // In a scene of its own, or while a stage loads, a mission makes none of the calls the order waits for: it is asked again.
    let said; for (const until = Date.now() + seconds * 1000; ;) try { said = await op('story.act', { action, confirm: true, script: m.script, ...more }, { timeout: 15000 }); break; } catch (e) { if (!/made none of the calls/.test(e.message) || Date.now() > until) throw e; await sleep(1000); if (!(await story.running()).mission) { said = { state: 'it ended by itself' }; break; } }
    const node = before.nodes[m.guid] || null;
    const ends = action === 'pass' || action === 'leave';
    // A stage that begins again, or the next one, is a new run of the mission's script: the thread it ran in ends and
    // another one starts (measured: every retry, restart and skip; never without one). A phase changes in play as well.
    let last = '', at = null;
    const over = await poll(seconds, async () => {
      const r = await story.running(), gone = !r.mission && !r.content.some(c => c.guid === m.guid);
      if (ends) return gone;
      at = r.mission?.loaded && r.mission.thread && r.mission.thread !== m.thread ? r.mission : null;
      const now = at ? `${at.thread} ${at.stage} ${at.phase}` : '', steady = now && now === last; last = now;
      return steady;
    });
    const changes = diff(before, await story.snapshot());
    // Passed or given up is told by the story: a pass closes the mission's node and opens what follows, giving up does not.
    const passed = node && [...changes.closed, ...changes.done].some(n => n.node === node);
    // Which stage it is tells them apart. A skip past the last one passes the mission: then the story tells it.
    const stage = ends || (action === 'skip' ? at ? at.stage !== m.stage : passed : action === 'retry' ? at?.stage === m.stage : !!at);
    const good = (over || (action === 'skip' && passed)) && stage && (action !== 'pass' || (passed && changes.opened.length > 0)) && (action !== 'leave' || !passed);
    return { action, before: m, ...(at ? { now: at } : {}), node, flags: await flagsOf(m.name, before), changes, ...(action === 'pass' || action === 'skip' ? { saves: await savesNow() } : {}), state: good ? 'verified' : 'partial', ...(good ? {} : { reason: !ends && over && at ? `its script was started again, but at ${action === 'skip' ? 'the same' : 'another'} stage` : !ends ? 'its script was not started again in that time' : over ? 'the mission ended, but the story does not show it' : `the mission had not ${action === 'pass' || action === 'leave' ? 'ended' : 'moved'} in that time (${said.state})` }) };
  };
  // How the save stands after a change: the addon keeps the game from saving a changed story, whoever leaves.
  const savesNow = async () => { const s = await op('story.status', {}).catch(() => null); if (s?.storyChanged) also('story', 'the game saves nothing from here on, so that the old story can come back; story.holdSaves(0, { keepStory: true }) lets it save'); return s?.storyChanged ? 'held: the changed story is not in the save, and starting the game again brings the old one back. story.holdSaves(0, { keepStory: true }) keeps the change; until then the game saves nothing else either, unless the player saves in the pause menu' : s?.savesHeld ? 'held by a hold that ends' : s ? 'free: the game saves as usual' : 'unknown: the story could not be read'; };
  const story = {
      async status({ nodes = 0 } = {}) {
        const s = await op('story.status', { nodes });
        // What runs is asked of the scripts themselves; the still story flow is only the fallback for a build without that.
        const r = await story.running().catch(() => null);
        return { ...s, ...(r ? { missionInProgress: r.inProgress, mission: r.mission } : {}), missionFrom: r ? 'the running mission' : 'the story flow standing still', activeMissionScripts: r ? r.content.map(c => c.name) : [] };
      },
      async missions({ near } = {}) {
        const r = await op('story.nodes', {}, { timeout: 15000 }), me = near || await globals.me.pos().catch(() => null);
        return r.missions.map(m => offer(m, me)).sort((a, b) => (a.title ? 0 : 1) - (b.title ? 0 : 1) || (a.distance ?? 1e9) - (b.distance ?? 1e9));
      },
      async running() {
        const [r, flow] = await Promise.all([op('story.running', {}, { timeout: 15000 }), op('story.status', {}).then(s => s.flow, () => null)]);
        // Some missions the story begins by itself and never offers: their node is found by what they play, in the story's graph.
        for (const m of r.missions.filter(m => !m.node && m.kind !== 'encounter' && m.stage && !/^0x0+$/.test(m.stage))) m.node = await nodeOf(m.guid);
        // The scripts of beats near the player lie ready long before they begin: one that has begun is at a stage. The story
        // stands still for it, too. An encounter counts only then, as some have a stage while they still wait to be met; so
        // does one without a node in the story: a stunt run or a race the player happens to stand near goes on beside it.
        const begun = m => m.stage && !/^0x0+$/.test(m.stage) && ((m.kind !== 'encounter' && m.node) || flow?.ticking === false);
        // A beat of the story is a mission, or an encounter the story has on offer; a shop or a street encounter is neither.
        const list = r.missions.filter(m => m.kind !== 'encounter' || m.node).map(m => ({ id: IDS.get(m.name) || null, title: m.title, name: m.name, kind: m.kind || 'mission', node: m.node || null, stage: m.stage, phase: m.phase, script: m.script, guid: m.guid, thread: m.thread ?? null, loaded: m.hostState === 8 })).sort((a, b) => (a.kind === 'mission' ? 0 : 1) - (b.kind === 'mission' ? 0 : 1));
        const on = list.filter(begun), ready = list.filter(m => !begun(m));
        return { inProgress: on.length > 0, mission: on[0] || null, ...(on.length > 1 ? { more: on.slice(1) } : {}), ...(ready.length ? { ready } : {}), objective: r.objective || null, content: r.content.map(c => ({ name: c.title || IDS.get(c.name) || c.name, guid: c.guid, script: c.script })), state: r.state, ...(r.reason ? { reason: r.reason } : {}) };
      },
      async snapshot() {
        const n = await op('story.nodes', { ids: true }, { timeout: 15000 }), s = await op('story.status', {}), r = await story.running();
        return { active: n.activeIds, done: n.doneIds, ticking: n.ticking, names: Object.fromEntries(n.missions.map(m => [m.node, m.title || IDS.get(m.name) || m.name])), flags: Object.fromEntries(n.missions.filter(m => m.title || IDS.has(m.name)).map(m => [m.name, m.stateFlags])), nodes: Object.fromEntries(n.missions.map(m => [m.guid, m.node])), money: s.money, mission: r.mission, objective: r.objective };
      },
      async changes(before) {
        if (!before?.active || !before?.done) throw new GtaError('story.changes(before): before is what story.snapshot() returned.');
        return diff(before, await story.snapshot());
      },
      async start(which, { confirm = false, seconds = 40 } = {}) {
        // One that is on already, or that the story begins by itself, is no longer on offer, or never was.
        const at = await globals.story.way(typeof which === 'object' ? which?.node : which).catch(() => null), guid = at?.here ? (await globals.story.graph()).rows.find(x => x.node === at.node)?.guid : null;
        const alone = async () => { const r = await story.running(); return guid && r.mission?.guid === guid ? r : null; }, now = await alone();
        if (now) return { offered: null, already: true, mission: now.mission, objective: now.objective, state: 'verified' };
        const m = await find(which).catch(async e => { if (!guid || !confirm) throw e; const r = await poll(Math.min(seconds, 15), alone); if (r) return { r }; throw new GtaError(`story.start: the story is at "${at.what}" and begins it by itself, not at a marker. It has not yet: go on playing, or story.running() says when it does.`); });
        if (m.r) return { offered: null, itself: true, mission: m.r.mission, objective: m.r.objective, state: 'verified' };
        need(confirm, `story.start("${m.title || m.id || m.node}") starts that mission by moving the player to its marker: free roam ends, and the story and the save can change`);
        const before = await story.snapshot();
        if (before.mission) throw new GtaError(`story.start: "${before.mission.title || before.mission.name}" is running already. End it first with story.pass, story.fail or story.leave.`);
        if (!m.at) throw new GtaError(`story.start: ${m.title || m.node} has no marker on the map: the story starts it itself when its time comes.`);
        // A mission that only one of the two leads plays never begins for the other (its script is not even loaded): the player
        // becomes the one it is for first, as somebody who plays the game would.
        const leads = String((await pageOf(m))?.who ?? '').split(', ').filter(x => x && !/cutscene only/i.test(x)).map(x => x.split(' ')[0]);
        const as = leads.length === 1 && globals.me.switchTo ? await globals.me.switchTo(leads[0]).then(r => r.switched ? { character: r.character } : null, e => ({ character: leads[0], refused: e.message.slice(0, 200) })) : null;
        // A player who sits in a vehicle comes in it: some beats (the raceway's) are for one who drives up.
        const car = await globals.me.vehicle(), go = at => car ? car.move(at) : globals.me.teleport(at);
        // A marker can lie where nobody can stand (inside a floor, a table): then a few steps beside it.
        const toMarker = async () => { let no = null; for (const [x, y] of [[0, 0], [2.5, 0], [-2.5, 0], [0, 2.5], [0, -2.5]]) { try { return await go([m.at[0] + x, m.at[1] + y, m.at[2]]); } catch (e) { no ??= e; if (car) break; } } throw no; };
        // The game starts a mission for a player who comes to its marker, not for one who stands there: after one was given up,
        // 60 m away and back was not enough, 150 m was. Not every direction has ground to stand on.
        const far = async () => { const p = await globals.me.pos(); return Math.hypot(p[0] - m.at[0], p[1] - m.at[1]); };
        const leaveMarker = async (m2, wanted) => { for (const [x, y] of [[m2, 0], [-m2, 0], [0, m2], [0, -m2]]) { await go(car ? [m.at[0] + x, m.at[1] + y, m.at[2]] : [m.at[0] + x, m.at[1] + y]).catch(() => {}); if (await far() > wanted) break; } await sleep(3000); };
        if (await far() < 150) await leaveMarker(200, 150);
        await toMarker();
        let seen = null, other = null;
        const begun = async () => { const r = await story.running(); if (r.content.some(c => c.guid === m.guid)) seen = r.content.find(c => c.guid === m.guid); if (!r.mission?.loaded) return null; if (r.mission.guid === m.guid || r.mission.name === m.name) return r;
          // Another beat can lie at the same place and begin first: then this one does not, however often the player comes back.
          other = r.mission; return null; };
        // Put down inside the marker while the mission's script was still loading, the player never came into it: then it is
        // left and entered again, first so near that the script stays loaded (85 m does, 200 m does not), then from afar.
        // Not once the story stands still: then the mission's opening is on.
        // Many wait for the player to go up to their person and talk: the button that holds somebody, and while it is held the
        // one for "Talk". Who that is: whoever has a mark on the map, then the story's own people (models beginning with cs_, and the other
        // lead, player_). They can come a while after the script, so whoever met nobody looks again each time.
        const stands = async () => (await op('story.status', {})).flow?.ticking === false, begunOrOpens = async () => await begun() || (await stands() ? 'opens' : null);
        const upTo = async () => {
          const native = globals.native, p = await globals.me.pos(), all = ((await globals.world?.scan({ radius: 60, kinds: ['peds'] }).catch(() => null))?.peds || []).map(x => ({ h: x.handle, name: String(x.label ?? x.name ?? '') })).filter(x => !/^cr[a-z]_/.test(x.name)).slice(0, 40), at = [];
          for (const x of all) { const [q, mark] = await native.batch([['GET_ENTITY_COORDS', x.h, false], ['GET_BLIP_FROM_ENTITY', x.h, 0]]).catch(() => []); if (q) { const xyz = Array.isArray(q) ? q : [q.x, q.y, q.z]; at.push({ ...x, xyz, marked: Number(mark) > 0, own: /^(cs|ig|player)_/.test(x.name), far: Math.hypot(xyz[0] - p[0], xyz[1] - p[1], xyz[2] - p[2]) }); } }
          for (const x of at.filter(x => x.marked || x.own).sort((a, b) => b.marked - a.marked || a.far - b.far).slice(0, 3)) {
            if (left() < 0) break;
            const a = Number(await native.call('GET_ENTITY_HEADING', x.h));  // the native says it in radians
            const step = { who: x.name, marked: x.marked }; people.push(step);
            const there = await globals.me.goto(new Ped(x.h), { arrive: 'nearest', within: 3, vehicle: false }).then(r => (step.offM = r.offM, true), () => false)
              || await globals.me.teleport([x.xyz[0] - Math.sin(a) * 1.4, x.xyz[1] + Math.cos(a) * 1.4, x.xyz[2]], { exact: true }).then(() => true, () => false);
            if (!there) { step.reached = false; continue; }
            met = true;
            const mine = await globals.me.pos(); await globals.me.setHeading(Math.atan2(-(x.xyz[0] - mine[0]), x.xyz[1] - mine[1]) * 180 / Math.PI).catch(() => {});
            let r = await poll(3, begunOrOpens); if (other || r) return r === 'opens' ? null : r;
            const held = globals.me.press('INPUT_INTERACT_LOCKON', { seconds: 3 }).catch(() => null); await sleep(1200);
            step.held = await native.call('IS_PLAYER_TARGETTING_ENTITY', globals.me, x.h, true).catch(() => null);
            await globals.me.press(['INPUT_INTERACT_LOCKON_A', 'INPUT_CONTEXT_A'], { seconds: 0.4 }).catch(() => null); await held; step.talked = true;
            r = await poll(6, begunOrOpens); if (other || r) return r === 'opens' ? null : r;
          }
          return null;
        };
        let on = null, met = false; const people = [], end = Date.now() + seconds * 1000, left = () => (end - Date.now()) / 1000;
        for (let n = 0; !on && !other && (n === 0 || left() > 0); n++) {
          let opening = n > 0 && await stands();
          if (n && !met && !opening && seen && !car && (on = await upTo())) break;
          // The talk can have begun the opening: whoever is taken away from it now leaves it standing there for ever.
          opening ||= n > 0 && await stands();
          if (n && !opening && other) break;
          // Its person is there and it has words on the screen: from here on it is the player's turn.
          if (met && !opening && (await story.running()).objective) break;
          if (n && !opening) { await (seen && n % 2 ? leaveMarker(85, 60) : leaveMarker(200, 150)); await toMarker(); }
          on = await poll(opening ? left() : n ? Math.min(Math.max(left(), 1), 12) : Math.min(seconds / 2, 8), begun);
        }
        // The story stands still: the opening scene is on and lasts longer than was waited.
        const opens = !on && !other && seen && await stands();
        const state = on ? 'verified' : seen || other ? 'partial' : 'failed';
        return { offered: m, mission: on?.mission || null, objective: on?.objective || null, script: seen, ...(as ? { as } : {}), ...(people.length ? { met: people } : {}), changes: diff(before, await story.snapshot()), before, state, ...(on ? {} : { needs: seen && !other && !opens ? await waitsFor(m) : null, ...(opens ? { opening: true } : {}), ...(other ? { began: other } : {}), reason: other ? `another beat began at that place: ${other.title || other.id || other.name}. Play it or story.leave({ confirm: true }), then start this one again` : opens ? 'its opening scene is on: story.running() shows the mission once its first stage begins' : seen ? 'its script is there and waits for the player: needs says for what' : 'the game did not start it in that time' }) };
      },
      async pass({ mission, confirm = false, result = 0, seconds = 30 } = {}) {
        if (mission !== undefined) {
          // Not running: the story itself is handed the result, as its own chapter jump does for what it skips.
          const m = await find(mission);
          need(confirm, `story.pass({ mission: "${m.title || m.id || m.node}" }) counts that mission as passed without playing it: its story node is done and what follows it opens. The changed story stays out of the save until story.holdSaves(0, { keepStory: true })`);
          const before = await story.snapshot();
          if (before.mission) throw new GtaError(`story.pass({ mission }): "${before.mission.title || before.mission.name}" is running. End it first, or leave mission out to pass that one.`);
          const said = await req('story.flow', { line: `pass ${m.node}${result ? ' ' + result : ''}` }), text = said.value?.output || '';
          // ViceHook knows the names of the main chain only. For any other mission it hands the result over and says that the
          // completed flag and the statistics were not sent; the name is known here, so they are sent now.
          if (/not sent: Discovery/.test(text)) { await globals.native.call('0xF7049FB4CE6EA969', m.name, 7); await globals.native.call('0xB3482A05B38622A2', m.name); await sleep(100); await globals.native.call('0xD247C0815238CA93', m.name, 1, 0); }
          else if (said.state === 'failed') throw new GtaError(`story.pass: the story did not take it: ${text.split('\n').pop() || said.reason}`);
          const over = await poll(seconds, async () => (await op('story.nodes', { nodes: [m.node] }, { timeout: 15000 })).asked[m.node] !== 'active');
          return { action: 'pass', offered: m, node: m.node, output: text, flags: await flagsOf(m.name, before), changes: diff(before, await story.snapshot()), saves: await savesNow(), state: over ? 'verified' : 'partial', ...(over ? {} : { reason: 'the story had not counted it as done in that time' }) };
        }
        return await end('pass', confirm, 'counts the running mission as passed: its story node is done and what follows it opens. The changed story stays out of the save until story.holdSaves(0, { keepStory: true })', seconds, { result });
      },
      async leave({ confirm = false, seconds = 30 } = {}) { return await end('leave', confirm, 'gives the running mission up: it stays on offer', seconds); },
      async retry({ confirm = false, seconds = 30 } = {}) { return await end('retry', confirm, 'begins the stage the running mission is at again', seconds); },
      async skip({ confirm = false, seconds = 30 } = {}) { return await end('skip', confirm, 'moves the running mission on to its next stage', seconds); },
      async restart({ confirm = false, seconds = 30 } = {}) { return await end('restart', confirm, 'begins the running mission again from its first stage', seconds); },
      async fail({ confirm = false, seconds = 45 } = {}) {
        need(confirm, 'story.fail() lets the running mission fail by killing the player');
        const before = await story.snapshot();
        if (!before.mission) throw new GtaError('story.fail: no story mission is running.');
        await globals.me.setHealth(0);
        const died = await poll(8, async () => (await globals.me.health()) <= 0 || null);
        const over = died && await poll(seconds, async () => { const r = await story.running(); return r.mission?.thread !== before.mission.thread ? r : null; });
        return { before: before.mission, died: !!died, mission: over ? over.mission : before.mission, changes: diff(before, await story.snapshot()), state: over ? 'verified' : 'partial', ...(over ? {} : { reason: 'the mission was still running in that time' }) };
      },
      async jump(where, { confirm = false, seconds = 90 } = {}) {
        const several = Array.isArray(where), w = several ? null : await globals.story.way(typeof where === 'number' ? hex32(where) : where), list = several ? where.map(n => typeof n === 'number' ? hex32(n) : String(n)) : [w.node];
        if (!list.length || list.some(n => !/^0x[0-9a-f]{1,8}$/i.test(n))) throw new GtaError('story.jump(where): "chapter three", a mission\'s title, or a node id such as "0xAA6777D0".');
        // The game's own jump takes one place to go to and finds the way there itself. 1 and 40 at once arrived; 323 ended the game.
        if (list.length > 40) throw new GtaError('story.jump takes at most 40 nodes: 1 and 40 were measured to arrive, 323 ends the game. Name the one beat to go to: everything on the way is passed by itself.');
        if (w?.here) return { what: w.what, nodes: list, already: true, chapter: w.chapter, state: 'verified' };
        if (w?.behind) throw new GtaError(`story.jump: ${w.what} lies behind: the story has passed it, and a jump only goes forward. Loading an earlier save brings it back.`);
        const skipped = w ? w.passes.missions : [];
        need(confirm, `story.jump(${w ? `"${w.what}"` : list.join(', ')}) moves the whole story to that point${skipped.length ? `: ${skipped.length} missions can count as played (${skipped.slice(0, 6).join(', ')}${skipped.length > 6 ? ', …' : ''})` : ': everything before it counts as done'}. The changed story stays out of the save until story.holdSaves(0, { keepStory: true })`);
        const before = await story.snapshot();
        if (before.mission) throw new GtaError('story.jump works from free roam only: end the running mission first.');
        // At its end the game's jump asks whatever the story is playing around the player (a scene, a talk, a mission's opening)
        // to stop, and waits for the answer, now and then for ever. So the player is taken away from all of it first, until
        // nothing of the story is loaded around them, and the jump begins from a story that holds still. That is not all of it:
        // two of fifteen jumps begun so still never ended.
        const from = await alone();
        await holdsStill(20);
        const said = await op('story.flow', { line: `jump ${list.join(' ')}` });
        const there = await poll(seconds, async () => {
          const s = await op('story.nodes', { nodes: list }, { timeout: 15000 }); return s.ticking && list.every(n => s.asked[n] === 'active') ? s : null; });
        // Beats go on opening and closing after it arrived: whoever compares from here on needs a story that holds still.
        if (there) await holdsStill(30, true);
        // Back to where they were, unless the jump itself put them somewhere.
        if (there && from && Math.hypot(...(await globals.me.pos()).slice(0, 2).map((v, i) => v - from.to[i])) < 60) await globals.me.teleport(from.pos).catch(() => {});
        const began = there ? (await story.running()).mission : null;
        const chapter = w ? await globals.story.flags() : null, right = there && (!w?.chapterWanted || chapter.chapter === w.chapterWanted);
        return { ...(w ? { what: w.what } : {}), nodes: list, ...(chapter ? { chapter } : {}), ...(w ? { passed: skipped } : {}), ...(from?.still ? { stillLoaded: from.still } : {}), ...(began ? { began } : {}), output: said.output, changes: diff(before, await story.snapshot()), saves: await savesNow(), state: right ? 'verified' : 'partial', ...(right ? {} : { reason: there ? `the story arrived, but the game says chapter ${chapter.chapter}` : 'the jump had not arrived in that time and may still be going; the story stands still until it does, and no other jump is taken. Starting the game again brings the saved story back' }) };
      },
      async addMoney(amount, { to } = {}) {
        const pay = async (n, where) => await op('money.add', { amount: n, to: where }, { timeout: 12000 }), r = await pay(amount, to ?? 'wallet'), left = amount - (r.after - r.before);
        if (!(amount > 0 && left > 0) || (to ?? 'wallet') !== 'wallet') return r;
        const full = `the wallet is full at ${r.after}`;
        const s = await pay(left, 'stash').catch(e => ({ state: 'failed', reason: e.message })), went = Math.max(0, (s.after ?? 0) - (s.before ?? 0)), ok = went === left, paid = r.after - r.before + went;
        return { ...r, amount, paid, ...(went ? { stash: { before: s.before, after: s.after } } : {}), state: ok ? 'verified' : 'partial', reason: ok ? `${full}: ${left} went to the stash` : `${paid} of ${amount} was paid: ${full}${s.after !== undefined ? ` and the stash at ${s.after}` : ''}, the most the game lets anybody hold now` };
      },
      async holdSaves(seconds, { everyone = false, keepStory = false } = {}) { if (seconds === undefined && !everyone && !keepStory) return await op('saves.hold', {}); if (typeof seconds !== 'number' || !(seconds >= 0 && seconds <= 3600)) throw new GtaError('story.holdSaves(seconds): 1 to 3600 (an hour at a time), 0 lets saves go on, without a number it only reads.'); if (keepStory && seconds) throw new GtaError('story.holdSaves: keepStory lets the changed story into the save, so it goes with 0 seconds.'); return await op('saves.hold', { ms: seconds * 1000, ...(everyone ? { everyone } : {}), ...(keepStory ? { keepStory } : {}) }); },
      async flow(line = '', { confirm = false } = {}) {
        const verb = String(line).trim().split(/\s+/)[0].toLowerCase(), changes = verb && !['active', 'finished', 'guid', 'ctl', 'help', 'find', 'node', 'list', 'show'].includes(verb);
        if (changes && !confirm) throw new GtaError(`story.flow("${line}") changes the story and the save. Pass { confirm: true } when the user asked for exactly that.`);
        const said = await req('story.flow', { line: String(line) }), text = said.value?.output || '';
        // A list that is longer than asked for ends with a line that ViceHook marks as an error; what it lists is right.
        if (said.ok === false && /^(active|finished)$/.test(verb) && /\(listed \d+ of \d+/.test(text)) return { output: text, state: 'partial', reason: 'only as many nodes as asked for are listed' };
        if (said.ok === false) throw new GtaError('story.flow: ' + (said.reason || said.state) + (said.reason ? '' : ': ' + text.slice(-300)));
        return { ...said.value, ...(changes ? { saves: await savesNow() } : {}), state: said.state };
      },
      async phone(thread, { limit = 40 } = {}) { return await op('phone.read', thread === undefined ? {} : { thread, limit }); },
  };
  // Other mods send events of their own, so a name that is not the addon's can be right.
  const EVENTS = ['player_spawned', 'player_died', 'entered_vehicle', 'left_vehicle', 'wanted_changed', 'mission_started', 'mission_ended', 'save_started', 'save_done', 'wheel_item_chosen'];
  const heard = (call, names) => { for (const n of [].concat(names ?? [])) if (!EVENTS.includes(n)) log(`${call}: "${n}" is no event of Auteur's own, only another mod could send it.${nearestOf(n, EVENTS)}`); };
  return { globals: {
    story,
    events: {
      async next(names, { seconds = 30, since } = {}) {
        heard('events.next', names);
        const r = await req('events.wait', { ...(names ? { names: [].concat(names) } : {}), ms: seconds * 1000, ...(since !== undefined ? { since } : {}) }, { timeout: seconds * 1000 + 5000 });
        if (r.state !== 'verified' && r.state !== 'timed_out') throw new GtaError(`events.next: ${r.reason || r.state}`);
        return { ...r.value, state: r.state };
      },
      async recent({ names, since, limit = 100 } = {}) { heard('events.recent', names); return await op('events.read', { ...(names ? { names: [].concat(names) } : {}), ...(since !== undefined ? { since } : {}), limit }); },
    },
  } };
}
// What the three mission checks have in common: the mission is on offer and nothing runs (the control), it is started at
// its marker, and its own script, the story standing still for it and the objective on the screen are read back. The mark of
// all the story's nodes is logged before and after: the same mark in the next run shows that loading the save put it back.
const missionCheck = (title, body, { arrive = '', objective = true, still = true } = {}) => `
      // Never shorter than a hold that is on already, and not let go at the end: that would write the changed story into the save.
      if ((await story.status()).savesHeldForS < 900) await story.holdSaves(900);
      const mark = s => { let h = 5381; for (const id of [...s.active].sort().concat('|', [...s.done].sort())) for (const c of id) h = (h * 33 + c.charCodeAt(0)) >>> 0; return s.active.length + ' active, ' + s.done.length + ' done, mark ' + h.toString(16); };
      const free = async () => { for (const end = Date.now() + 30000; Date.now() < end; await sleep(1000)) { const s = await story.status(); if (!s.missionInProgress && s.flow.ticking) return true; } return false; };
      // No mission, no text of one, and the story ticks: a mission that is on is given up, one that only lies ready is walked away from.
      const clear = async (looks = 1) => { let quiet = 0; for (const end = Date.now() + 60000; Date.now() < end; await sleep(2000)) { const r = await story.running(); if (r.mission) { quiet = 0; if (r.mission.loaded) log('still running, given up:', r.mission.title, (await story.leave({ confirm: true }).catch(e => ({ state: e.message }))).state); } else if (!words(r) && (await story.status()).flow.ticking) { if (++quiet >= looks) return true; } else { quiet = 0; await me.teleport(to, { exact: true }).catch(() => {}); } } return false; };
      // Back to where this check found the player: a spot that is known to hold somebody.
      const to = await me.pos(), usable = async () => { await me.teleport(to, { exact: true }); const at = await me.pos(); return (await me.health()) > 0 && Math.hypot(at[0] - to[0], at[1] - to[1]) < 5; };
      const m = (await story.missions()).find(m => m.title === ${JSON.stringify(title)}), a = await story.snapshot(); log('story before:', mark(a), m, a.mission, a.ticking, a.objective);
      await expect('control: it is on offer, no mission runs and the story ticks', !!m?.waiting && !a.mission && a.ticking);
      // Anything can leave words on the screen: the mission's own are others than those that stood there before it.
      const words = r => r.objective && r.objective !== a.objective ? r.objective : null;
      const head = (await events.recent({ limit: 1 })).headSeq;
      const begin = async () => {
        const s = await story.start(m.node, { confirm: true }); log('started:', s.state, s.reason ?? '', s.mission);
        await expect('its own script runs and is at a stage', s.state === 'verified' && s.mission.guid === m.guid && s.mission.name === m.name && s.mission.stage !== '0x00000000');
${still ? `
        await expect('the story stands still for it', (await story.status()).flow.ticking === false);` : ''}
        let r = await story.running(); for (const end = Date.now() + ${objective ? 45000 : 5000}; !words(r) && Date.now() < end; r = await story.running()) await sleep(1000);
        log('running:', r.mission, r.objective);
        await expect('${objective ? 'the objective on the screen is read' : 'it is still the mission that runs'}', ${objective ? '!!words(r) && ' : ''}r.mission?.guid === m.guid);
      };
      let over = false, saves = [];
      try {${arrive}
        await begin(); await shot({ maxWidth: 900 }).catch(() => {});${body}
      } finally {
        // Whatever failed: the next check does not begin inside this mission.
        over = await clear().catch(e => { log('could not end it:', e.message); return false; });
        const seen = (await events.recent({ since: head })).events.map(e => e.event); saves = seen.filter(e => /^save_/.test(e));
        log('story after:', mark(await story.snapshot()), seen.join(' '));
      }
      await expect('the game made no save while they were held', !saves.length);
      await expect('it ends as it began: no mission runs and none of its words are on the screen', over);
      return true;`;
export const checks = [
  { name: 'game: the story, its money and the phone can be read', in: ['game'], code: 'const s = await story.status(); const p = await story.phone(); log(s, p.threads.length); return s.flow && s.money.wallet >= 0 && typeof s.missionInProgress === "boolean" && Array.isArray(p.threads)' },
  { name: 'game: the story offers named missions with markers, and every call that changes it refuses without confirm', in: ['game'], code: `
      const list = (await story.missions()).filter(m => m.title); log(list.map(m => [m.title, m.id, m.node, m.distance]));
      await expect('at least three titled missions are on offer', list.length >= 3);
      await expect('each has a node, a content id and a marker on the map', list.every(m => /^0x[0-9A-F]{8}$/.test(m.node) && m.guid && m.at?.some(v => v)));
      const m = list[0], a = await story.snapshot(), pos = await me.pos(), said = {};
      const tries = { start: () => story.start(m.node), pass: () => story.pass(), 'pass one on offer': () => story.pass({ mission: m.node }), leave: () => story.leave(), fail: () => story.fail(), skip: () => story.skip(), retry: () => story.retry(), restart: () => story.restart(), jump: () => story.jump('chapter 5'), 'flow pass': () => story.flow('pass ' + m.node) };
      for (const [name, f] of Object.entries(tries)) { try { await f(); said[name] = 'it went through'; } catch (e) { said[name] = e.message; } }
      log(said);
      for (const [name, text] of Object.entries(said)) await expect(name + ' without confirm is refused, and says so', /confirm: true/.test(text));
      // With confirm, but too large: refused by the language and, on the way around it, by the addon. The second names no
      // node at all, which ViceHook turns down by itself: were the limit missing, the check would fail and still start nothing.
      const many = Array.from({ length: 41 }, (_, i) => '0x' + (i + 1).toString(16));
      for (const [name, f] of [['story.jump', () => story.jump(many, { confirm: true })], ['story.flow', () => story.flow('jump ' + many.map(() => 'none').join(' '), { confirm: true })]]) { let text = 'it went through'; try { await f(); } catch (e) { text = e.message; } log(name, text); await expect(name + ' refuses a jump to 41 nodes and says how many it takes', /at most 40 nodes/.test(text)); }
      await sleep(1500);
      const d = await story.changes(a); log(d);
      await expect('no story node, money or mission changed', d.same && !Object.keys(d.money).length && !d.mission.now);
      await expect('the player was not moved', Math.hypot(...(await me.pos()).map((v, i) => v - pos[i])) < 5);
      return true` },
  { name: 'game: Lab Fees is started at its marker and failed: it is not passed, and free roam comes back', in: ['game'], changes: true, code: missionCheck('Lab Fees', `
        const p = await story.fail({ confirm: true }); log('failed:', p.state, p.reason ?? '', p.died, p.mission);
        await expect('the player died and that run of the mission ended', p.died && p.state === 'verified');
        // Dead, the player wakes near the marker and the mission begins again by itself some seconds later: it is given up then.
        await expect('the story goes on and no mission runs, for ten seconds on end', await clear(5));
        const d = await story.changes(a); log('against before:', d);
        await expect('its node is still open: a failure is no pass', !d.closed.some(n => n.node === m.node) && !d.done.some(n => n.node === m.node));
        await expect('the player can be used', await usable());`, { objective: false }) },  // its first words come some time after it began, not always within 45 s
  { name: 'game: Raceway Introduction is started at its marker by car and given up: it stays on offer and the story is as before', in: ['game'], changes: true, code: tidy(missionCheck('Raceway Introduction', `
        const p = await story.leave({ confirm: true }); log('left:', p.state, p.reason ?? '', p.changes);
        await expect('it ended', p.state === 'verified');
        await expect('the story goes on and no mission runs', await free());
        const d = await story.changes(a); log('against before:', d);
        await expect('every story node is as it was before', d.same);
        await expect('it is on offer again', (await story.missions()).some(x => x.node === m.node && x.waiting));
        await expect('the player can be used', await usable());`, { arrive: `
        // It is for a player who drives up. Its first stage has no words on the screen yet, and the story goes on beside it.
        await spawn.vehicle('banshee', { inside: true });`, objective: false, still: false })) },
  { name: 'game: Unwanted Attention is started and given up, a pass past it is refused, and the story is as before', in: ['game'], changes: true, code: missionCheck('Unwanted Attention', `
        // A change refused because the mission runs: the saves must not wait for it, or what the player does next is never saved.
        const h = await story.status(); let no = 'it went through'; try { await story.flow('pass ' + m.node, { confirm: true }); } catch (e) { no = e.message; }
        const h2 = await story.status(); log('refused:', no, h.storyChanged, h2.storyChanged, h2.savesHeldForS);
        await expect('a pass by the graph is refused while the mission runs', /refused, nothing done/.test(no));
        await expect('the refused change holds no saves; the hold of this run goes on', h2.storyChanged?.by === h.storyChanged?.by && h2.savesHeld && h2.savesHeldForS > 0);
        const l = await story.leave({ confirm: true }); log('left:', l.state, l.reason ?? '');
        await expect('given up, it ended', l.state === 'verified' && await free());
        const same = await story.changes(a); log('against before:', same);
        await expect('put back: every story node is as it was before', same.same);
        await expect('control: giving up passed nothing, it is on offer again', (await story.missions()).some(x => x.node === m.node && x.waiting));
        await expect('the player can be used', await usable());`) },
  { name: 'game: Unwanted Attention is started and its stage begun again: a new run of its script, and the player put back', in: ['game'], changes: true, code: tidy(missionCheck('Unwanted Attention', `
        const first = (await story.running()).mission, spot = await me.pos(), off = async () => { const p = await me.pos(); return Math.hypot(p[0] - spot[0], p[1] - spot[1]); };
        await me.teleport([spot[0] + 25, spot[1] + 25]); await sleep(6000);
        const same = (await story.running()).mission; log('nothing asked:', first.thread, same?.thread, await off());
        await expect('control: with nothing asked the same run goes on, and the player stays 35 m away', !!first.thread && same?.thread === first.thread && await off() > 25);
        const t = await story.retry({ confirm: true }); log('retry:', t.state, t.reason ?? '', t.now, await off());
        await expect('retry: its script was started again, at the same stage', t.state === 'verified' && !!t.now && t.now.thread !== first.thread && t.now.stage === first.stage);
        await expect('the player is back where the stage begins', await off() < 15);
        const l = await story.leave({ confirm: true }); log('left:', l.state, l.reason ?? '');
        await expect('given up, every story node is as it was before', l.state === 'verified' && await free() && (await story.changes(a)).same);`, { objective: false })) },
  { name: 'game: Unwanted Attention is started, a stage skipped, and the mission begun again from its first', in: ['game'], changes: true, code: tidy(missionCheck('Unwanted Attention', `
        const first = (await story.running()).mission;
        const k = await story.skip({ confirm: true }); log('skip:', k.state, k.reason ?? '', k.now, k.saves);
        await expect('skip: a new run of its script, at another stage', k.state === 'verified' && k.now.thread !== first.thread && k.now.stage !== first.stage);
        await expect('the saves are held after a skip', (await story.status()).storyChanged?.by === 'story.skip');
        const b = await story.restart({ confirm: true }); log('restart:', b.state, b.reason ?? '', b.now);
        await expect('restart: a new run again, at the first stage', b.state === 'verified' && b.now.thread !== k.now.thread && b.now.stage === first.stage);
        const l = await story.leave({ confirm: true }); log('left:', l.state, l.reason ?? '');
        await expect('given up, every story node is as it was before', l.state === 'verified' && await free() && (await story.changes(a)).same);`, { objective: false })) },
  { name: 'game: Unwanted Attention is started and passed: its node closes, the next opens, and the save is kept from it', in: ['game'], changes: true, code: missionCheck('Unwanted Attention', `
        const p = await story.pass({ confirm: true }); log('passed:', p.state, p.reason ?? '', p.flags, p.changes);
        await expect('the pass was read back', p.state === 'verified');
        await expect('its node closed', p.changes.closed.some(n => n.node === m.node));
        await expect('what follows it opened', p.changes.opened.length > 0);
        // The changed story and the save: the addon holds the saves for it, not the hold of this run.
        const kept = await story.status(); log('the save:', p.saves, kept.storyChanged, kept.savesHeldForS);
        await expect('the saves are held for the changed story, and the answer says so', kept.savesHeld && !!kept.storyChanged && /^held: the changed story/.test(p.saves));
        await expect('it is no longer on offer', !(await story.missions()).some(x => x.node === m.node));
        await expect('the story goes on and no mission runs', await free());
        await expect('the player can be used after it', await usable());`) },
  { name: 'game: getting into a car is an event', in: ['game'], changes: true, code: tidy('const car = await spawn.vehicle("banshee", { inside: false }); try { const head = (await events.recent({ limit: 1 })).headSeq; await me.enter(car); const e = await events.next("entered_vehicle", { seconds: 6, since: head }); log(e); return e.event === "entered_vehicle" } finally { await me.leave().catch(() => {}); await car.delete(); }') },
  { name: 'game: money goes to the account that was named and to no other, and an account the game has not opened refuses it', in: ['game'], changes: true, code: `
      // The stash gives nothing back, so 25 stay in it: in this session, which writes no save.
      const held = (await story.status()).savesHeldForS; await story.holdSaves(120);
      const money = async () => (await story.status()).money, others = (a, b, but) => Object.keys(a).every(k => k === but || a[k] === b[k]);
      try {
        const before = await money(); let odd = ''; try { odd = (await story.addMoney(25, { to: 'the moon' })).state; } catch (e) { odd = 'refused: ' + e.message; } const same = await money();
        await expect('an account that does not exist is refused and nothing moves', /^(refused|failed)/.test(odd) && others(before, same));
        const r = await story.addMoney(25, { to: 'stash' }); await sleep(600); const after = await money();
        log(before, odd, r, after);
        await expect('25 went to the stash', r.state === 'verified' && after.stash === before.stash + 25);
        await expect('and nothing to the wallet or the others', others(before, after, 'stash'));
        let c = ''; try { c = (await story.addMoney(25, { to: 'checking' })).state; } catch (e) { c = 'refused: ' + e.message; } await sleep(600); const end = await money(); log('checking', c, end);
        await expect('checking: either the 25 are there and said to be, or it is refused and nothing moved', c === 'verified' ? end.checking === after.checking + 25 && others(after, end, 'checking') : /^(refused|failed)/.test(c) && others(after, end));
        return true;
      } finally { await story.holdSaves(held > 0 ? held : 0); }` },
  { name: 'game: money goes in and comes out again, with saves held', in: ['game'], changes: true, code: `
      const first = await story.status(), was = first.savesHeldForS, changed = !!first.storyChanged;
      await story.holdSaves(30);
      const a = await story.addMoney(25), b = await story.addMoney(-25), s = await story.status();
      await story.holdSaves(0); const off = (await story.status()).savesHeld; await story.holdSaves(was);
      let bad = 'it went through'; try { await story.flow('pass 0x1'); } catch (e) { bad = e.message; }
      log(a, b, { was, changed, off });
      await expect('25 came in, read before and after', a.state === 'verified' && a.after - a.before === 25);
      await expect('and went out again', b.state === 'verified' && b.after === a.before);
      await expect('the saves were held meanwhile', s.savesHeld && s.savesHeldForS > 20);
      // Whatever held them before goes on: another client's hold, or a changed story.
      await expect('with 0 only the hold of this check ended', was > 0 || off === changed);
      await expect('the hold is as it was before', (await story.status()).savesHeld === (was > 0 || changed));
      await expect('a line that changes the story is refused without confirm', /confirm: true/.test(bad));
      return true` },
];
