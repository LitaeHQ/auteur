// Where the story stands, its money and phone, holding saves while a scene is staged, and the game's events as they happen.
export const api = [
  { name: 'story.status', sig: 'story.status({ nodes = 0 } = {})', returns: '{ missionInProgress, mission, missionFrom, flow: { running, ticking, busy, activeNodes }, money: { wallet, stash, checking, savings }, autosaving, savesHeld, savesHeldForS, storyChanged: { by, agoS } | null, activeMissionScripts }', tags: ['mission', 'story', 'progress', 'chapter', 'money', 'cash', 'am I on a mission', 'save'],
    summary: 'Is a mission in progress, what the story flow is doing, the money in each place, whether the game is saving, and which scripts of the story are running. Look before you teleport or spawn: a mission can fail.', example: 'const s = await story.status(); return { busy: s.missionInProgress, cash: s.money.wallet }' },
  { name: 'story.addMoney', sig: 'story.addMoney(amount, { to = "wallet" | "stash" | "checking" } = {})', returns: '{ before, after, amount, state }', changes: 'save', tags: ['money', 'cash', 'rich', 'give money', 'bank', 'pay'],
    summary: 'Pay money in the way the game does (a negative amount takes it out of the wallet), read before and after. It is part of the save. What goes to the stash stays there: the game does not let it be taken out this way. checking works once the story has opened the account.', example: 'return await story.addMoney(5000)' },
  { name: 'story.holdSaves', sig: 'story.holdSaves(seconds)  |  story.holdSaves(0, { everyone = false, keepStory = false } = {})', returns: '{ held, storyChanged, ms, waiting, state }', changes: 'saves', tags: ['autosave', 'do not save', 'protect save', 'prevent saving', 'safe'],
    summary: 'Keep the game\'s autosaves waiting while a scene is staged, so an experiment does not end up in the save. Saves asked for meanwhile are made when it ends. It ends after `seconds`, with 0, or when the agent disconnects; one that another agent asked for goes on (held says so), unless everyone: true. A pause does not end it. Only what the game\'s own scripts ask for is held, not a save asked for through native.call. The game does not know a save is held, so a hold does not bring up "Couldn\'t Autosave". A save the player makes in the pause menu is not held. After a call that changes the story (story.pass, skip, jump, flow) the saves stay held by themselves, whatever hold ends and whoever disconnects, until the save is loaded again or the game is started again: that brings the old story back. Only story.holdSaves(0, { keepStory: true }) lets a changed story into the save; do that when the user wants to keep it.', example: 'await story.holdSaves(300); return (await story.status()).savesHeld' },
  { name: 'story.flow', sig: 'story.flow(line = "", { confirm = false } = {})', returns: '{ output, state }', changes: 'story', tags: ['mission skip', 'pass mission', 'start mission', 'story node', 'jump', 'unlock', 'chapter', 'progress story'],
    summary: 'The story\'s own graph, through ViceHook\'s flow command: "" for the status, "active 40" lists active nodes, "ctl" the controller. Lines that change the story ("pass 0x...", "arm 0x...", "stop", "start", "post") need confirm: true, can lock missions: only when the user asked for it. The game then stops saving until it is started again, so nothing of it is kept unless you call story.holdSaves(0, { keepStory: true }).', example: 'return (await story.flow()).output' },
  { name: 'story.missions', sig: 'story.missions({ near } = {})', returns: '[{ title, id, node, name, guid, at, distance, unlocked, waiting }]', tags: ['missions', 'which missions', 'available missions', 'next mission', 'mission list', 'story beats', 'quests', 'jobs'],
    summary: 'The missions and beats the story offers right now, from its own graph: title, id, story node, marker and distance; those with a title first, nearest first. Beats without a title are the story\'s small steps.', example: 'return (await story.missions()).filter(m => m.title).map(m => [m.title, m.distance])' },
  { name: 'story.running', sig: 'story.running()', returns: '{ inProgress, mission: { id, title, name, kind, node, stage, phase, script, guid, loaded } | null, ready, objective, content: [{ name, guid, script }] }', tags: ['current mission', 'what mission am I on', 'objective', 'mission stage', 'mission progress', 'what do I have to do'],
    summary: 'The mission that is running, read from its own script object: which one, the stage it is at, and the objective text on the screen. ready lists beats whose script is there but which have not begun, and activities that go on beside the story; content every script the story has running, intros too.', example: 'const r = await story.running(); return r.inProgress ? `${r.mission.title}: ${r.objective}` : "free roam"' },
  { name: 'story.start', sig: 'story.start(mission, { confirm = false, seconds = 40 } = {})', returns: '{ mission, objective, script, changes, before, state }', changes: 'story', tags: ['start mission', 'play mission', 'begin mission', 'launch mission', 'trigger mission', 'story beat'],
    summary: 'Start an offered mission or beat, named by title, id or story node, the way the game does: the player is put at its marker (in the vehicle, when in one) and the game starts it. Needs confirm: true. verified = its own script runs and is at a stage; partial = only its script is there, and it still waits for something (the hour, a talk, the other character).', example: 'const s = await story.start("Gear Up", { confirm: true }); return [s.state, s.objective]' },
  { name: 'story.pass / leave / fail / skip / retry / restart', sig: 'story.pass({ mission, confirm, result = 0, seconds })  |  story.leave({ confirm })  |  story.fail({ confirm })  |  story.skip({ confirm })  |  story.retry({ confirm })  |  story.restart({ confirm })', returns: '{ action, before, changes: { done, opened, closed, undone, money, mission, same }, saves, state }', changes: 'story', tags: ['pass mission', 'complete mission', 'finish mission', 'fail mission', 'abandon mission', 'quit mission', 'skip section', 'restart checkpoint', 'mission skip'],
    summary: 'End or move the running mission through its own functions: pass it (with mission: one on offer, without playing it), give it up, fail it (the player dies), skip to its next stage, begin the stage it is at again (retry), begin the whole mission again (restart). Each needs confirm: true and says what the story shows afterwards. After pass and skip, saves says how the save stands: the game does not save the changed story until story.holdSaves(0, { keepStory: true }); without that, starting the game again brings the old story back. Tell the user which it is.', example: 'const [m] = await story.missions(); const r = await story.pass({ mission: m.node, confirm: true }); await check("its node is no longer open", () => [...r.changes.done, ...r.changes.closed].some(n => n.node === m.node)); return { state: r.state, opened: r.changes.opened }' },
  { name: 'story.jump', sig: 'story.jump(nodes, { confirm = false, seconds = 60 } = {})', returns: '{ nodes, output, changes, saves, state }', changes: 'story', tags: ['jump to mission', 'chapter', 'story progress', 'unlock mission', 'go to chapter', 'mission select'],
    summary: 'Move the whole story to a beat with the game\'s own jump: what comes before it counts as done. From free roam, with confirm: true, at most 40 nodes (more is refused: 323 at once ended the game). The game does not save the changed story until story.holdSaves(0, { keepStory: true }): without that, starting the game again brings the old one back.', example: 'return (await story.jump("0xAA6777D0", { confirm: true })).state' },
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
export function install({ op, req, GtaError, E, globals, sleep }) {
  const need = (confirm, what) => { if (!confirm) throw new GtaError(`${what}. Pass { confirm: true } when the user asked for exactly that.`); };
  const poll = async (seconds, look) => { const until = Date.now() + seconds * 1000; for (;;) { const got = await look(); if (got || Date.now() >= until) return got; await sleep(700); } };
  const offer = (m, me) => ({ title: m.title, id: IDS.get(m.name) || null, node: m.node, name: m.name, guid: m.guid, at: m.at, distance: me && m.at ? Math.round(Math.hypot(m.at[0] - me[0], m.at[1] - me[1], m.at[2] - me[2])) : null, unlocked: m.unlocked, waiting: m.waiting });
  const find = async which => {
    const key = String(which?.node || which || '').trim().toLowerCase(), all = await story.missions();
    const hit = key && (all.find(m => [m.node, m.id, m.name, m.guid].some(v => v && String(v).toLowerCase() === key)) || all.find(m => m.title?.toLowerCase() === key));
    if (!hit) throw new GtaError(`"${which}" is not on offer now. On offer: ${all.filter(m => m.title).map(m => m.title).join(', ') || 'nothing with a title'}.`);
    return hit;
  };
  // What is different between two snapshots: nodes that got done, opened or went away, the money, the running mission.
  const diff = (a, b) => {
    const was = { active: new Set(a.active), done: new Set(a.done) }, now = { active: new Set(b.active), done: new Set(b.done) }, names = { ...a.names, ...b.names };
    const show = ids => ids.map(node => ({ node, mission: names[node] || null }));
    const money = Object.fromEntries(Object.keys(b.money || {}).filter(k => b.money[k] !== a.money?.[k]).map(k => [k, { was: a.money?.[k] ?? null, now: b.money[k] }]));
    return { done: show(b.done.filter(n => !was.done.has(n))), opened: show(b.active.filter(n => !was.active.has(n))), closed: show(a.active.filter(n => !now.active.has(n) && !now.done.has(n))), undone: show(a.done.filter(n => !now.done.has(n))), money, mission: { was: a.mission, now: b.mission }, same: ![[b.done, was.done], [b.active, was.active], [a.done, now.done], [a.active, now.active]].some(([ids, set]) => ids.some(n => !set.has(n))) };
  };
  // The game's own flags of a content, before and after: a pass adds one.
  const flagsOf = async (name, before) => ({ was: before.flags?.[name] ?? null, now: (await op('story.nodes', { names: [name] }, { timeout: 15000 }).catch(() => null))?.asked?.flags?.[name] ?? null });
  const end = async (action, confirm, what, seconds, more = {}) => {
    need(confirm, `story.${action}() ${what}`);
    const before = await story.snapshot(), m = before.mission;
    if (!m) throw new GtaError(`story.${action}: no story mission is running.`);
    const said = await op('story.act', { action, confirm: true, script: m.script, ...more }, { timeout: 15000 });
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
  const savesNow = async () => { const s = await op('story.status', {}).catch(() => null); return s?.storyChanged ? 'held: the changed story is not in the save, and starting the game again brings the old one back. story.holdSaves(0, { keepStory: true }) keeps the change; until then the game saves nothing else either, unless the player saves in the pause menu' : s?.savesHeld ? 'held by a hold that ends' : s ? 'free: the game saves as usual' : 'unknown: the story could not be read'; };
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
        const m = await find(which);
        need(confirm, `story.start("${m.title || m.id || m.node}") starts that mission by moving the player to its marker: free roam ends, and the story and the save can change`);
        const before = await story.snapshot();
        if (before.mission) throw new GtaError(`story.start: "${before.mission.title || before.mission.name}" is running already. End it first with story.pass, story.fail or story.leave.`);
        if (!m.at) throw new GtaError(`story.start: ${m.title || m.node} has no marker on the map: the story starts it itself when its time comes.`);
        // A player who sits in a vehicle comes in it: some beats (the raceway's) are for one who drives up.
        const car = await globals.me.vehicle(), go = at => car ? car.move(at) : globals.me.teleport(at);
        // The game starts a mission for a player who comes to its marker, not for one who stands there: after one was given up,
        // 60 m away and back was not enough, 150 m was. Not every direction has ground to stand on.
        const far = async () => { const p = await globals.me.pos(); return Math.hypot(p[0] - m.at[0], p[1] - m.at[1]); };
        const leaveMarker = async (m2, wanted) => { for (const [x, y] of [[m2, 0], [-m2, 0], [0, m2], [0, -m2]]) { await go(car ? [m.at[0] + x, m.at[1] + y, m.at[2]] : [m.at[0] + x, m.at[1] + y]).catch(() => {}); if (await far() > wanted) break; } await sleep(3000); };
        if (await far() < 150) await leaveMarker(200, 150);
        await go(m.at);
        let seen = null;
        const begun = async () => { const r = await story.running(); if (r.content.some(c => c.guid === m.guid)) seen = r.content.find(c => c.guid === m.guid); return r.mission && (r.mission.guid === m.guid || r.mission.name === m.name) && r.mission.loaded ? r : null; };
        // Put down inside the marker while the mission's script was still loading, the player never came into it: then it is
        // left and entered again, first so near that the script stays loaded (85 m does, 200 m does not), then from afar.
        // Not once the story stands still: then the mission's opening is on.
        let on = null; const end = Date.now() + seconds * 1000, left = () => (end - Date.now()) / 1000;
        for (let n = 0; !on && (n === 0 || left() > 0); n++) {
          const opening = n > 0 && (await op('story.status', {})).flow?.ticking === false;
          if (n && !opening) { await (seen && n % 2 ? leaveMarker(85, 60) : leaveMarker(200, 150)); await go(m.at); }
          on = await poll(opening ? left() : Math.min(Math.max(left(), 1), n ? 12 : 8), begun);
        }
        const state = on ? 'verified' : seen ? 'partial' : 'failed';
        return { offered: m, mission: on?.mission || null, objective: on?.objective || null, script: seen, changes: diff(before, await story.snapshot()), before, state, ...(on ? {} : { reason: seen ? 'its script runs, but it had not got to its first stage in that time' : 'the game did not start it in that time' }) };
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
      async jump(nodes, { confirm = false, seconds = 60 } = {}) {
        const list = [].concat(nodes).map(n => typeof n === 'number' ? hex32(n) : String(n));
        if (!list.length || list.some(n => !/^0x[0-9a-f]{1,8}$/i.test(n))) throw new GtaError('story.jump(nodes): node ids such as "0xAA6777D0", from story.missions() or story.snapshot().');
        // 1 and 40 nodes arrived within 6 s; 323 at once ended the game twice (December 24). The addon refuses it too.
        if (list.length > 40) throw new GtaError('story.jump takes at most 40 nodes: 1 and 40 were measured to arrive, 323 ends the game. Name the one beat to go to.');
        need(confirm, `story.jump(${list.join(', ')}) moves the whole story to that point: everything before it counts as done. The changed story stays out of the save until story.holdSaves(0, { keepStory: true })`);
        const before = await story.snapshot();
        if (before.mission) throw new GtaError('story.jump works from free roam only: end the running mission first.');
        const said = await op('story.flow', { line: `jump ${list.join(' ')}` });
        const there = await poll(seconds, async () => { const s = await op('story.nodes', { nodes: list }, { timeout: 15000 }); return s.ticking && list.every(n => s.asked[n] === 'active') ? s : null; });
        return { nodes: list, output: said.output, changes: diff(before, await story.snapshot()), saves: await savesNow(), state: there ? 'verified' : 'partial', ...(there ? {} : { reason: 'the jump had not arrived in that time' }) };
      },
      async addMoney(amount, { to = 'wallet' } = {}) { return await op('money.add', { amount, to }, { timeout: 12000 }); },
      async holdSaves(seconds, { everyone = false, keepStory = false } = {}) { if (typeof seconds !== 'number' || !(seconds >= 0 && seconds <= 3600)) throw new GtaError('story.holdSaves(seconds): 1 to 3600 (an hour at a time), 0 lets saves go on.'); if (keepStory && seconds) throw new GtaError('story.holdSaves: keepStory lets the changed story into the save, so it goes with 0 seconds.'); return await op('saves.hold', { ms: seconds * 1000, ...(everyone ? { everyone } : {}), ...(keepStory ? { keepStory } : {}) }); },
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
  return { globals: {
    story,
    events: {
      async next(names, { seconds = 30, since } = {}) {
        const r = await req('events.wait', { ...(names ? { names: [].concat(names) } : {}), ms: seconds * 1000, ...(since !== undefined ? { since } : {}) }, { timeout: seconds * 1000 + 5000 });
        if (r.state !== 'verified' && r.state !== 'timed_out') throw new GtaError(`events.next: ${r.reason || r.state}`);
        return { ...r.value, state: r.state };
      },
      async recent({ names, since, limit = 100 } = {}) { return await op('events.read', { ...(names ? { names: [].concat(names) } : {}), ...(since !== undefined ? { since } : {}), limit }); },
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
      const tries = { start: () => story.start(m.node), pass: () => story.pass(), 'pass one on offer': () => story.pass({ mission: m.node }), leave: () => story.leave(), fail: () => story.fail(), skip: () => story.skip(), retry: () => story.retry(), restart: () => story.restart(), jump: () => story.jump(m.node), 'flow pass': () => story.flow('pass ' + m.node) };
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
  { name: 'game: Raceway Introduction is started at its marker by car and given up: it stays on offer and the story is as before', in: ['game'], changes: true, code: missionCheck('Raceway Introduction', `
        const p = await story.leave({ confirm: true }); log('left:', p.state, p.reason ?? '', p.changes);
        await expect('it ended', p.state === 'verified');
        await expect('the story goes on and no mission runs', await free());
        const d = await story.changes(a); log('against before:', d);
        await expect('every story node is as it was before', d.same);
        await expect('it is on offer again', (await story.missions()).some(x => x.node === m.node && x.waiting));
        await expect('the player can be used', await usable());`, { arrive: `
        // It is for a player who drives up. Its first stage has no words on the screen yet, and the story goes on beside it.
        await spawn.vehicle('banshee', { inside: true });`, objective: false, still: false }) },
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
  { name: 'game: Unwanted Attention is started and its stage begun again: a new run of its script, and the player put back', in: ['game'], changes: true, code: missionCheck('Unwanted Attention', `
        const first = (await story.running()).mission, spot = await me.pos(), off = async () => { const p = await me.pos(); return Math.hypot(p[0] - spot[0], p[1] - spot[1]); };
        await me.teleport([spot[0] + 25, spot[1] + 25]); await sleep(6000);
        const same = (await story.running()).mission; log('nothing asked:', first.thread, same?.thread, await off());
        await expect('control: with nothing asked the same run goes on, and the player stays 35 m away', !!first.thread && same?.thread === first.thread && await off() > 25);
        const t = await story.retry({ confirm: true }); log('retry:', t.state, t.reason ?? '', t.now, await off());
        await expect('retry: its script was started again, at the same stage', t.state === 'verified' && !!t.now && t.now.thread !== first.thread && t.now.stage === first.stage);
        await expect('the player is back where the stage begins', await off() < 15);
        const l = await story.leave({ confirm: true }); log('left:', l.state, l.reason ?? '');
        await expect('given up, every story node is as it was before', l.state === 'verified' && await free() && (await story.changes(a)).same);`, { objective: false }) },
  { name: 'game: Unwanted Attention is started, a stage skipped, and the mission begun again from its first', in: ['game'], changes: true, code: missionCheck('Unwanted Attention', `
        const first = (await story.running()).mission;
        const k = await story.skip({ confirm: true }); log('skip:', k.state, k.reason ?? '', k.now, k.saves);
        await expect('skip: a new run of its script, at another stage', k.state === 'verified' && k.now.thread !== first.thread && k.now.stage !== first.stage);
        await expect('the saves are held after a skip', (await story.status()).storyChanged?.by === 'story.skip');
        const b = await story.restart({ confirm: true }); log('restart:', b.state, b.reason ?? '', b.now);
        await expect('restart: a new run again, at the first stage', b.state === 'verified' && b.now.thread !== k.now.thread && b.now.stage === first.stage);
        const l = await story.leave({ confirm: true }); log('left:', l.state, l.reason ?? '');
        await expect('given up, every story node is as it was before', l.state === 'verified' && await free() && (await story.changes(a)).same);`, { objective: false }) },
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
  { name: 'game: getting into a car is an event', in: ['game'], changes: true, code: 'const car = await spawn.vehicle("banshee", { inside: false }); try { const head = (await events.recent({ limit: 1 })).headSeq; await me.enter(car); const e = await events.next("entered_vehicle", { seconds: 6, since: head }); log(e); return e.event === "entered_vehicle" } finally { await me.leave().catch(() => {}); await car.delete(); }' },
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
