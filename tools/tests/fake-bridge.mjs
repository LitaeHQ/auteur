// What the engine takes from its bridge beside the requests: a clock that stands still while the game is paused, and a
// timer in that clock (mcp/bridge.mjs). A fake bridge is never paused. In one place, so that a test with a fake bridge
// does not fail for what the engine has learned to ask since.
export const RUNNING = {
  clock: () => Date.now(),
  after: (ms, fn) => { const t = setTimeout(fn, ms); return () => clearTimeout(t); },
};
