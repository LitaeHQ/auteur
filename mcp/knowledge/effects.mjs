// The game's particle effects by name. The game's scripts start them by hash; the files that hold them (fxlists.rpf, one
// per asset) name them. tools/data/extract-assets.mjs effects reads those files into raw/game/effects.json.
import fs from 'node:fs';
import { joaat } from '../natives.mjs';

const at = f => new URL('./' + f, import.meta.url);

// The effects of one decoded .zpt file. It holds three tables of rules (effects, emitters, particles), each a list of
// name hashes in rising order, with the names in clear text elsewhere in the file. The effects' table comes last.
export function effectNames(buf) {
  const names = new Map();
  for (const [n] of buf.toString('latin1').matchAll(/[A-Za-z0-9_]{5,}/g)) names.set(joaat(n), n);
  let last = [];
  const n = buf.length >> 2;
  for (let i = 0; i < n; i++) {
    let h = buf.readUInt32LE(i * 4);
    if (!names.has(h)) continue;
    const run = [names.get(h)];
    for (; i + 1 < n; i++) {
      const next = buf.readUInt32LE((i + 1) * 4);
      if (next <= h || !names.has(next)) break;
      h = next;
      run.push(names.get(h));
    }
    if (run.length > 1 || last.length < 2) last = run;
  }
  return last.sort();
}

// What people call an effect, and the one that shows it best, chosen by looking at them in the game: [the effect, how high
// over the ground it starts (what falls has to start high), again every so many seconds when it is a burst].
export const EFFECT_WORDS = {
  smoke: ['exp_core/exp_grd_smoke_grenade'], 'white smoke': ['exp_core/exp_grd_smoke_grenade'], 'smoke grenade': ['exp_core/exp_grd_smoke_grenade'],
  'black smoke': ['anm_fire/anm_fire_smoke_plume'], 'dark smoke': ['anm_fire/anm_fire_smoke_plume'], 'grey smoke': ['ent_core_amb/ent_amb_fire_smoke_plume'], 'gray smoke': ['ent_core_amb/ent_amb_fire_smoke_plume'], 'smoke plume': ['ent_core_amb/ent_amb_fire_smoke_plume'],
  'big smoke': ['ent_core_amb/ent_amb_smoke_factory_stack_thick_sm'], 'thick smoke': ['ent_core_amb/ent_amb_smoke_factory_stack_thick_sm'], 'puff of smoke': ['scr_generic/scr_generic_lingering_smoke', 0, 2], 'smoke puff': ['scr_generic/scr_generic_lingering_smoke', 0, 2],
  fog: ['anm_fire/anm_fog_volume_area'], mist: ['anm_fire/anm_fog_volume_area'], haze: ['anm_fire/anm_fog_volume_area'], 'fog machine': ['anm_fog/anm_fog_machine_dir'], 'smoke jet': ['anm_fog/anm_fog_machine_dir'], 'co2 jet': ['anm_fog/anm_fog_machine_dir'],
  'poison gas': ['core/region_dis_td_poison_fog'], 'toxic gas': ['core/region_dis_td_poison_fog'], 'tear gas': ['core/region_dis_td_poison_fog'],
  steam: ['ent_core_amb/ent_amb_steam_jet'], 'steam jet': ['ent_core_amb/ent_amb_steam_jet'], 'steam vent': ['ent_core_amb/ent_amb_steam_vent_round_lrg'],
  sparks: ['ent_core_amb/ent_amb_electric_sparks', 0.6], 'electric sparks': ['ent_core_amb/ent_amb_electric_sparks', 0.6], 'short circuit': ['ent_core_amb/ent_amb_electric_sparks', 0.6], 'welding sparks': ['ent_core/ent_anm_tool_welding_sparks', 0.5], welding: ['ent_core/ent_anm_tool_welding_sparks', 0.5],
  electricity: ['anm_puzz_substn/anm_puzz_substn_lightning_single', 1], lightning: ['anm_puzz_substn/anm_puzz_substn_lightning_single', 1], 'electric arc': ['anm_puzz_substn/anm_puzz_substn_lightning_single', 1],
  firework: ['exp_core/exp_grd_firework', 6, 1.2], 'firework fountain': ['scr_csc_psp/scr_csc_psp_launch_firework'], 'sparks fountain': ['scr_csc_psp/scr_csc_psp_launch_firework'], sparkler: ['anm_fire/anm_fire_sparkler', 1],
  flames: ['ent_core_amb/ent_amb_fire_bonfire'], flame: ['ent_core_amb/ent_amb_fire_bonfire'], bonfire: ['ent_core_amb/ent_amb_fire_bonfire'], campfire: ['ent_core_amb/ent_amb_fire_campfire'], 'burning barrel': ['ent_core_amb/ent_amb_fire_barrel'], flare: ['ent_core_amb/ent_amb_fire_flare'],
  cash: ['anm_paper/anm_paper_cash_falling', 3], money: ['anm_paper/anm_paper_cash_falling', 3], banknotes: ['anm_paper/anm_paper_cash_falling', 3], 'money rain': ['anm_paper/anm_paper_cash_falling', 3], 'make it rain': ['anm_paper/anm_paper_cash_falling', 3], 'cash burst': ['exp_core/exp_grd_breach_cash', 0, 1.5],
  papers: ['ent_core/ent_dst_paper_office', 1, 1], 'flying papers': ['ent_core/ent_dst_paper_office', 1, 1], leaves: ['ent_core/ent_brk_tree_leaves', 2.5, 0.8], feathers: ['ent_core/ent_sht_feathers', 1.5, 0.8], snow: ['ent_core_amb/ent_amb_snowmachine', 3], foam: ['ent_core_amb/ent_amb_snowmachine', 3],
  dust: ['anm_generic/anm_crash_dust_trail'], 'dust cloud': ['anm_generic/anm_crash_dust_trail'], 'broken glass': ['ent_core/ent_dst_glass_gen', 1.2, 1], glass: ['ent_core/ent_dst_glass_gen', 1.2, 1],
  blood: ['core/blood_explosion', 1, 1], 'blood splatter': ['core/blood_explosion', 1, 1], splash: ['exp_core/exp_water', 0, 2], 'water splash': ['exp_core/exp_water', 0, 2], fountain: ['ent_core_amb/ent_amb_fountain_jet', 0.1], 'water jet': ['ent_core_amb/ent_amb_fountain_jet', 0.1],
  portal: ['anm_puzz_substn/anm_puzz_substn_portal', 1.5], 'magic portal': ['anm_puzz_substn/anm_puzz_substn_portal', 1.5], butterflies: ['ent_core_amb/ent_amb_insects_butterflies_v1', 1], fireflies: ['ent_core_amb/ent_amb_insects_fireflies', 1], flies: ['ent_core_amb/ent_amb_insects_flies', 1.2], bees: ['ent_core_amb/ent_amb_insects_bees', 1.2],
  explosion: ['exp_core/exp_grd_rpg', 0, 2], 'big explosion': ['exp_core/exp_grd_veh_car', 0, 3], 'fake explosion': ['exp_core/exp_grd_rpg', 0, 2], cigarette: ['ent_core/ent_anm_smoking_cig'], 'cigarette smoke': ['ent_core/ent_anm_smoking_cig'], vomit: ['anm_liquid/anm_liquid_puke', 0, 1.5], champagne: ['anm_liquid/anm_liquid_spray_bottle_champagne', 1],
};

let all = null;
// Every effect: { name, asset, part, kind? }. kind: "lasting" or "burst", found out in the game (tools/data/survey-effects.mjs).
export function effects() {
  if (all) return all;
  let raw = null, seen = {};
  for (const f of ['data/effects.json', 'raw/game/effects.json']) { try { raw = JSON.parse(fs.readFileSync(at(f), 'utf8')); break; } catch { /* not extracted */ } }
  try { seen = JSON.parse(fs.readFileSync(at('data/effects-seen.json'), 'utf8')).effects; } catch { /* not surveyed */ }
  all = [];
  // Parts of other effects ("sp_...": spawned by a rule of one) and stand-ins do not show by themselves.
  for (const [asset, list] of Object.entries(raw?.assets || {})) for (const name of list) {
    all.push({ name, asset, part: name.startsWith('sp_') || /placeholder|_lod$|null/i.test(name), ...(seen[asset + '/' + name] || {}) });
  }
  return all;
}
export const reset = () => { all = null; };

const STEM = w => w.toLowerCase().replace(/(ing|es|s)$/, '');
// Effects whose name holds the words.
export function findEffects(query, { max = 40, parts = false } = {}) {
  const words = String(query || '').toLowerCase().split(/[^a-z0-9]+/).filter(w => w.length > 1).map(STEM);
  const rows = [], word = EFFECT_WORDS[String(query || '').trim().toLowerCase()]?.[0];
  for (const e of effects()) {
    if (e.part && !parts) continue;
    const text = (e.asset + '_' + e.name).toLowerCase();
    const hit = words.filter(w => text.includes(w)).length;
    if (words.length && !hit) continue;
    rows.push({ e, score: (word === e.asset + '/' + e.name ? 100 : 0) + hit * 10 + (/^(ent_core|ent_core_amb|core|exp_core|anm_generic|anm_fire|anm_smoke|anm_liquid)$/.test(e.asset) ? 1 : 0) });
  }
  return rows.sort((a, b) => b.score - a.score || a.e.name.length - b.e.name.length).slice(0, max).map(r => r.e);
}
// The effect meant by a word ("smoke"), a name, or "asset/name"; null when nothing fits.
export function effectOf(what) {
  const text = String(what).trim(), low = text.toLowerCase();
  const word = EFFECT_WORDS[low] || EFFECT_WORDS[low.replace(/s$/, '')] || EFFECT_WORDS[low + 's'];
  if (word) { const [asset, name] = word[0].split('/'); return { asset, name, by: 'word', ...(word[1] ? { up: word[1] } : {}), ...(word[2] ? { every: word[2] } : {}) }; }
  if (/^[\w]+\/[\w]+$/.test(text)) { const [asset, name] = text.split('/'); return { asset, name, by: 'name' }; }
  const exact = effects().filter(e => e.name.toLowerCase() === low);
  if (exact.length) return { asset: exact[0].asset, name: exact[0].name, by: 'name' };
  const [first] = findEffects(text, { max: 1 }), words = low.split(/[^a-z0-9]+/).filter(w => w.length > 1).map(STEM);
  return first && words.every(w => (first.asset + '_' + first.name).toLowerCase().includes(w)) ? { asset: first.asset, name: first.name, by: 'search' } : null;
}
