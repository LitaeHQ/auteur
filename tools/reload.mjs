// Request cleanup while ViceHook still has a script fiber. A ViceConsole.run
// containing "reload" would run again on the first frame of the next launch.
import path from 'node:path';
import { Bridge } from '../mcp/bridge.mjs';

const bridge = new Bridge();
try {
  await bridge.connect();
  const { mods_dir, simulator, vicehook, instance, pid } = bridge.hello;
  const normal = p => path.resolve(p).toLowerCase();
  if (simulator || !mods_dir || normal(mods_dir) !== normal(process.argv[2]))
    throw Error('The active Auteur pipe belongs to another installation.');
  if (!(Number(vicehook) >= 0x303)) throw Error('Reload requires ViceHook 0.3.3 or later.');
  const remove = process.argv.includes('--remove');
  // With its file gone the addon is not loaded again: it leaves, often before its answer is out, and the pipe closes. That
  // is what was asked for, so on removal the answer is not needed; what counts is looked at below.
  const said = await bridge.request('reload').catch(error => { if (!remove) throw error; return { reloading: true }; });
  if (!said.reloading) throw Error('The plugin declined reload.');
  bridge.close();
  if (remove) {
    const alive = () => { try { process.kill(pid, 0); return true; } catch { return false; } };
    const answers = async () => { const b = new Bridge(); try { return await Promise.race([b.connect().then(() => true), new Promise(done => setTimeout(done, 1500, false))]); } catch { return false; } finally { b.close(); } };
    let gone = 0;
    for (const end = Date.now() + 10000; Date.now() < end && gone < 2;) { await new Promise(done => setTimeout(done, 500)); gone = await answers() ? 0 : gone + 1; }
    if (!alive()) throw Error(`The game (process ${pid}) ended while the addon was taken out.`);
    if (gone < 2) throw Error('The addon still answers.');
    console.log(`Auteur has left process ${pid}, and the game runs on.`);
  } else {
    await new Promise(resolve => setTimeout(resolve, 250));
    await bridge.connect();
    if (bridge.hello.pid !== pid || !bridge.hello.instance || bridge.hello.instance === instance)
      throw Error('Could not confirm a new plugin instance in the same game.');
    console.log(`Reloaded Auteur ${bridge.hello.built} in process ${pid}.`);
  }
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
} finally {
  bridge.close();
}
