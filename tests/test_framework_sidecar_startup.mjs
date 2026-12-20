import {test} from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {mkdtempSync, mkdirSync, readFileSync, rmSync, existsSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {ProductSidecar, ProductStartupError} from '../kernel/dsh/packages/mirally/mirally-product/src/sidecar.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const venv = join(root, '.venv', process.platform === 'win32' ? 'Scripts/python.exe' : 'bin/python');
const python = process.env.MIRALLY_PYTHON || (existsSync(venv) ? venv : 'python');

function fixture(t) {
  const home = mkdtempSync(join(tmpdir(), 'mirally-sidecar-startup-'));
  const sidecar = new ProductSidecar({python, root, home, logger: {warn() {}}});
  t.after(async () => {
    await sidecar.stop();
    rmSync(home, {recursive: true, force: true});
  });
  return {home, sidecar};
}

test('future schema failure survives stdout close and preserves the database', async t => {
  const {home, sidecar} = fixture(t);
  const db = join(home, 'framework', 'product.sqlite3');
  mkdirSync(join(home, 'framework'));
  const setup = spawnSync(python, ['-c', 'import sqlite3,sys; c=sqlite3.connect(sys.argv[1]); c.execute("PRAGMA user_version=999"); c.close()', db]);
  assert.equal(setup.status, 0, String(setup.stderr));
  const before = readFileSync(db);
  await assert.rejects(sidecar.start(), error => error instanceof ProductStartupError && error.code === 'SCHEMA_VERSION');
  assert.deepEqual(readFileSync(db), before);
});

test('normal sidecar starts and continues to accept requests', async t => {
  const {sidecar} = fixture(t);
  const status = await sidecar.start();
  assert.ok(status && typeof status === 'object');
  assert.deepEqual(Object.keys(await sidecar.request('system.status')), Object.keys(status));
});
