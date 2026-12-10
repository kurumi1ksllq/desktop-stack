/**
 * SQLite 数据层：node:sqlite → drizzle-orm/sqlite-proxy 桥接
 *
 * 已在本机实测通过（Node 26 + drizzle-orm 0.45.4）：
 *   建表 / 插入 / 全量查询 / 条件查询 / 排序 + limit / update /
 *   聚合 count+avg / 复合条件 / 事务 / 删除 / 类型绑定 / 空结果 /
 *   文件持久化 / WAL
 *
 * 为什么用 proxy 而不是 better-sqlite3：
 *   - Drizzle 0.45 稳定版没有 node-sqlite 原生驱动（只有 1.0 beta/rc 有）
 *   - better-sqlite3 是原生模块，Electron 打包要 electron-rebuild，还涉及 ABI
 *   - node:sqlite 是 Node 内置，零编译，Electron 里只需确认可用
 *
 * 放到 packages/core/src/db/index.ts
 */

import { DatabaseSync, type StatementSync } from 'node:sqlite';
import { drizzle } from 'drizzle-orm/sqlite-proxy';
import type { SQLiteTable } from 'drizzle-orm/sqlite-core';

/* ============================================================
 * 关键实现细节（这三条错了就查不出数据）
 * ============================================================ */

// ① node:sqlite 的 StatementSync.setReturnArrays(true)
//    drizzle 内部的 mapResultRow 是按「数组位置」取值的，
//    如果返回对象 {id:1,name:'x'}，它会取到 undefined，查询结果全是空对象。
//    开这个开关后 .all()/.get() 直接返回 [1,'x']，顺序与 SELECT 一致。

// ② get 必须返回「单行数组」，不是 [row]
//    drizzle 的 mapGetResult 里是 `const row = rows`，
//    它把 rows 本身当成那一行。返回 [row] 会多套一层。

// ③ 参数必须转换
//    node:sqlite 只接受 null / number / bigint / string / Uint8Array。
//    undefined、boolean、Date 直接传会抛错。

type ProxyMethod = 'run' | 'all' | 'values' | 'get';

export interface CreateDbOptions<TSchema extends Record<string, unknown>> {
  /** 数据库文件路径；':memory:' 用于测试 */
  filename: string;
  /** schema，传给 drizzle 以启用关系查询 */
  schema: TSchema;
  /** 语句缓存条数，默认 64 */
  cacheSize?: number;
  /** 是否开 WAL，默认 true */
  wal?: boolean;
}

export function createDb<TSchema extends Record<string, unknown>>(
  opts: CreateDbOptions<TSchema>,
) {
  const sqlite = new DatabaseSync(opts.filename);

  // WAL：读写并发不互锁。桌面应用必开。
  if (opts.wal !== false) sqlite.exec('PRAGMA journal_mode = WAL');
  // 外键约束默认是关的，必须显式打开，否则外键等于摆设。
  sqlite.exec('PRAGMA foreign_keys = ON');
  // NORMAL：崩溃安全性够用，比 FULL 快很多。
  sqlite.exec('PRAGMA synchronous = NORMAL');
  // 忙等 5 秒再报 SQLITE_BUSY，避免瞬时并发直接失败。
  sqlite.exec('PRAGMA busy_timeout = 5000');

  /* ---------------- 语句缓存（LRU） ----------------
   * 命中时必须先 delete 再 set：Map 保持插入顺序，不刷新位置的话
   * 容量满时淘汰的是「最早插入」的而不是「最久未用」的 —— 那是 FIFO，
   * 会把正在被复用的热语句踢掉（issue #56）。
   */
  const cache = new Map<string, StatementSync>();
  const cacheSize = opts.cacheSize ?? 64;

  function prepare(sql: string): StatementSync {
    const hit = cache.get(sql);
    if (hit) {
      cache.delete(sql);      // 先摘下来
      cache.set(sql, hit);    // 再放回队尾 = 最近使用
      return hit;
    }

    const stmt = sqlite.prepare(sql);
    stmt.setReturnArrays(true); // ① 见文件头说明

    if (cache.size >= cacheSize) {
      const oldest = cache.keys().next().value;
      if (oldest !== undefined) cache.delete(oldest);
    }
    cache.set(sql, stmt);
    return stmt;
  }

  /* ---------------- 参数转换 ---------------- */
  type Bind = null | number | bigint | string | Uint8Array;

  function bind(params: unknown[]): Bind[] {
    return params.map((p): Bind => {
      if (p === undefined) return null;
      if (typeof p === 'boolean') return p ? 1 : 0;
      if (p instanceof Date) return p.getTime();
      return p as Bind;
    });
  }

  /* ---------------- proxy 回调 ---------------- */
  const callback = async (
    sql: string,
    params: unknown[],
    method: ProxyMethod,
  ): Promise<{ rows: unknown }> => {
    const stmt = prepare(sql);
    const bound = bind(params);

    switch (method) {
      case 'run':
        stmt.run(...bound);
        return { rows: [] };

      case 'get': {
        const row = stmt.get(...bound);
        // ② 单行数组，不是 [row]。
        //    查不到行时 node:sqlite 的 get() 返回 undefined —— 必须原样传 undefined，
        //    不能退化成 []：drizzle 会把 rows 本身当成那一行来映射，
        //    空数组会变成一行「字段全 undefined」的假对象，
        //    findFirst() 于是对「查无此记录」返回 { id: undefined, ... } 而不是 undefined（issue #57）。
        return { rows: row === undefined ? undefined : row };
      }

      case 'all':
      case 'values':
        return { rows: stmt.all(...bound) };

      default:
        throw new Error(`[db] 未知 proxy method: ${String(method)}`);
    }
  };

  const db = drizzle(callback, { schema: opts.schema });

  return {
    db,
    /** 底层连接：迁移、备份、需要裸 SQL 时用 */
    sqlite,
    close() {
      cache.clear();
      sqlite.close();
    },
  };
}

export type Db = ReturnType<typeof createDb<Record<string, SQLiteTable>>>['db'];
