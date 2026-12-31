// file.read: data that lies beside a script, read instead of typed into it. The reading is in ../data_files.mjs.
import { KINDS, MOST_MB, isFileError, readData } from '../data_files.mjs';

export const api = [
  { name: 'file.read', sig: `await file.read(path, { as: ${KINDS.map(k => `"${k}"`).join(' | ')}, columns, header: true | false } = {})`, returns: 'the data: what a JSON file holds | rows of a table | a text | a list of numbers',
    tags: ['read a file', 'open a file', 'data file', 'load data', 'json', 'csv', 'table', 'spreadsheet', 'text file', 'binary', 'numpy', 'npy', 'thousands of numbers', 'motion data', 'long script', 'script from a file', 'import data', 'dataset', 'path of a script', 'external file'],
    summary: 'Read a data file of this computer into the script, instead of typing its numbers or text. A long script is a file as well: the run tool takes file: "C:/work/film.js" in place of code, and then file.read("walk.json") counts from the folder of that script; in a script that came as text the path has to be whole. '
      + 'What comes back goes by the ending of the name: .json what it holds; .jsonl a list; .csv and .tsv rows, { column: value } when the first line names the columns and lists when it does not (header: true or false says it), with numbers as numbers and an empty cell as null; .npy (numpy.save) nested lists; .f32 and .f64 a list of numbers; anything else its text. '
      + `as says it for any name: ${KINDS.join(', ')} (f32 to u32 are numbers in binary, lowest byte first; columns: 3 makes rows of three). Text is UTF-8 or UTF-16. Up to ${MOST_MB} MB. Files are only read, never written, and nothing is read from a network. A mistake in the file is named with its line. `
      + 'Pictures, sounds, 3D models and .zcd clips need no reading: their calls take the path. A script that stays in the game reads its files anew each time it starts, so they have to stay where they are.',
    example: 'const about = await file.read("C:/Windows/win.ini"); return about.split("\\n").length' },
];

export function install({ s, GtaError }) {
  return { globals: { file: {
    async read(path, { as, columns, header } = {}) {
      try { return readData(path, { as, columns, header }, s.folder ?? null); } catch (e) { throw isFileError(e) ? new GtaError(`file.read: ${e.message}`, { fix: 'return await help("file.read")' }) : e; }
    },
  } } };
}

export const checks = [
  { name: 'a file is read, and one that is not there, a relative name without a folder and a place in the network are refused', code: `
      const why = async (...a) => await file.read(...a).then(() => 'read', e => e.message);
      const text = await file.read('C:/Windows/win.ini'), none = await why('C:/Windows/no-such-file.json'), loose = await why('walk.json'), far = await why('//somewhere/share/walk.json');
      log(none, loose, far);
      return typeof text === 'string' && text.length > 10 && none.includes('there is no file') && loose.includes('whole path') && far.includes('drive of this computer');` },
];
