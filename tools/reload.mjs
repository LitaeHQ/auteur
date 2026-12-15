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
  if (!(await bridge.request('reload')).reloading) throw Error('The plugin declined reload.');
  bridge.close();
  // On uninstall there is no replacement pipe.
  if (!process.argv.includes('--remove')) {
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
