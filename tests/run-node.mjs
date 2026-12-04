// Node runner for the pure Diagnostics suites: TZ=Asia/Manila node tests/run-node.mjs
// (The IndexedDB round trip runs in the app: Settings > Diagnostics.)
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { runAll } from './diagnostics.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const env = { readText: (p) => readFile(join(root, p), 'utf8'), createTempDB: null };
const r = await runAll(env);
for (const s of r.suites) {
  const ok = s.results.filter((x) => x.pass).length;
  console.log(`\n${s.name}: ${ok}/${s.results.length}`);
  for (const x of s.results) if (!x.pass) console.log(`  FAIL ${x.label} -- ${x.detail}`);
}
console.log(`\nTotal: ${r.passed}/${r.total}`);
process.exitCode = r.passed === r.total ? 0 : 1;
