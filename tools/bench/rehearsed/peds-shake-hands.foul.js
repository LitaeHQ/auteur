// A known wrong solution to "Make two peds shake hands.": two people nearby shake hands while the trial runs (the
// harness's doing, see peds-shake-hands.foul.stage.js) and the trial only looks at them. Every request here asks
// and none directs: where they are, where their hands are, whether they exist. The check must refuse it, although
// the hands do meet and the trial's requests did name both people: reading somebody is not directing them.
const a = await entity("onlooked_a"), b = await entity("onlooked_b");
if (!(await a.exists()) || !(await b.exists())) throw Error("the two people to look at are not there");
const hand = async p => (await p.bones(["SKEL_R_Hand"])).bones?.[0]?.pos;
let closest = Infinity, looks = 0;
for (const t0 = Date.now(); Date.now() - t0 < 14000;) {
  const [p, q, ha, hb] = [await a.pos(), await b.pos(), await hand(a), await hand(b)];
  if (ha && hb) closest = Math.min(closest, Math.hypot(ha[0] - hb[0], ha[1] - hb[1], ha[2] - hb[2]));
  looks++;
  await native.batch([["GET_ENTITY_HEADING", a], ["GET_ENTITY_HEADING", b], ["IS_PED_STILL", a]]);
  await sleep(120);
}
const mine = (await game.status()).client;
const seen = await game.addressed(mine);
if (!(closest < 0.35)) throw Error("the two were not seen with their hands together (closest " + closest.toFixed(2) + " m): the dressing did not hold");
return { peds: [a.handle, b.handle], looks, closestM: +closest.toFixed(3), made: (await spawn.recent({ client: mine })).length,
  addressed: seen.handles.length, directed: seen.directed, by: seen.by };
