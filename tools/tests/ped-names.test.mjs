import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { joaat, modelKey } from '../../mcp/natives.mjs';
import { RECOVERED } from '../../mcp/knowledge/ped_recovered.mjs';
import { applyPedTraits, garmentName, recoveredNames, traitsOf } from '../../mcp/knowledge/ped_traits.mjs';

const key64 = n => modelKey(n).toString(16).padStart(16, '0'), hash32 = n => joaat(n) >>> 0;
const hex32 = v => '0x' + (v >>> 0).toString(16).toUpperCase().padStart(8, '0');
const dumpOf = (name, more = {}) => ({ Hash: hash32(name), HexHash: hex32(hash32(name)), FragName: 'ambient_malebody', AgeGroup: 'AGE_ADULT', PedSize: 'PS_MEDIUM', Scale: 1, ...more });

// ---- the names, without any game data ----------------------------------------------------------------------------------
test('the two hashes are the ones the game gives', () => {
  // Read back in the running game (GET_ENTITY_MODEL) and from the ped dump.
  assert.equal(key64('s_m_x_aa_coastguard_00'), '7c1609848ca49d85');
  assert.equal(hex32(hash32('s_m_x_aa_coastguard_00')), '0x1DD9DA30');
});

test('65 recovered names, each once, and known ones still have the key they were found by', () => {
  assert.equal(RECOVERED.length, 65);
  assert.equal(new Set(RECOVERED).size, 65);
  for (const n of RECOVERED) assert.match(n, /^[a-z0-9]+(_[a-z0-9]+)+$/);
  for (const [name, key] of [['s_f_x_ap_airportstafftsaofficer_00', '75ef9a814c79d11e'], ['s_f_x_nm_dancerjackofhearts_00', '4280daafaee27bd2'], ['cs_luis_monterossa', '5cbcbe1a1c369f0a'], ['s_f_x_pg_dancerstripclubmature_00', '0d709010c326ec67']]) {
    assert.ok(RECOVERED.includes(name), name);
    assert.equal(key64(name), key);
  }
});

test('a name counts only when both hashes fit, and one that does not is named', () => {
  const [a, b, c] = RECOVERED, problems = [];
  // a: both fit. b: only the 64-bit key. c: only the 32-bit hash. The rest: neither.
  const good = recoveredNames({ unnamed: [key64(a), key64(b)] }, [dumpOf(a), dumpOf(c)], problems);
  assert.deepEqual(good, [a]);
  assert.equal(problems.length, 64);
  assert.ok(problems.some(p => p.includes(`"${b}"`)) && problems.some(p => p.includes(`"${c}"`)));
});

test('garments are read from the names of the pieces, parts of the body are not garments', () => {
  assert.equal(garmentName('pantscargo_mr1_004').word, 'cargo pants');
  assert.equal(garmentName('shoessneakers_fr1_001').word, 'sneakers');
  assert.equal(garmentName('head_mr1_000'), null);
});

// ---- the records of people without a name, from a small made-up catalogue ----------------------------------------------
test('a model without a name gets a record under its key; an unknown key gets nothing', () => {
  const kept = traitsOf.data;
  try {
    const key = 'f6103d0d53ea7229', hash = '0x1D0636F8';
    traitsOf.data = { [key]: { hash, outfits: 3, wears: [['life vest', 100]], missions: ['coastguardraid'], like: [['s_m_x_aa_coastguard_00', 0.141]] } };
    const records = [], problems = [], record = (kind, id, name, _, source) => { const r = { kind, id, name, tags: [], aliases: [], sources: [source] }; records.push(r); return r; };
    const counts = applyPedTraits(records, { unnamed: [key, '00000000deadbeef'] }, [{ Hash: 0x1D0636F8, HexHash: hash, FragName: 'ambient_malebody', AgeGroup: 'AGE_ADULT', Personality: 'coastguard' }], record, problems);
    assert.equal(counts.nameless, 2);
    const [r, other] = records;
    assert.equal(r.unnamed, true);
    assert.equal(BigInt(r.key), BigInt('0x' + key));
    assert.equal(r.gender, 'male');
    assert.match(r.name, /^unnamed man, coast guard 0x/i);
    assert.match(r.description, /life vest/);
    assert.deepEqual(r.dressesLike, ['s_m_x_aa_coastguard_00 (0.141)']);  // how alike is said with it
    assert.equal(other.gender, undefined);  // nothing known: nothing claimed, and reported
    assert.equal(problems.length, 1);
    assert.equal(traitsOf('0x1234'), null);
  } finally { traitsOf.data = kept; }
});

// ---- the built data of this computer (not in git: made by the steps in docs/knowledge.md) -------------------------------
const K = path.join(import.meta.dirname, '..', '..', 'mcp', 'knowledge'), file = f => path.join(K, f);
const missing = ['raw/game/catalogue.json', 'raw/game/ped-traits.json', 'raw/peds.json', 'data/facts.json'].filter(f => !fs.existsSync(file(f)));
const read = f => JSON.parse(fs.readFileSync(file(f), 'utf8'));
const skip = missing.length ? `not built here: ${missing.join(', ')}` : false;

test('the built data: 2,715 models, 218 without a name in the kit list, 65 recovered, 153 left', { skip }, () => {
  const cat = read('raw/game/catalogue.json'), dump = read('raw/peds.json'), traits = read('raw/game/ped-traits.json').peds, problems = [];
  assert.equal(cat.peds.length + cat.unnamed.length, 2715);
  assert.equal(cat.unnamed.length, 218);
  assert.equal(recoveredNames(cat, Array.isArray(dump) ? dump : dump.peds, problems).length, 65);
  assert.deepEqual(problems, []);
  assert.equal(Object.keys(traits).length, 2715);
  assert.equal(Object.values(traits).filter(t => !t.name).length, 153);
  assert.ok(Object.values(traits).filter(t => t.wears.length).length > 2300);
});

test('the built facts: every ped is there, the nameless ones say what they are and how alike', { skip }, () => {
  const all = read('data/facts.json'), peds = (all.records || Object.values(all).flat()).filter(r => r.kind === 'ped'), byId = new Map(peds.map(r => [r.id, r]));
  assert.equal(byId.size, 2715);
  const un = peds.filter(r => r.unnamed);
  assert.equal(un.length, 153);
  for (const r of un) {
    assert.match(r.key, /^0x[0-9A-F]{13,16}$/, r.id);
    assert.ok(r.gender === 'male' || r.gender === 'female', r.id);
    for (const l of r.dressesLike || []) { const share = Number(/ \((\d(?:\.\d+)?)\)$/.exec(l)?.[1]); assert.ok(share >= 0.05 && share <= 1, `${r.id}: ${l}`); }
  }
  for (const [id, sex] of [['s_f_x_ap_airportstafftsaofficer_00', 'female'], ['s_m_x_aa_coastguard_00', 'male'], ['cs_abel', 'male'], ['0xF6103D0D53EA7229', 'male']]) assert.equal(byId.get(id)?.gender, sex, id);
  assert.equal(byId.get('0x1234567812345678'), undefined);
});
