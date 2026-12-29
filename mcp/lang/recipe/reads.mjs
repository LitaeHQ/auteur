// Questions: what is asked of the game as it is now has a call that reads it. For each the expression that answers, from the words
// of the question, or null when they ask for something else than the call reads.
import { placeKind } from '../../knowledge/place_words.mjs';

const q = JSON.stringify, has = (s, re) => re.test(s.step);
const them = s => { const m = s.object() ?? s.who(); return m ? (m.list ? `${m.list}[0]` : m.name) : 'me'; };
const door = 'const door = await world.door(me, { radius: 25 });';

export const READS = {
  'me.where': () => 'await me.where()',
  'me': s => (has(s, /\bhealth|\bhp\b/) ? 'await me.health()' : null),
  'me.ammo': () => 'await me.ammo()', 'Ped.ammo': () => 'await me.ammo()',
  'Ped.magazine': s => (has(s, /\bam i\b|\bdo i\b|\bhave i\b/) ? 'await me.ammo()' : null),
  'law.status': () => 'await law.status()',
  'story.status': s => (has(s, /\b(?:spen[dt]|today|earned|hours|percent)\b/) ? null : has(s, /\b(?:money|cash|balance|bank|rich|broke)\b/) ? '(await story.status()).money' : 'await story.status()'),
  'story.missions': () => 'await story.missions({ near: me })',
  'story.phone': () => 'await story.phone()',
  'game.clock': () => 'await game.clock()', 'game.forecast': () => 'await game.forecast()',
  'game.weather': s => (has(s, /\b(?:weather|rain|raining|sunny|storm)\b/) ? 'await game.weather()' : null),
  'radio.song': s => { const car = s.car?.(); return `await radio.song(${car ? car.name : ''})`; }, 'radio.now': () => 'await radio.now()',
  'world.ground': s => (has(s, /\bhigh\b/) ? { pre: ['const under = await world.ground(me), here = await me.pos();'], expr: '({ aboveGroundM: here[2] - under.z, ground: under })' } : 'await world.ground(me)'),
  'world.venues': s => { const n = s.things.find(x => x.type === 'place'), kind = n && [n.text.replace(/^(?:nearest|closest|next) /, ''), n.word].map(w => placeKind(w)?.venue).find(Boolean); return kind ? `await world.venues({ kind: ${q(kind)}, limit: 5 })` : null; },
  'world.vehicles': () => 'await world.vehicles(60)', 'world.scan': () => 'await world.scan({ radius: 60 })',
  'wardrobe.wearing': s => `await wardrobe.wearing(${them(s)})`,
  'spatial.box': s => { const m = s.object(); return m && !m.me && !m.many ? `await spatial.box(${m.name})` : null; },
  'Door.state': () => ({ pre: [door], expr: 'await door.state()' }),
  'events.recent': () => 'await events.recent()', 'spawn.recent': () => 'await spawn.recent()',
  'game.build': () => 'await game.build()', 'game.status': () => 'await game.status()',
  'Vehicle.customs': s => `await ${s.car().name}.customs()`,
  'Vehicle': s => (has(s, /\b(?:sits?|sitting|inside|driv)/) ? `await ${s.car().name}.occupants()` : null),
  'Vehicle.fuel': s => `await ${s.car().name}.fuel()`,
  'Entity': s => { const m = s.object(); return m && !m.me && !m.many && has(s, /\bhow far\b/) ? `await ${m.name}.distance(me)` : null; },
  'Entity.materials': s => { const m = s.object(); return m && !m.me && !m.many ? `await ${m.name}.materials()` : null; },
  'world.surfaces': () => 'await world.surfaces(await me.pos())',
};
