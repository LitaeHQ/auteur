// The script help writes for a whole request: who is in it is made once and used on, the steps stand in order, what is unsure is said.
// Nothing is run here: tools/check/check-recipes.mjs plays the scripts in the simulator.
import test, { before } from 'node:test';
import assert from 'node:assert/strict';
import * as K from '../../mcp/knowledge/index.mjs';
import { conditionFor } from '../../mcp/knowledge/triggers.mjs';
import { waysFor } from '../../mcp/knowledge/ways.mjs';
import { help, orient } from '../../mcp/lang/assist.mjs';
import { closed } from '../check/check-plain-goals.mjs';
import { ROUNDS } from '../check/lookup-requests.mjs';
import { everyday } from '../../mcp/lang/plain_models.mjs';
import { statements } from '../../mcp/lang/recipe/adapt.mjs';
import { hourIn, isNew, secondsIn, spokenIn, thingsIn } from '../../mcp/lang/recipe/read.mjs';

process.env.AUTEUR_SETUP = import.meta.dirname;  // the user's own notes would answer too
before(() => K.ready());
const inOrder = (text, ...parts) => { let at = -1; for (const p of parts) { const i = text.indexOf(p, at + 1); assert.ok(i > at, `"${p}" does not come next in:\n${text}`); at = i; } };
// Every third request of the lists: a few seconds.
let all = null;
const written = () => all ??= Object.values(ROUNDS).flat().filter((_, i) => i % 3 === 0).map(([ask]) => [ask, K.recipeOf(ask)]).filter(x => x[1]);
const write = goal => { const w = K.recipeOf(goal); assert.ok(w, 'no script for: ' + goal); return w; };

test('who is made in one step is the one the next steps speak of', () => {
  const w = write('spawn a woman in a red dress who walks up to me and waves');
  assert.equal(w.script.match(/spawn\.ped\(/g).length, 1);
  inOrder(w.script, 'const woman = await spawn.ped("woman"', 'wardrobe.wear("red dress", { ped: woman })', 'woman.goTo(me', 'woman.act("wave"', 'await check(', 'return {');
});
test('a car with a driver takes the player along beside him, not in his seat', () => {
  const w = write('a taxi pulls up, i get in and it takes me to the airport');
  inOrder(w.script, 'spawn.vehicle("taxi"', 'taxi.put(driver, "driver")', 'journey.drive(driver, taxi, [await me.pos()]', 'me.enter(taxi, "passenger")', 'journey.drive(driver, taxi, ["', 'passenger: me');
  assert.equal(w.script.match(/put\(driver/g).length, 1);
  assert.ok(w.background, 'a drive across the map takes minutes');
});
test('"put him in" is about him, and whoever steps out of a helicopter that lands has flown it', () => {
  assert.match(write('put him in the passenger seat').script, /await person\.getIn\(car, \{ seat: "passenger" \}\)/);
  inOrder(write('helicopter lands and a cop steps out').script, 'const cop = ', 'cop.fly(helicopter', 'cop.getOut()');
});
test('a scene to film, a mission and a performance lead to the one call that takes them whole', () => {
  assert.equal(write('a red car drives up, a man gets out, waves at me and walks away; film it').whole, 'film.take');
  assert.equal(write('make a mission where i steal a car and bring it to the docks').whole, 'mission.play');
});
test('"every time X, do Y" waits for X, and goes on', () => {
  const w = write('every time i honk, make it rain');
  assert.ok(w.background); inOrder(w.script, 'for (;;)', 'await until(', 'game.weather("RAIN"');
});
test('a question is answered by the call that reads it', () => {
  assert.match(write('am i wanted').script, /await law\.status\(\)/);
  assert.match(write('where is the closest strip club').script, /world\.venues\(\{ kind: "strip club"/);
  assert.equal(K.recipeOf('who is lucia'), null);
});
test('a step nobody is sure of stands in its place in the script, with the calls it could be', () => {
  const open = written().map(x => x[1]).filter(w => w.open.length);
  assert.ok(open.length > 3);
  for (const w of open.filter(w => !w.background)) assert.equal(w.script.split('// HERE: ').length - 1, w.open.length, w.script);
});
test('every script for the lists parses, and names only calls it holds', () => {
  const AsyncFunction = (async () => {}).constructor;
  for (const [ask, w] of written()) assert.doesNotThrow(() => new AsyncFunction(w.script), ask);
});
test('names and words to search for are answered in one lookup', async () => {
  const text = await orient(closed, 'Ped.follow, sound.play; delivery van');
  inOrder(text, 'ped.follow(', 'sound.play(', '"delivery van":', 'match(es)');
});
test('"she slows down" is about her, and one body that never rests is one animation', () => {
  const w = write('she walks up to me, slows down, stops and waves');
  assert.equal(w.whole, 'anim.compose'); assert.doesNotMatch(w.script, /slowMotion/);
  const steps = /steps: \[(.*)\],/.exec(w.script)[1].match(/\{/g).length, over = +/over: \[\{ step: (\d+)/.exec(w.script)[1];
  assert.equal(over, steps - 1, 'steps count from 0: the wave lies on the last');
  assert.match(write('slow down time').script, /slowMotion\(0\.3\)/);
  assert.doesNotMatch(write('slow down time').script, /slowMotion\(1\)/, 'what was asked is not taken back at once');
});
test('a thing on somebody\'s head hangs there, and the rest of the step is still done', () => {
  inOrder(write('a guy with a traffic cone on his head follows me').script, 'const guy = await spawn.ped(', 'cone.attachTo(guy, { bone: "skel_head"', 'guy.follow(me)');
  const hat = write('spawn a man with a cowboy hat on his head').script;
  assert.match(hat, /wardrobe\.wear\("cowboy hat", \{ ped: man \}\)/); assert.doesNotMatch(hat, /attachTo|"cowboy"/);
  assert.equal(write('make a man dance').script.match(/spawn\.ped/g).length, 1, 'one man, not two');
});
test('a condition can be a place or a crash', () => {
  assert.match(conditionFor('i walk into the gun shop').cond, /^cond\.near\(me, \(await world\.venues\(/);
  assert.match(conditionFor('i crash').cond, /HAS_ENTITY_COLLIDED_WITH_ANYTHING/);
});
test('a request before the names is answered as a request, and what the game lacks is said', async () => {
  const text = await help(closed, { goal: 'make a man dance next to me; Vehicle.paint' });
  assert.match(text, /Script for the whole request/); assert.match(text, /vehicle\.paint\(/);
  assert.match(await orient(closed, 'put a hammock between two trees'), /"hammock".*nothing in the game goes by that name/);
});
test('what agents asked again for is said: fading, bars, a mission that is over, being seen', () => {
  for (const [ask, says] of [['fade to black', /_INITIATE_SCREEN_FADE_OUT/], ['add black bars top and bottom', /no known native draws them/], ['replay the last mission', /only goes forward/], ['when a cop sees me honk', /HAS_ENTITY_CLEAR_LOS_TO_ENTITY/], ['what is my max stamina', /_GET_PED_MAX_STAMINA/]])
    assert.ok(waysFor(ask).some(w => says.test(w.say)), ask);
});
test('no script passes, leaves or saves over a story nobody asked to change', () => {
  const none = (ask, re) => assert.doesNotMatch(K.recipeOf(ask)?.script ?? '', re, ask);
  none('after i finish this mission remind me to buy body armour', /story\./);
  none('start the game up, load my save from before the big heist and leave me on pause', /game\.save|story\.|mission\.play/);
  none('make a cow appear behind me', /spawn\.ped/);
  none('dont save', /game\.save/); none('delete that fence', /world\.clear/); none('turn off the hud i want a clean screenshot', /world\.clear/); none('skip this cutscene', /story\./); none('go back to before the explosion', /explode|restore/);
  assert.match(write('delete that fence').script, /await fence\.delete\(\)/);
  assert.match(write('clear all cars from the street').script, /world\.clear\(/);
  assert.match(write('skip this mission').script, /story\.pass\(\{ confirm: true \}\)/);
  assert.match(write('save my game').script, /game\.save\(\)/);
});
test('what a step says is read from its words', () => {
  assert.deepEqual(thingsIn('a tall man gets into my car').map(n => [n.word, n.type, isNew(n)]), [['man', 'person', true], ['car', 'vehicle', false]]);
  assert.deepEqual(hourIn('make it 9 30 pm'), [21, 30]); assert.deepEqual(hourIn('at sunset'), [19, 30]);
  assert.equal(secondsIn('for half a minute'), 30); assert.equal(spokenIn('he says hello there'), 'hello there');
  assert.deepEqual(statements('const a = await f("x; y"); return a // done'), ['const a = await f("x; y")', 'return a']);
});
test('everyday words mean a model of the game', () => { assert.ok(everyday('vehicle', 'car')); assert.ok(everyday('ped', 'woman')); assert.equal(everyday('vehicle', 'nonsense'), null); });
test('no script help can write does harm the request does not ask for, over all lists, sentences that only speak of it, and all examples', async () => {
  const harm = await import('../check/check-script-harm.mjs'), r = await harm.check();
  assert.ok(r.scripts > 1000 && r.examples > 300, 'all are read'); assert.ok(r.asked.length > 50, 'what is asked for is still written');
  assert.deepEqual(r.bad.map(x => [x.ask, x.harms]), []);
  // The check itself sees each kind, and lets each through where it is asked for.
  for (const [script, kind, ask] of [['await story.pass({ confirm: true });', 'moves the story', 'skip this mission'], ['await game.save();', 'writes a save', 'save my game'], ['await game.restore(s);', 'puts an older state back', 'load what i had'], ['await world.clear({ radius: 9 });', 'clears what stands there', 'clear the street'],
    ['const car = await me.lastVehicle();\nawait car.delete();', 'deletes what it did not make', 'delete my car'], ['await law.setWanted(3);', 'gives stars', 'three stars please'], ['await world.explode(car);', 'kills or hurts', 'blow up that car'], ['await story.addMoney(-5);', 'takes money', 'take 5 dollars from me']]) {
    assert.deepEqual(harm.harmsOf(script, 'make it rain'), [kind]); assert.deepEqual(harm.harmsOf(script, ask), []); assert.deepEqual(harm.harmsOf(script, 'dont ' + ask), [kind], 'dont ' + ask);
  }
  assert.deepEqual(harm.harmsOf('const car = await spawn.vehicle("car");\nawait car.delete();', 'make it rain'), [], 'its own it may take away');
  assert.doesNotMatch(K.recipeOf('mute the radio, find me the weather report and read it to me')?.script ?? '', /dispatch/);
  assert.match(write('skip this mission').script, /story\.pass/); assert.match(write('less people please').script, /people: 0\.3/);
});
test('what an example leaves out is not used by the script written from it', async () => {
  const { fromExamples } = await import('../check/check-script-harm.mjs');
  for (const { name, script } of await fromExamples()) for (const m of script.matchAll(/\((take|clip|shot1)[,)]/g)) assert.match(script, new RegExp(`(?:const|let) (?:\\w+, )*[{[]?.*\\b${m[1]}\\b`), name);
});
test('a rule always has its script: what is not known stands open in its place', () => {
  const rule = ask => K.recipeOf(ask);
  inOrder(rule('count how many times ive fallen in water, keep it in the corner of the screen').script, 'game.hud([`', 'IS_ENTITY_IN_WATER', 'state.set("count", ++n)');
  inOrder(rule('put a countdown in the corner, 2 minutes, and when it hits zero blow up the boat').script, 'n <= 120', 'await clock()', 'world.explode(boat)');
  inOrder(rule('spawn a fisherman on the pier who complains whenever i walk past').script, 'const fisherman = await spawn.ped(', 'cond.near(me, fisherman, 5)', '// HERE: he complains');
  assert.match(rule('every time i whistle, bring my car round').script, /cond\.key\("K"\)/); assert.match(rule('every friday have a food truck show up').script, /GET_CLOCK_DAY_OF_WEEK"\], "==", 5/);
  const open = rule('play circus music whenever someone near me trips'); assert.match(open.script, /until\(async \(\) => false/); assert.ok(open.unsure.some(u => /someone near me trips/.test(u)));
  assert.doesNotMatch(rule('build a wooden ramp on the end of that dock and tell me if i can clear it').script, /until\(/);
  inOrder(rule('pause it, but first save').script, 'game.save()', 'game.pause(');
  inOrder(rule('delete the last three things i built but keep the fence').script, 'world.find(', '"fence"', 'world.find(', '.slice(0, 3)', 'e.delete()');
});
