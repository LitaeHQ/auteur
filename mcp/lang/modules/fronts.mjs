// Which way a thing faces. mcp/knowledge/fronts.mjs works it out per model from the game's files; here a thing in the world gets
// its answer, and entity.face, spawn.model, shot, cam.lookAt and place.* use it by themselves.
import { frontOf, frontOfBody } from '../../knowledge/fronts.mjs';
import { modelFiles } from '../model_files.mjs';

export const api = [
  { name: 'Entity.front', sig: 'entity.front()', returns: '{ front: "known" | "none" | "unsure" | "unknown", headingDeg: number | null, turnDeg: number | null, sure: 0..1, from: "use" | "rooms" | "shape" | "kind", bareDeg: number[], says }', required: ['front', 'says'],
    tags: ['front', 'which way it faces', 'back', 'backside', 'facing', 'screen', 'seat', 'other side', 'no surface', 'see through from behind'],
    summary: 'Which side of a prop is its front, and which way that front faces now. headingDeg: the way its front looks now, in the world. turnDeg: what to add to its own heading for that; a prop\'s front is mostly not its heading (a chair\'s or television\'s is 180 off). With "none" and "unsure" it is the side the calls take for one. "none": it has no front, any side will do. "unsure": less certain than where the answers are right 19 times in 20; says names what is likeliest, look at it before it matters. "unknown": nothing is known of this model. sure: how likely the answer is right. from: "use" (people sit on it or use it from there), "rooms" (the side the game\'s own rooms turn away from the wall), "shape", or "kind" (people, vehicles). bareDeg: the ways from which one sees no surface, like the back of a sign. You seldom need it: entity.face(target), spawn.model(name, { facing }), shot({ focus, angleDeg }), cam.lookAt and place.fit turn and look by the front already.',
    example: 'const tv = await spawn.model("prop_am_tv_02a", { facing: me }); const f = await tv.front(); await tv.delete(); return f.says' },
];

let files;  // the reader of model files, or null where the game's files cannot be read
const reader = async () => {
  if (files !== undefined) return files;
  const m = await import('../../../tools/vicerpf-client.mjs').catch(() => null);
  return files = m?.VICERPF_VERSION && m.GAME ? modelFiles({ exe: m.VICERPF, game: m.GAME }) : null;
};
const live = new Map();
const HOW = { use: 'from where people sit on it or use it', rooms: 'from how the game\'s own rooms place it', shape: 'from its shape', kind: 'as people and vehicles do' };
const turn = d => Math.round(((d % 360) + 360) % 360);

export function install(ctx) {
  const { files: names } = ctx;
  // Labels read "Name (model)" or are the model itself.
  const nameOf = async e => { const key = await e.model(), label = names.modelName(key); return label ? label.match(/\(([^)]+)\)$/)?.[1] ?? label : null; };
  return { into: { Entity: {
    // look: false answers only from what is on file. The calls that turn things ask so: reading a model's file can take seconds.
    async front({ look = true } = {}) {
      if (this instanceof ctx.Ped || this instanceof ctx.Vehicle) { const h = await this.heading(); return { front: 'known', headingDeg: turn(h), turnDeg: 0, sure: 1, from: 'kind', bareDeg: [], says: `It looks to ${turn(h)}°, its heading.` }; }
      const name = await nameOf(this); let f = name && frontOf(name);
      if (!f && look && name) {
        if (!live.has(name)) live.set(name, (async () => { const r = await reader(), body = r && await r.body(name); return body ? frontOfBody(name, body) : null; })().catch(() => null));
        f = await live.get(name);
      }
      if (!f) return { front: 'unknown', headingDeg: null, turnDeg: null, sure: 0, from: null, bareDeg: [], says: `Nothing is known of which way ${name ?? 'this model'} faces. Look at it: shot({ focus: it, angleDeg: 0 }) and 180.` };
      const h = await this.heading(), bareDeg = f.bare.map(d => turn(h + d)), bare = bareDeg.length ? ` Seen from ${bareDeg.map(d => d + '°').join(' and ')} it has no surface.` : '', sure = Math.round(f.sure * 100) / 100;
      if (f.front === undefined) {
        const it = turn(h + f.best), most = f.likely === null ? `it has none, and else it looks to ${it}°` : `it looks to ${it}°, ${f.best}° from its heading`;
        return { front: 'unsure', headingDeg: null, turnDeg: f.best, sure, from: f.from, bareDeg, says: `Not sure which side is its front: most likely ${most} (${HOW[f.from]}, ${Math.round(sure * 100)} in 100). Look at it when it matters: shot({ focus: it, angleDeg: 0 }) and 180.${bare}` };
      }
      if (f.front === null) return { front: 'none', headingDeg: null, turnDeg: f.best, sure, from: f.from, bareDeg, says: `It has no front (${HOW[f.from]}).${bare}` };
      return { front: 'known', headingDeg: turn(h + f.front), turnDeg: f.front, sure, from: f.from, bareDeg, says: `Its front looks to ${turn(h + f.front)}°, ${f.front ? `${f.front}° from its heading` : 'the same as its heading'} (${HOW[f.from]}).${bare}` };
    },
  } } };
}

export const checks = [
  { name: 'a thing with a front turns it to its target, and one without says so', in: ['game'], changes: true, timeoutS: 60,
    code: 'const p = await me.pos(), all = []; try { const tv = await spawn.model("prop_am_tv_02a", { at: [p[0] + 3, p[1] + 3, p[2]], facing: me }); all.push(tv); const f = await tv.front(), want = await me.bearing?.(tv) ?? null, q = await tv.pos(), to = ((-Math.atan2(p[0] - q[0], p[1] - q[1]) * 180 / Math.PI) % 360 + 360) % 360; log(JSON.stringify(f)); await expect("its front looks at the player", f.front === "known" && Math.abs(((f.headingDeg - to + 540) % 360) - 180) < 4); await expect("its heading is not its front", f.turnDeg === 180); const cup = await spawn.model("prop_am_cup_mug_02a", { at: [p[0] - 2, p[1] + 2, p[2]] }); all.push(cup); const c = await cup.front(); log(JSON.stringify(c)); await expect("the cup is not said to have a front", c.front === "none" || c.front === "unsure"); return true; } finally { for (const e of all) await e.delete().catch(() => {}); }' },
];
