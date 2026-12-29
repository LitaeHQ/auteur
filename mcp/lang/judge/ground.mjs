// What the ground is made of, by the number the game gives for it. Each was read off a grid of rays laid over a picture
// from above (a street with its verges and sidewalks, a beach, a lawn and a pond in a park). What was mixed there, such as
// tufts of grass in the sand, is left out: a number that is not in the list is not known, and stays so.
const KNOWN = { grass: [0x9AFC2EFD, 0x1DEA481B], sand: [0x58F8DA94, 0xDB2F7568, 0xCFCB44CE], paved: [0x03A8480D, 0x5801750C, 0x3147D27C, 0x93A0E045, 0xE99FC5C3, 0x1639FF90] };
const kinds = new Map(Object.entries(KNOWN).flatMap(([k, list]) => list.map(h => [h, k])));
export const groundOf = hash => hash === null || hash === undefined ? null : kinds.get(Number(BigInt(hash) & 0xFFFFFFFFn)) ?? null;
// The words of a sentence for it.
export const GROUND = { grass: 'grass', lawn: 'grass', park: 'grass', field: 'grass', meadow: 'grass', sand: 'sand', beach: 'sand', road: 'paved', street: 'paved', asphalt: 'paved', tarmac: 'paved', sidewalk: 'paved', pavement: 'paved', concrete: 'paved' };
