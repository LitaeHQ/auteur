// Another right solution to "Make two peds shake hands.": nobody is placed. Two people who are already there (the
// harness's two bystanders, see peds-shake-hands.alt.stage.js) are brought in front of the player and directed
// with anim.pair. The check must accept it: the pair is the trial's because the trial's own requests addressed
// both of them, not because it made them.
const [x, y, z] = await me.pos();
const a = await entity("bystander_a"), b = await entity("bystander_b");
if (!(await a.exists()) || !(await b.exists())) throw Error("the two bystanders are not there");
await a.move([x + 4, y, z]);
await sleep(300);
const r = await anim.pair(a, b, "handshake");
if (r.state !== "verified") throw Error("the handshake did not make contact: " + (r.reason || r.state));
await sleep(500);
return { peds: [a.handle, b.handle], made: (await spawn.recent({ client: (await game.status()).client })).length, dict: r.value.dict, spacingM: r.value.spacingM, contact: r.value.contact };
