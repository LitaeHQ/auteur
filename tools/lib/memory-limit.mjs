// A limit on the memory of every program a test run starts, so that one which runs away fails alone.
//
// assert.deepEqual over some thousand records that differ took 20 GB in ten seconds for its report, and the computer with it.
// Node's own limit (--max-old-space-size) does not count that memory, and asking for sizes now and then is too slow. So
// Windows holds the limit: this process goes into a job object, and whatever it starts from then on is in there too. More is
// simply not given, and the program ends on that. The small program that asks Windows for it is made once, by the compiler
// every Windows has.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createHash, randomUUID } from 'node:crypto';
import { spawnSync } from 'node:child_process';

const SOURCE = `using System; using System.Runtime.InteropServices;
class Limit {
  [StructLayout(LayoutKind.Sequential)] struct Basic { public long a, b; public uint Flags; public UIntPtr min, max; public uint active; public UIntPtr affinity; public uint priority, scheduling; }
  [StructLayout(LayoutKind.Sequential)] struct Io { public ulong a, b, c, d, e, f; }
  [StructLayout(LayoutKind.Sequential)] struct Extended { public Basic basic; public Io io; public UIntPtr ProcessMemory, JobMemory, PeakProcess, PeakJob; }
  [DllImport("kernel32", SetLastError = true)] static extern IntPtr CreateJobObject(IntPtr a, string name);
  [DllImport("kernel32", SetLastError = true)] static extern bool SetInformationJobObject(IntPtr job, int kind, ref Extended e, int size);
  [DllImport("kernel32", SetLastError = true)] static extern IntPtr OpenProcess(uint access, bool inherit, int id);
  [DllImport("kernel32", SetLastError = true)] static extern bool AssignProcessToJobObject(IntPtr job, IntPtr process);
  static int Main(string[] a) {
    var e = new Extended(); e.basic.Flags = 0x100; e.ProcessMemory = (UIntPtr)ulong.Parse(a[1]);
    var job = CreateJobObject(IntPtr.Zero, null);
    if (!SetInformationJobObject(job, 9, ref e, Marshal.SizeOf(typeof(Extended)))) return 2;
    return AssignProcessToJobObject(job, OpenProcess(0x101, false, int.Parse(a[0]))) ? 0 : 3;
  }
}`;

function helper() {
  const dir = path.join(os.tmpdir(), 'auteur-test-tools'), exe = path.join(dir, `limit-${createHash('sha256').update(SOURCE).digest('hex').slice(0, 16)}.exe`);
  if (fs.existsSync(exe)) return exe;
  const mine = path.join(dir, randomUUID()), csc = path.join(process.env.SystemRoot || 'C:\\Windows', 'Microsoft.NET', 'Framework64', 'v4.0.30319', 'csc.exe');
  fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(mine + '.cs', SOURCE);
  try {
    const r = spawnSync(csc, ['/nologo', '/optimize', `/out:${mine}.exe`, mine + '.cs'], { windowsHide: true, encoding: 'utf8' });
    if (r.status !== 0) throw Error(r.error?.message ?? r.stdout.trim());
    try { fs.renameSync(mine + '.exe', exe); } catch (e) { if (!fs.existsSync(exe)) throw e; }  // another run made it meanwhile
  } finally { for (const x of ['.cs', '.exe']) fs.rmSync(mine + x, { force: true }); }
  return exe;
}

// From here on no program this process starts gets more than this many bytes. Gives null, or why there is no limit.
export function limitMemory(bytes) {
  if (process.platform !== 'win32') return 'only Windows holds it';
  try {
    const r = spawnSync(helper(), [String(process.pid), String(Math.round(bytes))], { windowsHide: true, encoding: 'utf8' });
    return r.status === 0 ? null : `Windows refused it (${r.error?.message ?? 'exit ' + r.status})`;
  } catch (e) { return e.message; }
}

// What a program says that got no more memory.
export const outOfMemory = text => /heap out of memory|allocation failed|out of memory|bad_alloc|ERR_MEMORY_ALLOCATION_FAILED|Zone Allocation/i.test(text);
