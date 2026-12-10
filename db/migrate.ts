import { DatabaseSync } from 'node:sqlite';
import { createHash } from 'node:crypto';

/**
 * 极简 SQLite 迁移器（构建期内联版）
 * 替代 @ku6epxboctuk/sqlite-up —— 零依赖、可读、可改
 *
 * 与「运行时读磁盘」版本的区别：
 *   迁移内容在构建期由 scripts/gen-migrations.mjs 生成成 migrations.generated.ts，
 *   打包进 bundle。运行时不再 readdirSync / readFileSync ——
 *   打进 asar 之后读磁盘会断，这是桌面应用最常见的「开发能跑、装完不能跑」。
 *
 * 约定：
 *   migrations/
 *     001_init.sql
 *     002_add_progress.sql
 *   文件名按字典序执行，必须带数字前缀。
 *
 * 特性：
 *  - 每步一个事务，失败回滚（整个文件要么全成、要么全不成）
 *  - 记录 checksum，检测已执行文件被改动
 *  - 幂等：重复运行不会重复执行
 *  - 不碰磁盘：迁移内容全部来自入参
 */

export interface Migration {
  name: string;
  sql: string;
}

export interface MigrateResult {
  applied: string[];
  skipped: string[];
}

const CHECKSUM_LEN = 16;

export const checksumOf = (sql: string): string =>
  createHash('sha256').update(sql).digest('hex').slice(0, CHECKSUM_LEN);

/** 按文件名数字前缀排序（001 < 002 < 010），不依赖 locale */
function byNumberPrefix(a: Migration, b: Migration): number {
  const num = (n: string) => Number.parseInt(n, 10);
  const na = num(a.name);
  const nb = num(b.name);
  if (Number.isFinite(na) && Number.isFinite(nb) && na !== nb) return na - nb;
  return a.name < b.name ? -1 : a.name > b.name ? 1 : 0;
}

/**
 * 执行迁移。
 *
 * @param sqlite  已打开的 DatabaseSync
 * @param list    迁移清单（构建期生成，见 migrations.generated.ts）
 */
export function migrate(sqlite: DatabaseSync, list: Migration[]): MigrateResult {
  sqlite.exec(`
    CREATE TABLE IF NOT EXISTS _migrations (
      name       TEXT PRIMARY KEY,
      checksum   TEXT NOT NULL,
      applied_at INTEGER NOT NULL
    )
  `);

  if (list.length === 0) return { applied: [], skipped: [] };

  const existing = new Map<string, string>();
  for (const row of sqlite
    .prepare('SELECT name, checksum FROM _migrations')
    .all() as { name: string; checksum: string }[]) {
    existing.set(row.name, row.checksum);
  }

  const applied: string[] = [];
  const skipped: string[] = [];

  for (const m of [...list].sort(byNumberPrefix)) {
    const checksum = checksumOf(m.sql);
    const prev = existing.get(m.name);

    if (prev !== undefined) {
      if (prev !== checksum) {
        throw new Error(
          `[migrate] ${m.name} 已执行过，但内容被改动了。\n` +
            `  已记录: ${prev}\n  当前:   ${checksum}\n` +
            '  已执行的迁移不应该修改。请新建一个迁移文件。',
        );
      }
      skipped.push(m.name);
      continue;
    }

    // 每步单独事务：SQL 与 _migrations 记录一起提交/一起回滚。
    // 不能把 INSERT 放在事务外 —— 那样中途失败会留下「表已建但没登记」的半截状态，
    // 下次启动会重跑同一个文件并撞上 "table already exists"。
    sqlite.exec('BEGIN IMMEDIATE');
    try {
      sqlite.exec(m.sql);
      sqlite
        .prepare('INSERT INTO _migrations (name, checksum, applied_at) VALUES (?, ?, ?)')
        .run(m.name, checksum, Date.now());
      sqlite.exec('COMMIT');
      applied.push(m.name);
    } catch (err) {
      try {
        sqlite.exec('ROLLBACK');
      } catch {
        // 回滚本身失败（例如连接已断）时不掩盖原始错误
      }
      const e = err as Error;
      throw new Error(`[migrate] 执行 ${m.name} 失败，已回滚: ${e.message}`);
    }
  }

  return { applied, skipped };
}
