// On or off, for the calls that take only that. Any word used to count as "on", so car.freeze("off") froze the car. 1, 0
// and null are taken as they always were; everything else is refused before the game is asked.
export const onOff = (value, what, Err = Error) => {
  if (value === true || value === 1) return true;
  if (value === false || value === 0 || value === null) return false;
  throw new Err(`${what}: true or false, and it got ${JSON.stringify(value) ?? String(value)}.`);
};

// These options are numbers when they are given at all. The game takes a word for 0 and moves to it.
export const onlyNumbers = (options, names, what, Err) => {
  for (const k of names) if (options?.[k] !== undefined && options[k] !== null && !(typeof options[k] === 'number' && Number.isFinite(options[k]))) throw new Err(`${what}: ${k} is a number, and it got ${JSON.stringify(options[k]) ?? String(options[k])}.`);
};
