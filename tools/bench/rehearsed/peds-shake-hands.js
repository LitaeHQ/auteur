// Only use two direct, unambiguous role bindings from the SAME creation site.
// Resolving a word also yields a hash for a scene that doesn't exist; require an indexed setup.
const found = await anim.resolve("handshake");
const scene = found?.animscene?.sceneHash ?? found?.animscene?.hash;
if (!scene) throw Error("no handshake scene candidate");
const plan = await anim.scene.planCast(scene);
const site = plan.sites.find(s => s.missing.length === 2);
if (!site) throw Error(plan.reason || "no indexed handshake setup with two direct roles");
const [first, second] = site.missing;
const a = await spawn.ped("a_m_m_business_01", { hold: true });
const p = await a.pos();
const b = await spawn.ped("a_m_m_business_01", { hold: true, at: [p[0] + 1.2, p[1], p[2]] });
const r = await anim.scene.play(scene, { roles: { [first]: a, [second]: b }, wait: "end", checkCast: true });
if (r.state !== "completed" || r.released !== true || r.cast?.state !== "verified")
  throw Error(r.reason || r.cast?.reason || "handshake playback, cast or release unconfirmed");
return { scene, roles: [first, second], peds: [a.handle, b.handle], state: r.state, cast: r.cast.state, released: r.released };
