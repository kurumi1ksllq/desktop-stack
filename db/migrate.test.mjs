/**
 * migrate.ts 的自测：在真实 node:sqlite 上跑，覆盖四个关键行为。
 *
 *   node db/migrate.test.mjs
 *
 * 由 CI 直接调用（.github/workflows/verify.yml）。
 * 不挂到 package.json 的 scripts 下：本仓库不是 npm 包，db/ 也不在 files 里，
 * 挂了反而会让 verify 的 scripts-files-consistency 报错。
 *
 * 判据（全部是公开行为，不测内部实现）：
 *   1. 首次执行：全部 applied
 *   2. 再次执行：全部 skipped（幂等）
 *   3. 已执行的文件被改动：抛错（checksum 防篡改）
 *   4. 中途失败的迁移：整文件回滚 —— 表不该留下半截，_migrations 不该有记录
 *
 * 这个文件用 .mjs + 手写 TS 剥离跑不动 TS，所以 migrate.ts 的等价实现
 * 通过 tsx/esbuild 之外的零依赖方式：Node 22+ 的 --experimental-strip-types。
 * 拿不到就明确报错，不静默跳过。
 */
import { spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { pathToFileURL } from 'node:url';

const root = import.meta.dirname;
const migrateTs = join(root, 'migrate.ts');
// Windows 上 ESM 只认 file:// URL，裸的盘符路径会报 ERR_UNSUPPORTED_ESM_URL_SCHEME
const migrateUrl = pathToFileURL(migrateTs).href;

// Node 22.6+ 的 --experimental-strip-types / Node 23+ 默认支持
const nodeMajor = Number(process.versions.node.split('.')[0]);
const nodeMinor = Number(process.versions.node.split('.')[1]);
const canStrip = nodeMajor > 22 || (nodeMajor === 22 && nodeMinor >= 6);
if (!canStrip) {
  console.error(`[migrate-test] 需要 Node >= 22.6 来直接跑 .ts（当前 ${process.versions.node}）`);
  process.exit(1);
}

const runner = `
import { DatabaseSync } from 'node:sqlite';
import { migrate } from ${JSON.stringify(migrateUrl)};

const results = [];
const ok = (name, cond, detail = '') => { results.push({ name, ok: !!cond, detail }); };

const fresh = () => { const db = new DatabaseSync(':memory:'); return db; };

// —— 1. 首次执行 ——
{
  const db = fresh();
  const r = migrate(db, [
    { name: '001_init.sql', sql: 'CREATE TABLE t(id INTEGER PRIMARY KEY, v TEXT);' },
    { name: '002_more.sql', sql: 'ALTER TABLE t ADD COLUMN w TEXT;' },
  ]);
  ok('首次执行全部 applied', r.applied.length === 2 && r.skipped.length === 0, JSON.stringify(r));
  const cols = db.prepare('PRAGMA table_info(t)').all().map((c) => c.name);
  ok('两次迁移的结构都生效', cols.includes('id') && cols.includes('w'), cols.join(','));
}

// —— 2. 幂等 ——
{
  const db = fresh();
  const list = [{ name: '001_init.sql', sql: 'CREATE TABLE t(id INTEGER PRIMARY KEY);' }];
  migrate(db, list);
  const r2 = migrate(db, list);
  ok('再次执行全部 skipped', r2.applied.length === 0 && r2.skipped.length === 1, JSON.stringify(r2));
}

// —— 3. checksum 防篡改 ——
{
  const db = fresh();
  migrate(db, [{ name: '001_init.sql', sql: 'CREATE TABLE t(id INTEGER PRIMARY KEY);' }]);
  let threw = false, msg = '';
  try {
    migrate(db, [{ name: '001_init.sql', sql: 'CREATE TABLE t(id INTEGER PRIMARY KEY, x TEXT);' }]);
  } catch (e) { threw = true; msg = e.message; }
  ok('已执行文件被改动 -> 抛错', threw && /被改动/.test(msg), msg.slice(0, 80));
}

// —— 4. 失败必须整文件回滚 ——
{
  const db = fresh();
  let threw = false, msg = '';
  try {
    migrate(db, [{
      name: '001_bad.sql',
      sql: 'CREATE TABLE half(id INTEGER); INSERT INTO nope VALUES (1);',  // 第二句必失败
    }]);
  } catch (e) { threw = true; msg = e.message; }
  ok('失败 -> 抛错', threw && /已回滚/.test(msg), msg.slice(0, 80));
  const tables = db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='half'").all();
  ok('回滚后没有半截表 half', tables.length === 0, JSON.stringify(tables));
  const rec = db.prepare("SELECT count(*) AS n FROM _migrations").get();
  ok('回滚后 _migrations 没有记录', Number(rec.n) === 0, JSON.stringify(rec));
}

// —— 5. 数字前缀排序（010 在 002 之后）——
{
  const db = fresh();
  const r = migrate(db, [
    { name: '010_late.sql', sql: 'CREATE TABLE b(x INTEGER);' },
    { name: '002_early.sql', sql: 'CREATE TABLE a(x INTEGER);' },
  ]);
  ok('按数字前缀排序', r.applied.join(',') === '002_early.sql,010_late.sql', r.applied.join(','));
}

const failed = results.filter((r) => !r.ok).length;
for (const r of results) console.log('  ' + (r.ok ? 'PASS' : 'FAIL') + '  ' + r.name + (r.ok ? '' : '  —  ' + r.detail));
if (failed) { console.error('[migrate-test] ' + failed + ' 条未通过'); process.exit(1); }
console.log('[migrate-test] OK — ' + results.length + ' 条判据全部通过');
`;

const dir = mkdtempSync(join(tmpdir(), 'migrate-test-'));
const file = join(dir, 'run.mts');
try {
  writeFileSync(file, runner, 'utf8');
  const r = spawnSync(process.execPath, ['--no-warnings', file], { encoding: 'utf8', stdio: 'pipe' });
  process.stdout.write(r.stdout || '');
  process.stderr.write(r.stderr || '');
  process.exit(r.status ?? 1);
} finally {
  rmSync(dir, { recursive: true, force: true });
}
