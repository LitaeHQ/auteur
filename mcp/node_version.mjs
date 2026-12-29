// The oldest Node the server works on. Imported first: an older one still starts the server and lists its tools, and then
// each of them fails in a way that names no cause (node:sqlite is missing). An agent is told the cause instead.
export const NEEDED = '22.13.0';
export function tooOld(version = process.versions.node) {
  const [a, b] = [version, NEEDED].map(v => v.split('.').map(Number));
  return a[0] < b[0] || (a[0] === b[0] && a[1] < b[1])
    ? `Auteur runs on Node.js ${version} (${process.execPath}), and that is too old: it needs ${NEEDED.replace(/\.0$/, '')} or newer. Install the current one from https://nodejs.org and start a new agent session. If a new one is there already, the agent's MCP settings start the old one: give the full path of the new node.exe as the command.`
    : null;
}
