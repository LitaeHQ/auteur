// Everybody and everything a script speaks of: each is named once, where it is first needed, and used by that name from then on.
// "The man", "he" and "him" in a later step are the one that was made in an earlier step; "my car" and "that guy" are looked up
// in the game, not made anew.
import { colourIn, isNew, thingsIn } from './read.mjs';
import { placeKind } from '../../knowledge/place_words.mjs';
import { everyday } from '../plain_models.mjs';

// Places people call by another word than the game's lists do, and the one they mean first of a sort.
const SAME = { docks: 'marina', dock: 'marina', harbor: 'marina', harbour: 'marina', store: 'convenience store', shop: 'convenience store', seaside: 'beach', jetty: 'pier' }, SORT = { beach: 'Ocean Beach', airport: 'VCIA Central Terminal' };

const TAKEN = new Set('me my cam world game spawn shot film anim law hud radio sound state story place prefab mesh native facts wiki events weapons scripts hooks mem trace check expect until cond sleep log find help entity group scene looks wardrobe picture fx cue vision spatial timeline controller capture mission journey materials garage setup ext intent did new in is do if for let var try class this case with from of delete return default switch while function await async'.split(' '));
const LOOK = { vehicle: 'vehicle', person: 'ped', animal: 'ped', thing: 'object' };
const q = JSON.stringify;

export class Cast {
  // search: (words, kind) -> the best record with a score, to tell which words the game has a name for.
  constructor(search) { this.search = search; this.all = []; this.lines = []; this.names = new Set(); this.unsure = []; this.beside = 0; this.last = {}; }
  name(word) {
    let n = String(word).replace(/[^a-zA-Z0-9 ]/g, '').trim().replace(/ (\w)/g, (_, c) => c.toUpperCase()) || 'it';
    if (/^\d/.test(n) || TAKEN.has(n)) n = 'the' + n[0].toUpperCase() + n.slice(1);
    const base = n; for (let i = 2; this.names.has(n); i++) n = base + i;
    this.names.add(n); return n;
  }
  say(line) { this.lines.push(line); }
  // The words of a phrase that the call that makes it understands: "tall angry clown" is asked for as whatever of it has a name.
  word(kind, text) {
    const w = text.split(' ').filter(x => !/^(?:red|blue|green|yellow|orange|purple|pink|black|white|gold|silver|grey|gray|brown|hot|matte|dark|light|bright|new|nice|cool|big|small|little|angry|happy|drunk|random|real)$/.test(x));
    for (let i = 0; i < w.length; i++) for (const t of [w.slice(i).join(' ').replace(/([^su])s$/, '$1').replace(/men$/, 'man'), w.slice(i).join(' ')].sort((a, b) => (kind === 'object' ? b.length - a.length : 0))) {
      if (everyday(kind, t)) return t;
      const hit = this.search(t, kind);
      // "cow" is not the man in the cowboy hat, whose name has the word only as the beginning of another.
      if (kind === 'ped' && hit && new RegExp(`\\b${t}\\w`, 'i').test(hit.name) && !new RegExp(`\\b${t}s?\\b`, 'i').test(hit.name)) continue;
      if (hit && (hit.score >= 115 || kind !== 'ped' && hit.score >= 80)) return t;
    }
    return null;
  }
  add(member) { this.all.push(member); this.point(member); return member; }
  // The place a word means, as an expression every call that takes a place understands; null when the game knows none of that name.
  where(n) {
    if (/^(?:runway|airstrip|landing strip)$/.test(n.word)) return '"VCIA north runway"';
    // "A gun shop" is no shop of any kind: the whole phrase is asked first.
    if (n.text !== n.word && placeKind(n.text)) return q('the nearest ' + n.text.replace(/^(?:nearest|closest|next) /, ''));
    const w = SAME[n.word] ?? n.word, hit = /^(?:street|road)$/.test(w) ? null : this.search(n.text, 'place');
    return /^(?:street|road)$/.test(w) ? '(await world.roadSpot({ minM: 5, maxM: 80 })).pos' : placeKind(w) ? q('the nearest ' + w) : SORT[w] ? q(SORT[w]) : /^(?:pier|bridge|lighthouse|helipad)$/.test(w) ? `(await facts.query("feature", { where: { featureType: ${q(w)} }, near: me, limit: 1 }))[0].pos` : hit?.score >= 135 ? q(hit.name) : null;
  }
  point(m) { const k = m.type === 'animal' ? 'person' : m.type; this.last[k] = m; if (k !== 'person') this.last.it = m; else if (m.type === 'animal' || !this.last.it) this.last.it = m; return m; }

  // Somebody or something new. at: an expression for where; bare: only declared, for a call that makes it itself.
  make(n, { at, opts = [], inside = false } = {}) {
    const kind = n.type === 'vehicle' ? 'vehicle' : n.type === 'thing' ? 'object' : 'ped', many = n.count > 1;
    const known = this.word(kind, n.text), fallback = kind === 'vehicle' ? 'car' : kind === 'ped' ? (/wom[ae]n|girl|lady|waitress|nurse/.test(n.text) ? 'woman' : 'man') : null;
    if (!known && (!fallback || n.type === 'animal')) return null;
    if (!known) this.unsure.push(`the game has no ${kind === 'ped' ? 'person' : kind} under "${n.text}": the script takes an ordinary ${fallback}. find(${q(n.text)}) shows what comes near`);
    // "A wooden chair", "a big table": the game was asked for a chair and a table, and the rest is said, so that nobody takes it for done.
    const left = kind === 'ped' || !known ? [] : n.text.replace(colourIn(n.text) ?? '', '').split(' ').filter(x => x && !known.split(' ').includes(x) && x !== n.word && !/^(?:new|nice|cool|random|real|good|matte|other|normal|regular|ordinary)$/.test(x));
    if (left.length) this.unsure.push(`"${n.text}": the script makes a ${known}, and nothing in it sees to "${left.join(' ')}"`);
    const word = known ?? fallback, m = { name: this.name(n.word + (many && !/s$|men$|people$/.test(n.word) ? 's' : '')), type: n.type, word: n.word, text: n.text, many, made: true };
    const side = this.beside++, spot = at ?? `await me.spot({ ahead: ${kind === 'vehicle' ? 9 : 5}, right: ${kind === 'vehicle' ? 4 * (side % 3) - 2 : 1.5 * (side % 4) - 1.5} })`;
    if (kind === 'vehicle' && many) this.say(`const ${m.name} = []; for (let i = 0; i < ${n.count}; i++) ${m.name}.push(await spawn.vehicle(${q(word)}, { at: await me.spot({ ahead: 10, right: 4 * i - ${2 * (n.count - 1)} }), inside: false, keepPrevious: true }));`);
    else if (kind === 'vehicle') this.say(`const ${m.name} = await spawn.vehicle(${q(word)}, ${inside ? '{ inside: true }' : `{ at: ${spot}, inside: false }`});`);
    else if (kind === 'object') { if (many) this.say(`const ${m.name} = (await spawn.models(${q(word)}, { count: ${n.count}, shape: "line" })).things;`); else this.say(`const ${m.name} = await spawn.model(${q(word)}, { at: ${spot} });`); }
    else if (many) this.say(`const ${m.name} = await spawn.peds(${q(word)}, ${n.count}, { ${['facing: me', ...opts].join(', ')} });`);
    else this.say(`const ${m.name} = await spawn.ped(${q(word)}, { ${[`at: ${spot}`, 'facing: me', ...opts].join(', ')} });`);
    if (/^(?:campfire|bonfire)$/.test(n.word) && !many) this.say(`await fx.play("campfire", { at: ${m.name}, seconds: 600 });  // it burns`);
    const colour = kind === 'ped' ? null : colourIn(n.text), how = kind === 'vehicle' ? 'paint' : 'color';
    if (colour) this.say(many ? `for (const c of ${m.name}) await c.${how}(${q(colour)});` : `await ${m.name}.${how}(${q(colour)});`);
    if (many) m.list = kind === 'ped' ? `${m.name}.members` : m.name;
    return this.add(m);
  }
  // Who is there already, looked up in the game.
  lookup(n) {
    const type = n.type === 'animal' ? 'person' : n.type;
    if (type === 'jason' || type === 'lucia') return { name: 'me', type: 'person', me: true, who: type };
    if (type === 'all' || type === 'people') {
      const had = this.all.find(m => m.everybody); if (had) return this.point(had);
      const m = { name: this.name('people'), type: 'person', word: 'people', many: true, everybody: true }; m.list = m.name;
      this.say(`const ${m.name} = await world.peds(40, { human: true });`); return this.add(m);
    }
    const mine = /^(?:my|our)$/.test(n.det), m = { name: this.name(n.word), type: n.type, word: n.word, text: n.text, many: false };
    if (/^(?:cops|police|officers)$/.test(n.word)) { m.many = true; m.list = m.name; this.say(`const ${m.name} = await law.officers(150);`); return this.add(m); }
    if (n.many && type === 'person') { m.many = true; m.list = m.name; this.say(`const ${m.name} = (await world.peds(40)).slice(0, ${n.count > 1 ? n.count : 8});`); return this.add(m); }
    if (type === 'vehicle' && mine) this.say(`const ${m.name} = (await me.lastVehicle()) ?? await spawn.vehicle("car", { inside: false });  // the player's own; one is made when there is none`);
    else if (type === 'vehicle') this.say(`const ${m.name} = (await me.lookingAt({ kind: "vehicle" })) ?? (await world.vehicles(60))[0]; if (!${m.name}) return "No vehicle is near.";`);
    else if (type === 'person') this.say(`const ${m.name} = (await me.lookingAt({ kind: "ped" })) ?? (await world.peds(40))[0]; if (!${m.name}) return "Nobody is near.";`);
    else if (type === 'thing') this.say(`const ${m.name} = await me.lookingAt({ kind: ${q(LOOK.thing)} }); if (!${m.name}) return "Look at the ${n.word} first.";`);
    else { this.names.delete(m.name); return null; }
    return this.add(m);
  }
  // Somebody who was to be looked up is made after all.
  instead(m, who) {
    const i = this.lines.findIndex(l => l.startsWith(`const ${m.name} = `)); if (i < 0) return;
    this.lines[i] = `const ${m.name} = await spawn.ped(${q(who)}, { at: await me.spot({ ahead: 5 }), hold: true });`; m.made = true;
    this.unsure.push(`nobody is named: the script makes a ${who}. For somebody who is there: (await me.lookingAt({ kind: "ped" })), or entity("name")`);
  }
  // The one a phrase of the request means. make: options for one that is new.
  get(n, make = {}) {
    if (!n) return null;
    if (n.type === 'me') return { name: 'me', type: 'person', me: true };
    if (n.pronoun) {
      if (n.type === 'person') return this.last.person ?? this.lookup({ ...n, det: 'that', word: 'person', text: 'person' });
      // "Three hay bales ... set them on fire": them is what was made last, people or not.
      if (n.type === 'people' && this.last.it?.many && this.last.it.made) return this.last.it;
      if (n.type === 'people') return this.all.findLast(m => m.many && m.type !== 'thing') ?? this.last.person ?? this.lookup({ ...n, type: 'all' });
      if (n.type === 'thing') return this.last.it ?? this.last.person ?? null;
      return this.lookup(n);
    }
    if (!['vehicle', 'person', 'animal', 'thing'].includes(n.type)) return null;
    if (isNew(n) && this.waiting?.word === n.word) { const m = this.waiting; this.waiting = null; return this.point(m); }  // made before, to drive the car he now gets out of
    const plain = !isNew(n) && (n.type === 'vehicle' ? /^(?:car|vehicle|ride)$/ : /^(?:man|guy|person|woman|lady|girl|dude)$/).test(n.word);
    const same = this.all.findLast(m => m.word === n.word) ?? (plain ? this.all.findLast(m => m.type === n.type) : null) ?? (isNew(n) ? null : this.all.findLast(m => m.type === n.type && m.made && (n.type === 'vehicle' || m.text?.includes(n.word))));
    if (same && !isNew(n)) return this.point(same);
    return isNew(n) && !(n.det === '' && /^(?:cops|police)$/.test(n.word)) ? this.make(n, make) : this.lookup(n);
  }
  person(step) { return thingsIn(step).find(n => ['person', 'animal', 'people', 'all', 'jason', 'lucia'].includes(n.type) && !n.prep); }
}
