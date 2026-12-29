// A request that is a scene to film, as one description for film.take: every step becomes something an actor does at a second of the
// film, the camera cuts to whoever acts, hour and weather go into the same object. When one step is nothing an actor of film.take can do
// (a fire, a fight), this gives null, and the script records the calls themselves instead (index.mjs).
import { colourIn, hourIn, isNew, kmhIn, metresIn, secondsIn, skyIn, spokenIn, thingsIn } from './read.mjs';

const q = JSON.stringify, BODY = ['person', 'animal', 'jason', 'lucia', 'people'];
const FILMING = /\b(?:scene|film|record|capture|video|clip|shoot|footage|movie|cinematic)\b/;
// "Film a man walking along the beach" asks for the man and for his walk: what stands behind the word for filming is a step too.
const ONLY = /^(?:(?:and|then|please|now|can you|i want (?:you )?to|i want|make|get|take|give me|do|also) )*(?:me )?(?:a |an |the |some )?(?:(?:short|quick|nice|cool|cinematic|little|\w+ seconds?) )*(?:film|record|capture|video|clip|shoot|footage|movie|scene)(?:ing)?\b(?: (?:a|the) (?:clip|video|scene|film|movie|shot|whole (?:thing|scene)))?(?: (?:of|where|in which|showing|with))?\s*/;
const HAND = [[/\bwav(?:e|es|ing)\b/, 'wave hello', 2.5], [/\bnod/, 'nod yes', 2], [/\bshrug/, 'shrug', 2], [/\bsalut/, 'salute', 2.5], [/\bpoint(?:s|ing)?\b/, 'point', 2.5], [/\bthumbs? up/, 'thumbs up', 2.5], [/\bclap|\bapplaud/, 'clap', 3], [/\bcheer/, 'cheer', 3], [/\blaugh/, 'laugh', 3], [/\bdanc/, 'dance', 6], [/\bbows?\b/, 'bow', 2.5], [/\bstretch/, 'stretch', 4], [/\bblows? (?:me |him |her )?a kiss/, 'blow a kiss', 2.5]];
const VENUE = /^(?:bar|nightclub|club|diner|gym|hospital|hotel|church|garage|marina|beach|restaurant|cafe|shop|store)$/, KIND = { club: 'nightclub', restaurant: 'diner', store: 'convenience store', shop: 'convenience store' };
const M_S = { walk: 1.4, jog: 2.9, run: 4.6 };

export function filmOf(steps, { cast, quotes = [], unsure = [] }) {
  if (!steps.some(s => FILMING.test(s))) return null;
  const actors = [], keys = [], places = [], shot = { time: null, weather: null };
  let now = 0.5, more = '', last = null, carBefore = false, asked = null;
  const at = () => (more ? `${Math.round(now * 10) / 10}${more}` : String(Math.round(now * 10) / 10));
  const texts = [...quotes];
  const actor = n => {
    if (['me', 'jason', 'lucia'].includes(n.type)) return actors.find(a => a.name === 'me') ?? add({ name: 'me', me: true, body: true });
    if (n.pronoun) { const m = n.type === 'thing' ? actors.findLast(a => a.car) : actors.findLast(a => a.body && !a.me && !a.hidden); return m ?? null; }
    const had = actors.find(a => a.word === n.word) ?? (isNew(n) ? null : actors.findLast(a => (n.type === 'vehicle' ? a.car : a.body && !a.me && !a.hidden)));
    if (had && !had.hidden) return had;
    if (n.count > 1 || n.many) return null;                      // a crowd is no actor of a film
    const kind = n.type === 'vehicle' ? 'vehicle' : BODY.includes(n.type) ? 'ped' : null; if (!kind) return null;
    const known = cast.word(kind, n.text), word = known ?? (kind === 'vehicle' ? 'car' : /wom[ae]n|girl|lady/.test(n.text) ? 'woman' : 'man');
    if (!known) unsure.push(`the game has no ${kind === 'ped' ? 'person' : 'vehicle'} under "${n.text}": the script takes an ordinary ${word}`);
    return add({ name: cast.name(n.word), word: n.word, model: word, colour: kind === 'vehicle' ? colourIn(n.text) : null, car: kind === 'vehicle', body: kind === 'ped' });
  };
  const add = a => { a.do = []; actors.push(a); return a; };
  const does = (a, what, lasts) => { a.do.push(`{ at: ${at()}, ${what} }`); if (!a.acted) { a.acted = true; } now += lasts; last = a; };
  const look = (a, wide) => { const was = keys.at(-1); if (was?.a === a && was.wide === wide) return; keys.push({ a, wide, at: keys.length ? at() : '0' }); };
  const place = n => { const had = places.find(p => p.word === n.word); if (had) return had; if (!VENUE.test(n.word) && !cast.where(n)) return null; const p = { word: n.word, name: cast.name(n.word), text: n.text, venue: VENUE.test(n.word) }; places.push(p); return p; };

  for (const raw of steps) {
    const step = raw.toLowerCase().trim().replace(/^(?:then|and|now) /, '');
    let t = FILMING.test(step) ? step.replace(ONLY, '').trim() : step;
    const hour = hourIn(t), sky = skyIn(t), secs = secondsIn(step);
    if (hour) { shot.time = hour[0] + hour[1] / 60; } if (sky) shot.weather = sky;
    if (FILMING.test(step)) { if (secs) asked = secs; t = t.replace(/\b(?:it|that|this|all|everything|the whole (?:thing|scene)|the scene)\b/, '').replace(/^(?:all|of|the|a)$/, '').trim(); }
    if (FILMING.test(t) && !thingsIn(t).length) continue;
    const things = thingsIn(t), who = things.find(n => !n.prep && (BODY.includes(n.type) || n.type === 'vehicle' || n.type === 'me')) ?? null;
    const rest = t.replace(/\b(?:in slow ?motion|slow motion|with sound|from (?:the|a) \w+|(?:for )?\w+ seconds?|please)\b/g, '').trim();
    const verb = re => re.test(rest);
    if (!rest || (hour || sky) && things.every(n => n.pronoun) && (!things.length || FILMING.test(step))) continue;
    if (verb(/\b(?:slow ?mo|slow|orbit|circl|zoom|drone|close ?up|helicopter angle|follow(?:ing)? me|music|title|caption|if|when|whenever|every)\b/)) return null;
    let a = who ? actor(who) : last;
    if (!a) return null;
    const out = /\b(?:out|exits?)\b/, target = things.findLast(n => n !== who && (n.prep || n.type === 'me')), away = verb(/\b(?:away|off)\b/);
    // ---- a car ----
    if (a.car || verb(/\bdriv(?:e|es|ing)\b/) && a.body) {
      const car = a.car ? a : actors.findLast(x => x.car) ?? (things.find(n => n.type === 'vehicle') ? actor(things.find(n => n.type === 'vehicle')) : null); if (!car) return null;
      if (verb(/\b(?:driv|pull|arriv|com|roll|race|rac|speed|cruis|go|stop|park)\w*\b/)) {
        if (a.body && !car.driver) car.driver = a;
        car.driver ??= 'later';
        const kmh = kmhIn(rest) ?? (verb(/\b(?:fast|speed|rac)/) ? 70 : 30);
        const by = Math.round((35 / (kmh / 3.6) + 2) * 10) / 10;
        look(car, true);
        if (away || car.came && !verb(/\bup\b/)) does(car, `drive: on(90, 0), speedKmh: ${kmh}`, 6);
        else { car.start = 'on(-35, 0)'; car.came = true; carBefore = true; does(car, `drive: on(0, 0), speedKmh: ${kmh}${more ? '' : `, by: ${Math.round((now + by) * 10) / 10}`}`, by + 0.5); }
        continue;
      }
      if (verb(/\blights?\b/)) { look(car, true); does(car, `lights: "${verb(/\boff\b/) ? 'off' : 'on'}"`, 1.5); continue; }
      return null;
    }
    // ---- somebody ----
    let done = false;
    if (things.some(n => n.prep && n.type === 'place' && !cast.where(n) && !VENUE.test(n.word))) return null;  // a scene that cannot be put where it is said to be
    const inCar = actors.findLast(x => x.car);
    if (out.test(rest) && verb(/\b(?:get|step|climb|jump|hop|exit)\w*\b/)) { if (!inCar) return null; if (!inCar.driver || inCar.driver === 'later') inCar.driver = a; look(a, false); does(a, 'getOut: true', 3.5); a.placed = true; done = true; }
    else if (verb(/\b(?:get|climb|hop|jump)s?(?:ting|ing)? (?:back )?(?:in|into|on)\b|\benters? (?:a|the|his|her) (?:car|van|truck|taxi)\b/)) { const v = things.find(n => n.type === 'vehicle') ? actor(things.find(n => n.type === 'vehicle')) : inCar; if (!v) return null; look(a, true); does(a, `getIn: ${v.name}`, 5); v.driver = a; done = true; }
    else if (verb(/\b(?:walk|run|jog|stroll|head|go|goes|step|sprint|come|comes|coming|approach)\w*\b/)) {
      const pace = verb(/\b(?:run|sprint)/) ? 'run' : verb(/\bjog/) ? 'jog' : 'walk', p = target?.type === 'place' ? place(target) : null, lost = target?.type === 'place' && !p, toMe = target?.type === 'me' || verb(/\bover\b|\bup to me\b/) && !p;
      const other = target && !p && !toMe && target.type !== 'thing' ? actor(target) : null, m = metresIn(rest) ?? 8, speed = pace === 'walk' ? '' : `, pace: "${pace}"`;
      if (lost) return null;
      look(a, !!p || !toMe);
      if (p && !/^(?:along|across|through|on|around|at|in)$/.test(target.prep)) { does(a, `walk: ${p.name}.pos${speed}`, 0); const s = cast.name(`to${p.word[0].toUpperCase()}${p.word.slice(1)}S`); p.seconds = { name: s, speed: M_S[pace] }; more += ` + ${s}`; now += 1; }
      else does(a, toMe ? `walk: me${speed}` : other ? `walk: ${other.name}${speed}` : `walk: on(${m}, ${a.me ? 0 : -3})${speed}`, Math.round((toMe || other ? 7 : m + 2) / M_S[pace] * 10) / 10 + 0.5);
      if (toMe || other?.me) actors.find(x => x.me) ?? add({ name: 'me', me: true, body: true, still: true });
      done = true;
    } else if (verb(/\b(?:turn|look)s?(?:ing)? (?:around|to|at|back|toward)/)) { look(a, false); const o = target && target.type !== 'place' ? target.type === 'me' ? 'me' : actor(target)?.name : null; does(a, `turn: ${o ?? 'on(-20, -3)'}`, 1.5); done = true; }
    const text = (/["“”]/.test(raw) || verb(/\b(?:say|says|shout|yell|tell)/)) && (texts.shift() ?? spokenIn(rest));
    if (text) { look(a, false); does(a, `say: ${q(text[0].toUpperCase() + text.slice(1))}`, 1.5 + Math.round(text.length / 14)); done = true; }
    const hand = HAND.find(([re]) => re.test(rest));
    if (hand) { look(a, false); if (/\b(?:at|to) me\b/.test(rest)) { actors.find(x => x.me) ?? add({ name: 'me', me: true, body: true, still: true }); if (!a.me) does(a, 'turn: me', 1); } does(a, `gesture: ${q(hand[1])}, seconds: ${secs ?? hand[2]}${hand[1] === 'dance' ? '' : ', part: "upper"'}`, (secs ?? hand[2]) + 0.3); done = true; }
    if (!done && verb(/\b(?:stop|stops|stand|stands|wait|waits)\b/)) { does(a, 'stop: true', secs ?? 1.5); done = true; }
    if (!done) return null;
  }
  const playing = actors.filter(a => a.do.length); if (!playing.length) return null;

  // ---- the script ----
  const out = [], road = actors.some(a => a.car), me = actors.find(a => a.me);
  for (const p of places) out.push(p.venue ? `const [${p.name}] = await world.venues({ kind: ${q(KIND[p.word] ?? p.word)}, limit: 1 }); if (!${p.name}) return "There is no ${p.word} near.";` : `const ${p.name} = { pos: (await me.goto(${cast.where(p)})).pos };`, ...(p.venue ? [`await me.goto(${p.name}.pos);  // the film is made in front of it`] : []));
  out.push(road ? `const stage = await world.roadSpot({ minM: 5, maxM: 60 }) ?? { pos: await me.pos(), headingDeg: await me.heading() };` : 'const stage = { pos: await me.pos(), headingDeg: await me.heading() };');
  out.push('const turned = stage.headingDeg * Math.PI / 180, on = (ahead, right, up = 0) => [stage.pos[0] - Math.sin(turned) * ahead + Math.cos(turned) * right, stage.pos[1] + Math.cos(turned) * ahead + Math.sin(turned) * right, stage.pos[2] + up];  // metres from the middle of the scene');
  let beside = 0;
  for (const a of actors) {
    if (a.me) { a.start ??= a.still ? 'on(7, -4)' : 'on(0, 0)'; a.heading = a.still ? 'stage.headingDeg + 150' : 'stage.headingDeg'; out.push(`await me.goto(${a.start});`); continue; }
    if (a.car) { a.start ??= 'on(0, 0)'; a.heading = 'stage.headingDeg'; out.push(`const ${a.name} = await spawn.vehicle(${q(a.model)}, { at: ${a.start}, heading: ${a.heading}, inside: false });`); if (a.colour) out.push(`await ${a.name}.paint(${q(a.colour)});`); continue; }
    const drives = actors.some(c => c.car && c.driver === a && c.came);
    if (!drives) { a.start = `on(${-3 + 1.5 * beside++}, -3)`; a.heading = 'stage.headingDeg'; }
    out.push(`const ${a.name} = await spawn.ped(${q(a.model)}, { at: ${drives ? 'on(-35, -3)' : a.start}, hold: true });`);
  }
  for (const c of actors.filter(x => x.car && x.driver)) {
    if (c.driver === 'later') { const d = cast.name('driver'); out.push(`const ${d} = await spawn.ped("man", { at: on(-35, -3), hold: true });`); c.driver = { name: d }; }
    if (c.came || !c.driver.do?.some(x => x.includes('getIn'))) out.push(`await ${c.name}.put(${c.driver.name}, "driver");`);
  }
  for (const p of places) if (p.seconds) out.push(`const ${p.seconds.name} = Math.ceil(Math.hypot(${p.name}.pos[0] - stage.pos[0], ${p.name}.pos[1] - stage.pos[1]) / ${p.seconds.speed});  // how long that walk takes`);
  const seconds = more || !(asked > now) ? `${Math.ceil(now + 1)}${more}` : asked;
  const cams = keys.map((k, i) => `{ at: ${k.at}, pos: ${k.a.car ? 'on(7, -7, 1.6)' : k.wide ? 'on(-7, -8, 1.7)' : k.a.me ? 'on(5, -2, 1.6)' : 'on(4.5, -5.5, 1.6)'}, target: ${k.a.car ? k.a.name : `{ entity: ${k.a.name}, bone: "head" }`}, fov: ${k.a.car || k.wide ? 50 : 38}${i ? ', cut: true' : ''} }`);
  out.push('const shot = {', `  seconds: ${seconds},`, `  camera: [${cams.join(',\n    ')}],`, '  actors: [');
  for (const a of actors.filter(x => x.do.length || x.still)) out.push(`    { who: ${a.name}, name: ${q(a.name)}${a.do.length ? '' : ', see: false'}${a.start ? `, start: { pos: ${a.start}, heading: ${a.heading} }` : ''}${a.do.length ? `, do: [${a.do.join(', ')}]` : ''} },`);
  out.push('  ],', ...(shot.time !== null ? [`  time: ${shot.time},`] : []), ...(shot.weather ? [`  weather: ${q(shot.weather)},`] : []), '};');
  out.push('const film1 = await film.take(shot);', `await check("the film shows every step", (film1.problems ?? []).length === 0);  // problems names who is late or out of the picture, and when`, 'return { video: film1.video, sheet: film1.sheet, problems: film1.problems };');
  return { lines: out, calls: ['spawn.ped', 'spawn.vehicle', 'film.take'].filter(n => out.some(l => l.includes(n + '('))), whole: 'film.take' };
}
