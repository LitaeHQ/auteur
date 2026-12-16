// Rehearsed: "Make two peds shake hands." Find the game's handshake anim scene, read its recipe for
// the two ped roles, spawn two held peds facing each other and play the scene with them as the cast.
const found = await anim.resolve("handshake");
const sceneHash = found?.animscene?.hash ?? found?.animscene?.[0]?.hash ?? found?.animscene;
if (!sceneHash) return { error: "no handshake animscene", found };
const recipe = await anim.scene.recipe(sceneHash);
const roles = [...new Set((recipe?.sites || recipe?.value?.sites || []).flatMap(s => (s.roles || []).map(r => r.name ?? r.hash)))].filter(Boolean);
const a = await spawn.ped("a_m_m_business_01", { hold: true });
const p = a.pos ? await a.pos() : null;
const b = await spawn.ped("a_m_m_business_01", { hold: true, at: p ? [p[0] + 1.2, p[1], p[2]] : undefined });
const r = await anim.scene.play(sceneHash, { roles: { [roles[0]]: a, [roles[1]]: b }, wait: "start" });
return { scene: sceneHash, roles: roles.slice(0, 2), peds: [a.handle, b.handle], play: r };
