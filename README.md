# 桌面技术栈 · 选型与施工图

**这是一个 Windows 桌面应用的技术选型仓库：一套定死的版本组合 + 一份能照着施工的图 + 数据层可拷代码 + 校验工具。**

> 所有结论都在真实环境里跑过并留下证据：版本号 `npm view` 实际拉取；`node:sqlite` 在 Electron 45.x 内实测；每个"坑"都附了排查记录。

---

## 从哪开始

| 你想做的 | 看这里 |
|---|---|
| 决定技术栈 | ↓ 下面的「选型总表」 |
| 照着施工 | **[`docs/STACK.md`](docs/STACK.md)** —— 完整施工图（架构 / 安全基线 / UI / 数据层 / 动效 / 测试 / 开工验证清单） |
| 做界面（玻璃 + 控件） | **[`docs/LENS-UI.md`](docs/LENS-UI.md)** —— lens-ui（[GitHub 仓库](https://github.com/kurumi1ksllq/lens-ui)）两套现成产物（纯 CSS+JS / React）的装法与引入、与 shadcn/ui 的分工、组件映射、迁移对照；装法直接看 §5.1 |
| 用数据层代码 | **[`db/`](db/)** —— Drizzle + `node:sqlite` 桥接、迁移器、生成器 |
| 知道会踩什么坑 | [STACK.md §9](docs/STACK.md#9-会咬人的点) |

---

## 选型总表

全部版本 2026-12-10 用 `npm view` 核实；`tsc --noEmit` 在真实组合上通过。

### 骨架

| 层 | 选型 | 版本 | 备注 |
|---|---|---|---|
| 桌面壳 | Electron | **45.7.0** | 锁小版本，季度手动升；内置 Node 24.x，Chromium 156 |
| 构建 | Vite + vite-plugin-electron | **8.4.2** / **1.2.0** | `build.rolldownOptions`（`rollupOptions` 已弃用） |
| 语言 | TypeScript | **7.0.2** | `tsc --noEmit` 不可省 |
| 渲染 | React | **19.3.1** | **不开 React Compiler**（要挂 Babel，与 Vite 8 的 Oxc 冲突） |
| 路由 | React Router | **8.5.4** | Data Mode，必须 `createHashRouter`（生产走 `file://`） |
| 工程结构 | pnpm monorepo | — | `apps/desktop` + `packages/{ui,core,shared}` |
| 进程通信 | IPC + preload + 类型化契约 | — | Zod 同一份 schema 兼做校验与类型 |

### 样式与数据

| 层 | 选型 | 版本 | 备注 |
|---|---|---|---|
| 样式引擎 | Tailwind CSS | **4.3.5** | CSS 变量配置，无 `tailwind.config.ts` |
| 基础组件 | shadcn/ui CLI | **4.24.1** | 结构、键盘、焦点、表单校验；**补齐 lens 没有的件** |
| 玻璃与控件 | **lens-ui：`@lens/css` / `@lens/react`（MIT）** | [GitHub 仓库](https://github.com/kurumi1ksllq/lens-ui)（不发 npm，`dist/` 自带两套现成产物） | WebGL 实时折射 + 18 个控件；React 版 core 已内联、peer 只要 `react` / `react-dom`，纯 CSS+JS 版自包含、零依赖；见 [`LENS-UI.md`](docs/LENS-UI.md) §5.1 |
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
3. **验 lens 玻璃渲染** —— 看不到边缘弯折就是 WebGL 没起来（[STACK.md §7-②](docs/STACK.md#-lens-玻璃能不能渲染已实测通过)）。

---

## 许可证

**MIT**。完整许可见 [`LICENSE`](LICENSE)。

旧版这里是 GPL-2.0，因为曾经包含改编自上游 GPL-2.0 的纯 CSS 玻璃样式。
那份文件已整体删除、视觉层换成 MIT 的 lens-ui（<https://github.com/kurumi1ksllq/lens-ui>），传染源消失，本仓库改回 MIT。
沿革与已移除的第三方代码见 [`THIRD-PARTY-NOTICES.md`](THIRD-PARTY-NOTICES.md)。

---

## 仓库结构

```
desktop-stack/
├── docs/
│   ├── STACK.md              ← 施工图：架构 / 安全 / UI / 数据 / 动效 / 测试 / 验证
│   ├── LENS-UI.md            ← lens-ui × shadcn/ui 分工、组件映射、迁移对照
│   └── release.md            ← 发布流程
├── db/
│   ├── db.ts                 ← Drizzle + node:sqlite 桥接
│   ├── db.test.mjs           ← 9 条判据（跑在真实 drizzle-orm 上）
│   ├── migrate.ts            ← 迁移器（每步事务，构建期内联）
│   ├── gen-migrations.mjs    ← 把 .sql 生成成 .ts
│   └── migrate.test.mjs      ← 8 条判据
├── scripts/                  ← 发布校验工具
└── .github/workflows/        ← CI
```

**没有 `src/`、没有 `dist/`、没有构建步骤。** 这里给的是选型与可拷的部件，不是一个脚手架 ——
按 `docs/STACK.md` 的目录结构自己搭，把 `db/` 拿过去、UI 按 `docs/LENS-UI.md` 接。
