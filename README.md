# 液态玻璃 · 桌面技术栈

**这是一个 Windows 桌面应用的技术选型仓库：一套定死的选型 + 一份能照着施工的图 + 可直接拷的玻璃样式与校验工具。**

> 所有结论都在真实环境里跑过并留下证据：版本号 `npm view` 实际拉取；`node:sqlite` 与玻璃渲染在 Electron 45.x 内实测；每个"坑"都附了排查记录。

---

## 从哪开始

| 你想做的 | 看这里 |
|---|---|
| 决定技术栈 | ↓ 下面的「选型总表」 |
| 照着施工 | **[`docs/STACK.md`](docs/STACK.md)** —— 完整施工图（架构 / 安全基线 / UI / 数据层 / 动效 / 测试 / 开工验证清单） |
| 用液态玻璃 | **[`docs/GLASS.md`](docs/GLASS.md)** + 直接拷 `styles/liquid-glass.css` |
| 用数据层代码 | **[`db/`](db/)** —— Drizzle + `node:sqlite` 桥接、迁移器、生成器 |
| 知道会踩什么坑 | [STACK.md §9](docs/STACK.md#9-会咬人的点) + [GLASS.md 的七个坑](docs/GLASS.md#5-七个会咬人的坑) |

---

## 选型总表

全部版本 2026-12-10 用 `npm view` 核实；`tsc --noEmit` 在真实组合上通过。

### 骨架

| 层 | 选型 | 版本 | 备注 |
|---|---|---|---|
| 桌面壳 | Electron | **45.7.0** | 锁小版本，季度手动升；内置 Node 24.x |
| 构建 | Vite + vite-plugin-electron | **8.4.2** / **1.2.0** | `build.rolldownOptions`（`rollupOptions` 已弃用） |
| 语言 | TypeScript | **7.0.2** | `tsc --noEmit` 不可省 |
| 渲染 | React | **19.3.1** | **不开 React Compiler**（要挂 Babel，与 Vite 8 的 Oxc 冲突） |
| 路由 | React Router | **8.5.4** | Data Mode，必须 `createHashRouter`（生产走 `file://`） |
| 工程结构 | pnpm monorepo | — | `apps/desktop` + `packages/{ui,core,shared}` |
| 进程通信 | IPC + preload + 类型化契约 | — | Zod 同一份 schema 兼做校验与类型 |

### 样式与数据

| 层 | 选型 | 版本 | 备注 |
|---|---|---|---|
| 样式 | Tailwind CSS | **4.3.5** | CSS 变量配置，无 `tailwind.config.ts` |
| 组件 | shadcn/ui CLI | **4.24.1** | 结构、键盘、焦点、表单校验 |
| 玻璃 | **本仓库 `styles/liquid-glass.css`** | — | 纯 CSS、零依赖、零 JS；见 `docs/GLASS.md` |
| 数据库 | `node:sqlite`（Node 内建） | — | 跑在独立 utilityProcess |
| 查询 | Drizzle ORM `sqlite-proxy` | **0.45.4** | 不能用 `node-sqlite` 导出（0.45 没有） |
| 校验 | Zod | **4.6.7** | |
| 客户端状态 | Zustand | **5.1.0** | 必须用 selector（v5 是 `useSyncExternalStore`） |
| 服务端状态 | TanStack Query | **5.108.7** | 只当 IPC 缓存层，`staleTime` 恒 0 |
| 表单 | React Hook Form | **7.93.0** | |

### 质量与打包

| 层 | 选型 | 版本 | 备注 |
|---|---|---|---|
| 单元/集成 | Vitest | **5.1.2** | 主质量门 |
| 组件 | RTL + user-event | **16.3.3** | |
| E2E | Playwright | **1.65.2** | Electron 官方标 experimental，只写 1–2 条冒烟 |
| Lint | `@biomejs/biome` | **2.6.10** | 注意 `biome` 是无关同名包 |
| 打包 | electron-builder | **26.18.0** | 仅 Windows x64，**不接自动更新** |
| 组件工作台 | `@ladle/react` | **5.1.1** | npm 上的 `ladle` 是无关同名包 |
| 动效 | CSS + Tailwind（默认） | — | `motion` **默认不装**，见 [STACK.md §4](docs/STACK.md#4-动效) |

---

## 开工前必须先做的三件事

1. **`pnpm view` 复核一遍版本号** —— 上表是 2026-12-10 的快照，上游随时发新版。
2. **验 `node:sqlite`** —— 必须在 Electron 内跑，不能用普通 Node 代替（[STACK.md §7-①](docs/STACK.md#-数据库能不能用已实测通过)）。
3. **验玻璃渲染** —— 看不到边缘弯折就是没生效（[STACK.md §7-②](docs/STACK.md#-液态玻璃能不能渲染已实测通过)）。

---

## 许可证

**GPL-2.0**。完整许可见 `LICENSE`。

玻璃样式改写自 [gitee.com/greyd097/yzrt](https://gitee.com/greyd097/yzrt) 的「纯 CSS 液态玻璃」，
**上游是 GPL-2.0**（不是 MIT），所以本仓库整体也是 GPL-2.0 —— 衍生作品不能改用更宽松的许可证。
把这份样式抄进你的产品，意味着你的产品也要 GPL-2.0；要闭源就得换方案或自己重写。
版权行与逐条改动说明见 `THIRD-PARTY-NOTICES.md`。

---

## 仓库结构

```
desktop-stack/
├── docs/
│   ├── STACK.md              ← 施工图：架构 / 安全 / UI / 数据 / 动效 / 测试 / 验证
│   ├── GLASS.md              ← 液态玻璃：原理 / 参数 / 七个坑 / 无障碍
│   └── release.md            ← 发布流程
├── styles/
│   └── liquid-glass.css      ← 核心：可直接抄的玻璃样式（单文件）
├── db/
│   ├── db.ts                 ← Drizzle + node:sqlite 桥接
│   ├── migrate.ts            ← 迁移器（每步事务，构建期内联）
│   ├── gen-migrations.mjs    ← 把 .sql 生成成 .ts
│   └── migrate.test.mjs      ← 8 条判据
├── examples/
│   └── glass-demo.html       ← 4 个预设的参考页
├── preview/                  ← 实测截图
├── scripts/                  ← 校验工具（verify / check-render / pack-check …）
└── .github/workflows/        ← CI
```

**没有 `src/`、没有 `dist/`、没有构建步骤、没有运行时依赖。** 这里给的是选型与可拷的部件，不是一个脚手架 ——
按 `docs/STACK.md` 的目录结构自己搭，把 `styles/` 与 `db/` 拿过去即可。
