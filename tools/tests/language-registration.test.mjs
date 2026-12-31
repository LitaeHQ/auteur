import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { API } from '../../mcp/lang/api.mjs';
import { MODULES, MODULE_PROBLEMS } from '../../mcp/lang/modules.mjs';

const AsyncFunction = Object.getPrototypeOf(async function () {}).constructor;

test('all language modules import and every verifier body parses', () => {
  assert.deepEqual(MODULE_PROBLEMS, []);
  assert.ok(MODULES.length > 10);
  for (const { name, checks } of MODULES) {
    for (const check of checks) {
      assert.equal(typeof check.code, 'string', `${name}: ${check.name}`);
      assert.doesNotThrow(() => new AsyncFunction(check.code), `${name}: ${check.name}`);
    }
  }
});

test('the exported language reference has unique, documented entries', () => {
  const names = new Set();
  for (const entry of API) {
    assert.ok(typeof entry.name === 'string' && !names.has(entry.name), `duplicate or invalid entry: ${entry.name}`);
    assert.ok(entry.sig && entry.returns && entry.summary && entry.example, `missing reference docs: ${entry.name}`);
    names.add(entry.name);
  }
  assert.ok(names.size > 100);
});

test('the real MCP entry point initializes and advertises tool schemas without the game', () => {
  const request = (id, method, params) => JSON.stringify({ jsonrpc: '2.0', id, method, params });
  const result = spawnSync(process.execPath, [fileURLToPath(new URL('../../mcp/server.mjs', import.meta.url))], {
    input: [
      request(1, 'initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'test', version: '1' } }),
      request(2, 'tools/list'), request(3, 'ping'), '',
    ].join('\n'),
    encoding: 'utf8', timeout: 300000,
  });
  assert.ifError(result.error);
  assert.equal(result.status, 0, result.stderr);
  const responses = new Map(result.stdout.trim().split('\n').map(line => {
    const row = JSON.parse(line);
    return [row.id, row.result];
  }));
  assert.equal(responses.get(1)?.serverInfo.name, 'auteur');
  const tools = responses.get(2)?.tools ?? [];
  assert.ok(tools.some(t => t.name === 'run' && t.inputSchema.properties.code && t.inputSchema.properties.file));
  assert.ok(tools.some(t => t.name === 'help' && t.annotations.readOnlyHint === true));
  assert.deepEqual(responses.get(3), {});
});
