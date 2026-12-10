/**
 * 把 migrations/ 目录里的 .sql 内联成一份 TS 模块，供构建期打包。
 *
 *   node scripts/gen-migrations.mjs            # 生成
 *   node scripts/gen-migrations.mjs --check    # 只校验：目录与生成物是否一致（CI 用）
 *
 * 为什么要内联：桌面应用打包后迁移文件在 asar 里，运行时 readdirSync/readFileSync
 * 会断。生成物进 git，CI 断言「目录内容 == 生成物」，不留手工同步。
 *
 * 落位建议：packages/core/src/db/migrations.generated.ts
 */
import { readdirSync, readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import { join, resolve, dirname } from 'node:path';
import { createHash } from 'node:crypto';

const argv = process.argv.slice(2);
const arg = (name, fallback) => {
  const i = argv.indexOf(`--${name}`);
  return i >= 0 ? argv[i + 1] : fallback;
};

const root = resolve(arg('root', join(import.meta.dirname, '..')));
const migrationsDir = resolve(root, arg('dir', 'migrations'));
const outFile = resolve(root, arg('out', 'src/db/migrations.generated.ts'));
const checkOnly = argv.includes('--check');

/** 拼进模板字符串前，把反引号和 ${ 转义掉，否则生成的 TS 会语法错误 */
const escapeTemplate = (sql) => sql.replace(/\\/g, '\\\\').replace(/`/g, '\\`').replace(/\$\{/g, '\\${');

export function buildList(dir) {
  if (!existsSync(dir)) {
    throw new Error(`迁移目录不存在：${dir}`);
  }
  const files = readdirSync(dir)
    .filter((f) => f.endsWith('.sql'))
    .sort((a, b) => {
      const num = (n) => Number.parseInt(n, 10);
      const na = num(a), nb = num(b);
      if (Number.isFinite(na) && Number.isFinite(nb) && na !== nb) return na - nb;
      return a < b ? -1 : a > b ? 1 : 0;
    });

  return files.map((name) => {
    const sql = readFileSync(join(dir, name), 'utf8');
    // 统一成 LF：CRLF 入库会让 checksum 在不同平台算出来不一样
    const normalized = sql.replace(/\r\n/g, '\n');
    return {
      name,
      sql: normalized,
      checksum: createHash('sha256').update(normalized).digest('hex').slice(0, 16),
    };
  });
}

function render(list) {
  const items = list
    .map((m) => `  {\n    name: ${JSON.stringify(m.name)},\n    sql: \`${escapeTemplate(m.sql)}\`,\n  },`)
    .join('\n');
  return `// 由 scripts/gen-migrations.mjs 生成 —— 不要手改。
// 源目录：migrations/ ；改动 .sql 之后重新生成，CI 会校验两者一致。

import type { Migration } from './migrate';

export const MIGRATIONS: Migration[] = [
${items}
];
`;
}

const list = buildList(migrationsDir);
const content = render(list);

if (checkOnly) {
  if (!existsSync(outFile)) {
    console.error(`[migrations] 生成物不存在：${outFile}`);
    process.exit(1);
  }
  const current = readFileSync(outFile, 'utf8');
  if (current !== content) {
    console.error('[migrations] 目录内容与生成物不一致：');
    console.error(`  源目录：${migrationsDir}（${list.length} 个文件）`);
    console.error(`  生成物：${outFile}`);
    console.error('  重新跑 node scripts/gen-migrations.mjs 并提交生成物。');
    process.exit(1);
  }
  console.log(`[migrations] OK — ${list.length} 个迁移与生成物一致`);
  process.exit(0);
}

// 输出目录可能还不存在（新项目里 src/db/ 通常没有）——先建再写，否则直接 ENOENT（issue #59）
mkdirSync(dirname(outFile), { recursive: true });
writeFileSync(outFile, content, 'utf8');

console.log(`[migrations] 已生成 ${outFile}`);
for (const m of list) console.log(`  ${m.name}  ${m.checksum}`);
