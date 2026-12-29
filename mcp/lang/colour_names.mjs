// Colours by the words people use: "dark green", "navy", "pale pink". sRGB, 0 to 255.
const NAMES = {
  black: '000000', white: 'ffffff', red: 'ff0000', crimson: 'dc143c', scarlet: 'ff2400', maroon: '800000', burgundy: '800020', wine: '722f37', brick: 'b22222', rust: 'b7410e',
  orange: 'ffa500', amber: 'ffbf00', yellow: 'ffff00', gold: 'ffd700', mustard: 'e1ad01', cream: 'fffdd0', ivory: 'fffff0', beige: 'f5f5dc', champagne: 'f7e7ce', sand: 'c2b280',
  tan: 'd2b48c', khaki: 'c3b091', brown: '8b5a2b', chocolate: '5c3317', coffee: '6f4e37', caramel: 'af6f09', bronze: 'cd7f32', copper: 'b87333',
  lime: '00ff00', green: '008000', olive: '808000', sage: '9caf88', mint: '98ff98', forest: '228b22', emerald: '50c878', jade: '00a86b', armygreen: '4b5320',
  teal: '008080', turquoise: '40e0d0', cyan: '00ffff', aqua: '00ffff', skyblue: '87ceeb', babyblue: '89cff0', blue: '0000ff', royalblue: '4169e1', cobalt: '0047ab', navy: '000080', indigo: '4b0082', slate: '708090',
  purple: '800080', violet: '8f00ff', lavender: 'e6e6fa', lilac: 'c8a2c8', plum: '8e4585', magenta: 'ff00ff', fuchsia: 'ff00ff', pink: 'ffc0cb', hotpink: 'ff69b4', rose: 'ff007f', salmon: 'fa8072', coral: 'ff7f50', peach: 'ffcba4',
  grey: '808080', silver: 'c0c0c0', charcoal: '36454f', anthracite: '383e42',
  // The two-word names whose own values differ from the rule below.
  darkgreen: '006400', darkred: '8b0000', darkblue: '00008b', darkgrey: '404040', darkorange: 'ff8c00', lightblue: 'add8e6', lightgreen: '90ee90', lightgrey: 'd3d3d3', lightpink: 'ffb6c1', deeppink: 'ff1493',
};
const HOW = { dark: v => v * 0.5, deep: v => v * 0.6, light: v => v + (255 - v) * 0.5, pale: v => v + (255 - v) * 0.65, pastel: v => v + (255 - v) * 0.6, bright: v => v, neon: v => v, very: v => v };
export const colourNames = Object.keys(NAMES);
// [r, g, b] of a name, or null.
export function colourNamed(text) {
  let key = String(text).toLowerCase().trim().replace(/gray/g, 'grey').replace(/colou?r(ed)?$/, '').replace(/[\s_-]+/g, '');
  const of = k => Object.hasOwn(NAMES, k) ? [0, 2, 4].map(i => parseInt(NAMES[k].slice(i, i + 2), 16)) : null;
  if (of(key)) return of(key);
  for (const [word, change] of Object.entries(HOW)) if (key.startsWith(word) && key.length > word.length) { const rest = colourNamed(key.slice(word.length)); if (rest) return rest.map(v => Math.round(Math.max(0, Math.min(255, change(v))))); }
  return null;
}
