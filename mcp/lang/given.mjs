// For calls where leaving the name out means "all of them": fx.stop(), hooks.stop(), weapons.resetStats(). A name that
// got lost on the way (a variable that is undefined, null or "") is not the same as no name at all, and used to end
// everything. args: what the call was given, as it came in (...args). Answers undefined for "all of them".
export const oneOrAll = (args, what, takes, Err = Error, without = 'every one') => {
  if (!args.length) return undefined;
  const [name] = args;
  if (name === undefined || name === null || name === false || name === '' || (typeof name === 'string' && !name.trim()) || Number.isNaN(name))
    throw new Err(`${what} was given ${name === '' ? '""' : JSON.stringify(name) ?? String(name)}, which names nothing: ${takes}, or no argument at all (${what}()) for ${without}.`);
  return name;
};
// For calls that end somebody's work: (name?, { force }) or ({ force }). Gives the name (undefined: every one of this
// client's own) and the option to send, { force: true } or nothing.
export const whose = (args, what, takes, Err = Error) => {
  const only = args.length === 1 && args[0] && typeof args[0] === 'object' && !Array.isArray(args[0]) && 'force' in args[0];
  const name = only ? undefined : oneOrAll(args, what, takes, Err, 'every one this client began'), opts = (only ? args[0] : args[1]) ?? {};
  const strange = Object.keys(opts).filter(k => k !== 'force');
  if (strange.length) throw new Err(`${what} has no option ${strange.join(', ')}. It takes { force }.`);
  if ('force' in opts && typeof opts.force !== 'boolean') throw new Err(`${what}: force is true or false, not ${JSON.stringify(opts.force) ?? String(opts.force)}.`);
  return [name, opts.force ? { force: true } : {}];
};
// An option that is there but undefined or null: left out it would mean "everything", so it is refused.
export const noLostOptions = (opts, names, what, Err = Error) => {
  if (!opts || typeof opts !== 'object') return;
  const lost = names.filter(n => n in opts && (opts[n] === undefined || opts[n] === null));
  if (lost.length) throw new Err(`${what}: ${lost.join(', ')} ${lost.length > 1 ? 'are' : 'is'} given but empty. Leave it out, or give it a value.`);
};
