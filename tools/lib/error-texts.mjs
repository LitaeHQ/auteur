// Every error text that stands in the source: what the language and its everyday modules throw, and what the addon refuses
// with. Read from the source, so a new one is in the list the day it is written. What is filled in while it runs is "zzz" here.
import fs from 'node:fs';
import path from 'node:path';
import { describe } from '../../mcp/lang/mistakes.mjs';
import { isCore } from '../../mcp/lang/areas.mjs';

const HOLE = 'zzz';
// From `at`, the source up to the comma or bracket that ends the first argument (or the semicolon that ends an assignment),
// as the text it makes: pieces in quotes as they are, everything else a hole.
export function textAt(src, at) {
  let text = '', depth = 0, code = '';
  const hole = () => { if (/[\w)\]]/.test(code)) text += HOLE; code = ''; };
  for (let i = at; i < src.length; i++) {
    const c = src[i];
    if (c === '"' || c === "'" || c === '`') {
      hole();
      for (i++; i < src.length && src[i] !== c; i++) {
        if (src[i] === '\\') { const n = src[++i]; text += n === 'n' ? '\n' : n; }
        else if (c === '`' && src[i] === '$' && src[i + 1] === '{') { let d = 1; for (i += 2; d && i < src.length; i++) d += src[i] === '{' ? 1 : src[i] === '}' ? -1 : 0; i--; text += HOLE; }
        else text += src[i];
      }
    } else if ('([{'.includes(c)) { depth++; code += c; }
    else if (')]}'.includes(c)) { if (!depth) break; depth--; code += c; }
    else if ((c === ',' && !depth) || c === ';') break;
    else code += c;
  }
  hole();
  return text;
}
const lineAt = (src, i) => src.slice(0, i).split('\n').length;
export function texts(root) {
  const out = [], add = (of, file, src, re) => {
    for (const m of src.matchAll(re)) {
      const text = textAt(src, m.index + m[0].length);
      // Only handed on from somewhere else, or no text at all: it is judged where it is written.
      if ((text.replace(/"[^"]*"/g, '').replaceAll(HOLE, ' ').match(/[A-Za-z]{2,}/g) ?? []).length > (text.includes(HOLE) ? 1 : 0) && !/^zzz takes/.test(text)) out.push({ of, where: `${file}:${lineAt(src, m.index)}`, text });
    }
  };
  const dir = path.join(root, 'mcp/lang/modules'), js = ['mcp/lang/engine.mjs', 'mcp/lang/given.mjs', 'mcp/lang/options.mjs', 'mcp/lang/mistakes.mjs', 'mcp/natives.mjs', 'mcp/bridge.mjs'];
  for (const f of fs.readdirSync(dir)) if (f.endsWith('.mjs') && [...fs.readFileSync(path.join(dir, f), 'utf8').matchAll(/\bname: ['"]([\w.]+)['"]/g)].some(m => isCore(m[1]))) js.push('mcp/lang/modules/' + f);
  for (const f of js) add('language', f, fs.readFileSync(path.join(root, f), 'utf8'), /\bnew (?:\w+\.)?(?:GtaError|Game\w*Error|Error|TypeError|RangeError)\(/g);
  for (const d of ['addon/src', 'addon/src/engine', 'addon/src/runtime']) for (const f of fs.readdirSync(path.join(root, d))) if (/\.(?:cpp|h)$/.test(f) && f !== 'json.h')
    add('addon', `${d}/${f}`, fs.readFileSync(path.join(root, d, f), 'utf8'), /\b(?:err|error|why) = (?=[^=])|\b(?:fail|bad|refuse|failed)\((?=")/g);
  return out;
}
// The rule for a text by itself, as it comes out of a call: it says something, it can be read at once, and a step follows.
// Whether the step runs is what the calls and scripts of check-errors.mjs show.
export function judged(t) {
  const e = Object.assign(new Error(t.text), { key: 'world.scan', given: [HOLE], at: { line: 1 } });
  const said = describe(e, true, { code: `await world.scan("${HOLE}")`, sess: { logs: [] }, natives: null, globals: [] }).replace(/  \[line 1.*/s, '');
  const own = said.replace(/It got .*?\)\./, '').replace(/Try: .*/s, '').replaceAll(HOLE, ' ').match(/[A-Za-z]{2,}/g) ?? [];
  const bad = !/\b(?:Try|Next): /.test(said) ? 'no next step' : own.length < 2 ? 'it says too little' : said.length > 420 ? `too long to be read (${said.length})` : undefined;
  return { ...t, said, bad };
}
