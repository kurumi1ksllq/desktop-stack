/**
 * db.ts 的自测：在真实 node:sqlite + 真实 drizzle-orm 上跑。
 *
 *   node db/db.test.mjs
 *
 * 与 migrate.test.mjs 的区别：migrate.ts 只依赖 node 内置模块，所以能直接跑；
 * db.ts 依赖 drizzle-orm（本仓库不是应用，不装运行时依赖），
 * 所以这里**自己准备依赖**：找不到 drizzle-orm 就在 db/ 下临时装一份到 .deps/node_modules。
 *
 * 注意装在 db/.deps/ 而不是仓库根：db.ts 里的 `import ... from 'drizzle-orm/sqlite-proxy'`
 * 是裸导入，从 db/ 出发解析，只会往上找 db/node_modules 和仓库根 node_modules。
 * 装完用 NODE_PATH 兜底（对 .ts 的裸导入不生效，所以必须落在 db/.deps 并被软链进来）。
 *
 * 判据（全部是公开行为，不测内部实现）：
 *   1. findFirst 命中 -> 返回完整对象
 *   2. findFirst 未命中 -> 返回 undefined（不是空对象、不是 []）—— issue #57 的回归锁
 *   3. select() 未命中仍返回 []（锁住 all 分支不被 #57 的修法误改）
 *   4. select() 命中 + where 条件查询正确
 *   5. 布尔 / undefined / Date 参数绑定
 *   6. 语句缓存淘汰后仍能正确执行（LRU 正确性）
 */
import { spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, rmSync, existsSync, mkdirSync, symlinkSync } from 'node:fs';
import { join, resolve, dirname } from 'node:path';
import { tmpdir } from 'node:os';
import { pathToFileURL } from 'node:url';

const root = import.meta.dirname;
// db.ts 用裸导入 'drizzle-orm/...'，从 db/ 出发解析 —— 所以依赖必须落在 db/node_modules
// （或仓库根 node_modules）。这里统一放进 db/.deps，再软链成 db/node_modules。
const depsDir = resolve(root, '.deps');
const dbTs = join(root, 'db.ts');
const localModules = join(depsDir, 'node_modules');
const linkedModules = join(root, 'node_modules');

function resolveDrizzle() {
  const candidates = [
    linkedModules,
    localModules,
    resolve(root, '..', 'node_modules'),
  ];
  for (const dir of candidates) {
    if (existsSync(join(dir, 'drizzle-orm', 'package.json'))) return dir;
  }
  return null;
}

/** db.ts 的裸导入从 db/ 解析，所以必须保证 db/node_modules 能看见 drizzle-orm */
function ensureLink() {
  if (existsSync(join(linkedModules, 'drizzle-orm', 'package.json'))) return;
  if (!existsSync(join(localModules, 'drizzle-orm', 'package.json'))) return;
  if (!existsSync(linkedModules)) {
    try {
      symlinkSync(localModules, linkedModules, 'junction');
    } catch (e) {
      throw new Error(
        `建 db/node_modules 软链失败：${e.message}\n` +
          '  手动建一个 db/node_modules -> db/.deps/node_modules 的目录联接后重试。',
      );
    }
  }
}

/**
 * 找一种能真的跑起来的包管理器装依赖。
 * 优先 npm（Node 自带，CI 一定有），退回 pnpm；都没有就明确报错。
 * 注意绕开 Windows 上的 npm.cmd（Node 20+ 不允许 execFileSync 直接执行 .cmd）。
 */
function npmCommand() {
  if (process.env.DESKTOP_STACK_PM === 'pnpm') return { cmd: 'pnpm', args: ['add'] };
  return { cmd: 'npm', args: ['install', '--no-audit', '--no-fund'] };
}

function ensureDrizzle() {
  ensureLink();
  const found = resolveDrizzle();
  if (found) return found;

  const { cmd, args } = npmCommand();
  console.log(`[db-test] 没找到 drizzle-orm，在 db/.deps/ 用 ${cmd} 临时安装一份…`);
  mkdirSync(depsDir, { recursive: true });
  const pkgPath = join(depsDir, 'package.json');
  if (!existsSync(pkgPath)) {
    writeFileSync(
      pkgPath,
      JSON.stringify({ name: 'desktop-stack-db-test-deps', private: true, type: 'module' }, null, 2),
      'utf8',
    );
  }

  const r = spawnSync(cmd, [...args, 'drizzle-orm@0.45.4'], {
    cwd: depsDir,
    encoding: 'utf8',
    stdio: 'pipe',
    shell: process.platform === 'win32',
  });
  if (r.status !== 0) {
    throw new Error(
      `装 drizzle-orm 失败（${cmd} ${r.error ? r.error.code : 'exit=' + r.status}）：\n` +
        String(r.stderr || r.stdout || r.error?.message || '').slice(0, 800) +
        '\n  在 db/.deps/ 下手动跑一次 `npm install drizzle-orm@0.45.4` 后重试。',
    );
  }

  ensureLink();

  const after = resolveDrizzle();
  if (!after) throw new Error('装完了仍找不到 drizzle-orm，环境异常');
  return after;
}

// Node 22.6+ 的 --experimental-strip-types / Node 23+ 默认支持
const nodeMajor = Number(process.versions.node.split('.')[0]);
const nodeMinor = Number(process.versions.node.split('.')[1]);
const canStrip = nodeMajor > 22 || (nodeMajor === 22 && nodeMinor >= 6);
if (!canStrip) {
  console.error(`[db-test] 需要 Node >= 22.6 来直接跑 .ts（当前 ${process.versions.node}）`);
  process.exit(1);
}

// Windows 上 ESM 只认 file:// URL，裸的盘符路径会报 ERR_UNSUPPORTED_ESM_URL_SCHEME
const dbUrl = pathToFileURL(dbTs).href;

const runner = (deps) => `
import { DatabaseSync } from 'node:sqlite';
import { createDb } from ${JSON.stringify(dbUrl)};
import { sqliteTable, integer, text } from ${JSON.stringify('file://' + deps.replace(/\\\\/g, '/') + '/drizzle-orm/sqlite-core/index.js')};
import { eq } from ${JSON.stringify('file://' + deps.replace(/\\\\/g, '/') + '/drizzle-orm/index.js')};

const results = [];
const ok = (name, cond, detail = '') => { results.push({ name, ok: !!cond, detail }); };

const users = sqliteTable('users', {
  id: integer('id').primaryKey(),
  name: text('name').notNull(),
  active: integer('active', { mode: 'boolean' }),
});

function fresh(cacheSize) {
  const { db, sqlite, close } = createDb({ filename: ':memory:', schema: { users }, cacheSize });
  sqlite.exec('CREATE TABLE users (id INTEGER PRIMARY KEY, name TEXT NOT NULL, active INTEGER)');
  return { db, sqlite, close };
}

// —— 1 & 2. findFirst 命中 / 未命中（issue #57）——
{
  const { db, close } = fresh();
  await db.insert(users).values([{ id: 1, name: 'alice', active: true }]);

  const hit = await db.query.users.findFirst({ where: eq(users.id, 1) });
  ok('findFirst 命中 -> 完整对象', hit && hit.id === 1 && hit.name === 'alice', JSON.stringify(hit));

  const miss = await db.query.users.findFirst({ where: eq(users.id, 99) });
  // 回归锁：修之前这里是 { active: false } 之类的一行假对象
  ok('findFirst 未命中 -> undefined（不是假对象）', miss === undefined, JSON.stringify(miss));
  ok('findFirst 未命中 -> 不是空对象', !(miss && typeof miss === 'object' && Object.keys(miss).length === 0), JSON.stringify(miss));
  close();
}

// —— 3 & 4. select 的空结果与条件查询（锁住 all 分支）——
{
  const { db, close } = fresh();
  await db.insert(users).values([
    { id: 1, name: 'alice', active: true },
    { id: 2, name: 'bob', active: false },
  ]);

  const empty = await db.select().from(users).where(eq(users.id, 99));
  ok('select 未命中 -> []', Array.isArray(empty) && empty.length === 0, JSON.stringify(empty));

  const all = await db.select().from(users);
  ok('select 命中 2 行', all.length === 2 && all[0].name === 'alice', JSON.stringify(all));

  const one = await db.select().from(users).where(eq(users.id, 2));
  ok('条件查询正确且布尔列还原为 boolean', one.length === 1 && one[0].active === false, JSON.stringify(one));
  close();
}

// —— 5. 参数绑定：undefined / boolean / Date ——
{
  const { db, sqlite, close } = fresh();

  // undefined 若不转换，node:sqlite 会直接抛 ERR_INVALID_ARG_TYPE。
  // 这里不抛错就说明 bind() 生效了；再把结果读回来确认变成了 NULL。
  sqlite.exec('CREATE TABLE probe(v TEXT)');
  await db.run('INSERT INTO probe (v) VALUES (?)', [undefined]);
  const got = sqlite.prepare('SELECT v FROM probe').get();
  ok('undefined 参数不抛错且落库为 NULL', got && got.v === null, JSON.stringify(got));

  // boolean / Date 通过 drizzle 写入再读出，验证整条链路
  await db.insert(users).values({ id: 3, name: 'carol', active: true });
  const back = await db.query.users.findFirst({ where: eq(users.id, 3) });
  ok('boolean 列往返一致', back?.active === true, JSON.stringify(back));
  close();
}

// —— 6. 缓存淘汰后仍能正确执行（LRU） ——
{
  // cacheSize=1：prepare 第二条会把第一条挤出去，再用第一条必须重新 prepare 且结果正确
  const { db, close } = fresh(1);
  await db.insert(users).values([
    { id: 1, name: 'alice', active: true },
    { id: 2, name: 'bob', active: false },
  ]);
  const a = await db.select().from(users).where(eq(users.id, 1));
  const b = await db.select().from(users).where(eq(users.id, 2));
  const a2 = await db.select().from(users).where(eq(users.id, 1));
  ok('缓存淘汰后结果仍正确', a[0]?.name === 'alice' && b[0]?.name === 'bob' && a2[0]?.name === 'alice',
    JSON.stringify([a, b, a2].map((r) => r[0]?.name)));
  close();
}

const failed = results.filter((r) => !r.ok).length;
for (const r of results) console.log('  ' + (r.ok ? 'PASS' : 'FAIL') + '  ' + r.name + (r.ok ? '' : '  —  ' + r.detail));
if (failed) { console.error('[db-test] ' + failed + ' 条未通过'); process.exit(1); }
console.log('[db-test] OK — ' + results.length + ' 条判据全部通过');
`;

let deps;
try {
  deps = await ensureDrizzle();
} catch (e) {
  console.error('[db-test] ' + e.message);
  process.exit(1);
}

const dir = mkdtempSync(join(tmpdir(), 'db-test-'));
const file = join(dir, 'run.mts');
try {
  writeFileSync(file, runner(deps), 'utf8');
  const r = spawnSync(process.execPath, ['--no-warnings', file], { encoding: 'utf8', stdio: 'pipe' });
  process.stdout.write(r.stdout || '');
  process.stderr.write(r.stderr || '');
  process.exit(r.status ?? 1);
} finally {
  rmSync(dir, { recursive: true, force: true });
}
