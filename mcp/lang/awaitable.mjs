// A thing that can be used at once and also awaited for what it really is. `then` alone is enough for `await`, but
// entity("x").catch(...) is how a script says "or nothing", and without `catch` that was a crash of its own.
export const awaitable = (thing, ask) => Object.defineProperties(thing, Object.fromEntries(Object.entries({
  then: (resolve, reject) => ask().then(resolve, reject),
  catch: reject => ask().catch(reject),
  finally: done => ask().finally(done),
}).map(([k, value]) => [k, { value, configurable: true, writable: true }])));
