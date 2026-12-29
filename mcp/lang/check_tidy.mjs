// For the checks of the modules: whatever happens in one, what it made is gone afterwards and the player is where they were.
// It belongs in the check itself (code: tidy(`...`)), so that it holds in every runner. A check that tests the taking away
// does that by hand and needs none of this.
export const tidy = code => `const tidyHad = new Set((await spawn.recent()).map(e => String(e.handle))), tidyAt = await me.pos(), tidyFaced = await me.heading();
try { ${code}
} finally {
  if (await me.vehicle()) await me.leave().catch(() => {});
  await Promise.all((await spawn.recent()).filter(e => !tidyHad.has(String(e.handle))).map(e => e.delete().catch(() => {})));
  if (await me.distance(tidyAt) > 1) await me.teleport(tidyAt, { exact: true }).catch(() => {});
  await me.setHeading(tidyFaced).catch(() => {});
}`;
