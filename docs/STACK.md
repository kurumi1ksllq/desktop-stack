# 技术栈定稿 v5

> **v5（2026-12-15）改动**：视觉层由 desktop-stack 第二代纯 CSS 玻璃换成 **lens-ui（<https://github.com/kurumi1ksllq/lens-ui>，MIT）** —— 第二代那份 CSS 改编自 GPL-2.0 上游，是许可证硬伤；换掉后**本仓库整体从 GPL-2.0 改回 MIT**。折射改用 WebGL 实时采样（§2.2），组件映射与旧方案迁移见 [`LENS-UI.md`](LENS-UI.md)。
> **v4（2026-12-10）改动**：① 玻璃方案由 ui-kit 的 `feDisplacementMap` 改为纯 CSS（该方案已于 v5 被替换）；许可证当时随之改为 GPL-2.0，v5 已改回 MIT；
> ② 版本号全部联网核实，React Router 升 v8.5.4、补上 TypeScript 7.0.2；③ `migrate.ts` 补构建期内联（事务原本就有，v3 记载有误）；④ Electron 内实跑见 §7。

> 2026-12-07 实测：注册表版本 + 源码逐行核对 + 本地跑通。
> 标注约定：**已核实** = 读过源码/实测；**待办** = 代码现状缺这一步；**未验证** = 未在本环境确认。

---

## 0. 定案

| # | 结论 | 位置 |
|---|---|---|
| D1 | 本应用**没有远程 API**，全部数据在本地（`node:sqlite`） | §3 |
| D2 | **无代码签名证书，只做 Windows（x64），不接自动更新** | §7 |
| D3 | 玻璃面板：顶栏 1 + dock 1 + 卡片若干。**一个窗口只用一个 stage**——同页可见 stage 超过 **6** 个时，超出者会被 GPU 预算挤成降级效果（默认按离视口中心远近淘汰，可监听 `onBudget('denied', {limit, visible})`，或用 `eviction:'insertion'` 改先到先得） | §2.2 |

---

## 1. 核心架构

| 项 | 选型 |
|---|---|
| 桌面壳 | Electron 45.x（内置 Node 24.23），锁小版本，季度手动升（§7-⑤） |
| 构建 | Vite 8 + vite-plugin-electron 1.2.0；配置用 `build.rolldownOptions`（`rollupOptions` 已弃用） |
| 主进程 | Node + TS，不开 HTTP 服务 |
| 渲染 | React 19 + TS；**不开 React Compiler**（要挂 Babel，与 Vite 8 的 Oxc 冲突） |
| 进程通信 | IPC + preload + `packages/shared` 类型化契约 |
| 重计算 | worker_threads / utilityProcess；DB 独占一个 utilityProcess |
| 工程结构 | pnpm monorepo：`apps/desktop` + `packages/{ui,core,shared}` |

### 1.1 安全基线（契约层，不可省）

`BrowserWindow`：`contextIsolation: true` / `nodeIntegration: false` / `sandbox: true` / `webSecurity: true`，preload 用 `preload.cjs`。四条配套：

1. **CSP** 生产写死 `default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'`。`data:` 已**不再是玻璃必需**（第二代纯 CSS 用 `data:` 内联位移贴图，换成 lens 的 WebGL 画布后不再需要），但 favicon / 内联图标仍用它，保留。开发环境另放宽（Vite HMR 要 `ws:`）。
2. **导航拦截**：`will-navigate` 与 `setWindowOpenHandler` 一律 deny，外链走主进程 `shell.openExternal`。
3. **IPC 白名单 + 入参校验**：channel 在 `packages/shared` 登记，payload 过同一份 Zod schema（渲染端共用）。**未登记的 channel 直接抛错**。
4. **preload 只暴露函数**：禁止 `exposeInMainWorld('ipc', ipcRenderer)`。

## 2. UI

### 2.1 组件来源与边界

| 层 | 来源 | 负责 |
|---|---|---|
| 基础件 | shadcn/ui CLI（`shadcn@4.24.1`） | 结构、键盘、焦点、表单校验 |
| 视觉资产 | **lens-ui**（MIT，[GitHub 仓库](https://github.com/kurumi1ksllq/lens-ui)）：`@lens/css` / `@lens/react` 两套现成产物，`@lens/core` 是其中的源码包 | WebGL 实时折射、玻璃表面、弹性物理 |
| 高质感控件 | **`@lens/react`**（React）或 **`@lens/css`**（纯 CSS+JS，自包含、零依赖） | 18 个交互件（按钮/开关/滑杆/标签页/选择器…） |

- **装法**（不发 npm，从 GitHub 仓库取现成产物）：`git clone https://github.com/kurumi1ksllq/lens-ui.git`（与你的应用目录同级），然后 `pnpm add file:../lens-ui/dist/css`（纯 CSS+JS）或 `pnpm add file:../lens-ui/dist/react`（React，core 已内联，peer 只要 `react` / `react-dom`）。`@lens/core` 源码包（`tokens.css` / `components.css` / showcase 子入口）只在需要源码级引用时 `pnpm add file:../lens-ui/packages/core`。完整步骤与样式引入见 [`LENS-UI.md`](LENS-UI.md) §5.1–§5.2。
- **禁止**再引入 ui-kit 的 React 封装（`.theme-neutral` / `tokens.css`）—— ui-kit 已是 desktop-stack 的前身，旧包内容全部移除。
- lens 需要的基础行为（字体平滑、滚动条、reduced-motion）**用 shadcn 变量承载**；`--lg-*` 与 shadcn 的 `--radius`/`--border` **变量零撞名**。但**规则会撞**：`.lg-stage` 内部会接管 `button` / `input` / `[tabindex]` 的 `border`、字体与 `:focus` 环（含一条 `outline:none!important`），所以舞台不能放在 `body` 上、宿主内容也不要塞进舞台 —— 接管清单与豁免写法见 [`LENS-UI.md`](LENS-UI.md) §2.1。
- **分工原则**：shadcn 管结构和可访问性，lens 管材质和弹性手感。**lens 没有的件一律从 shadcn 拿**，不要自己写。完整映射见 [`LENS-UI.md`](LENS-UI.md)。

### 2.2 玻璃材质（lens-ui）

**结论：视觉层用 lens-ui（<https://github.com/kurumi1ksllq/lens-ui>，MIT）。它用 WebGL 画布做真实折射，不是 CSS 近似。**

**沿革**（这一段是历史，避免重复踩坑）：

本仓库试过三代方案，前两代都被实测否掉：

| 代 | 方案 | 结果 |
|---|---|---|
| 第一代 | SVG `feDisplacementMap` + `backdrop-filter: url(#f)` | ❌ 参数全部写入成功、`getComputedStyle` 能读到，但**实际渲染零弯折**，与纯 `blur()` 无法区分。四组参数变体（原始 / 超采样 / 默认 preserveAspectRatio / 手写 2×2 图）全部无效；对照组证明 Chromium 支持该属性，问题出在烘焙的位移贴图本身 |
| 第二代 | 纯 CSS（`blur()` + 父层 `contrast()` + 5 层 inset 阴影） | ⚠️ 能看，但**数学上零位移**——只是模糊边缘被对比度放大形成的明暗过渡。且**改编自 GPL-2.0 上游**，会让整个项目被传染 |
| **第三代（当前）** | **`@lens/core`：WebGL 采样 + 实时折射** | ✅ 真位移。Electron 45.7.0 实测 `gpu: "active"`、`webglReady: true`、0 错误 |

**为什么换到第三代**：不只是效果，**许可证是硬伤** —— 第二代那份 CSS 改编自
`gitee.com/greyd097/yzrt`（GPL-2.0），会把整个产品拖成 GPL-2.0。`@lens/core` 是 MIT。

**怎么接**（原生 HTML / `@lens/css`；React 版见 [LENS-UI.md](LENS-UI.md) §5.3）：先按 §2.1 的装法从 GitHub 仓库拿产物 —— 纯 CSS+JS 用 `pnpm add file:../lens-ui/dist/css`，React 用 `pnpm add file:../lens-ui/dist/react`（完整步骤见 [LENS-UI.md](LENS-UI.md) §5.1）。**不要把 `body` 当舞台** —— 舞台是独立背景层，宿主内容在它之上，只有 lens 控件进舞台（`pointer-events` 会继承，舞台内的控件要重新开启）：

```html
<div class="lg-stage" data-scene="aurora" data-lens-stage
     style="position:fixed;inset:0;z-index:0;pointer-events:none">
  <div style="pointer-events:auto">
    <button data-lens="button" data-label="Get started">Get started</button>
  </div>
</div>
<main style="position:relative;z-index:1"><!-- shadcn / Tailwind 内容，不进 .lg-stage --></main>
```

| 项 | 内容 |
|---|---|
| 引入 | 纯 CSS+JS：`@import "@lens/css/lens.css";`；React：`@import "@lens/react/styles.css";`（一份文件已含令牌 + 组件样式，放在 Tailwind 与 shadcn 变量之后）。源码级才用 `@import "@lens/core/tokens.css";` + `@import "@lens/core/components.css";`，需另装 `packages/core` 源码包 |
| 舞台 | 玻璃控件必须在 `.lg-stage` **里面**才有折射；放外面就是普通背景 |
| 舞台边界 | `.lg-stage` 会接管其子树的 `button`/`input`/`[tabindex]`：`border:0`、`font`、`:focus-visible` 环、指针模式下 `outline:none!important`。所以舞台只包 lens 控件，宿主内容放在舞台外；接管清单与豁免写法见 [`LENS-UI.md`](LENS-UI.md) §2.1 |
| 数量 | **一个窗口只用一个 stage**。一页超过 6 个 stage，超出者会被 GPU 预算挤成降级效果（按「可见面积 − 0.01×距视口中心距离」排序，可监听 `onBudget('denied', {limit, visible})`，或用 `eviction:'insertion'` 改先到先得） |
| 降级 | 无 WebGL 时自动退成 `blur(9.76px)` + 半透明白底，不会白屏 |
| 依赖 | 零框架。`@lens/css` 给原生 HTML（自包含、零依赖）；`@lens/react` 给 React（core 已内联进产物，peer 只要 `react` / `react-dom`） |

**许可证**：

- `@lens/core` / `@lens/css` / `@lens/react` 都是 **MIT**（lens-ui 仓库：<https://github.com/kurumi1ksllq/lens-ui>）。
- 删除第二代纯 CSS 玻璃后，**本仓库整体也从 GPL-2.0 改回 MIT**（传染源消失）。
- 沿革与已移除的第三方代码见 [`THIRD-PARTY-NOTICES.md`](../THIRD-PARTY-NOTICES.md)。

> 组件分工、18 个控件的映射表、从旧方案迁移的对照、以及旧自检 30 条规则的去向，见 **[LENS-UI.md](LENS-UI.md)**。

### 2.3 样式

- Tailwind CSS v4（4.3.5），CSS 变量配置，无 `tailwind.config.ts`。
- monorepo 必做：应用 CSS 里 `@source "../../packages/ui/src";`。
- 引入顺序固定：**Tailwind → shadcn 变量 → lens 样式（`@import "@lens/css/lens.css";` 纯 CSS+JS，或 `@import "@lens/react/styles.css";` React）**。
  `--lg-*` 与 shadcn 的 `--radius` / `--border` 零撞名（已逐行核过），所以**变量层面顺序无所谓**；这条顺序真正的意义是：lens 样式里有元素级规则（源码在 `packages/core/components.css`，`.lg-stage button{border:0}` 等，见 [LENS-UI.md](LENS-UI.md) §2.1），同特异性时后写者胜，因此 lens 放最后、宿主豁免规则放 lens 之后才稳定。**「顺序无关」不等于「不互相覆盖」**：`.lg-stage button`（0,1,1）会压过 Tailwind 的 `.border`（0,1,0），顺序救不了。
  细节见 **[LENS-UI.md](LENS-UI.md)** §5.2。

### 2.4 路由 / 状态 / 表单

| 用途 | 选型 | 约束 |
|---|---|---|
| 路由 | React Router **v8.5.4** Data Mode | 必须 `createHashRouter`（生产走 `file://`）。v8 的 `createHashRouter` / `RouterProvider` / `useNavigate` / `NavLink` 均已实测存在 |
| 本地数据 | TanStack Query v5（**仅作 IPC 缓存层**） | 见下 |
| 客户端状态 | Zustand v5 | 只放 UI 状态 |
| 表单 | React Hook Form + Zod | 一份 schema 兼做校验与类型，与 §1.1 IPC 共用 |
| 图标 | Lucide | — |
| HTTP | **不装** | 无远程 API；将来需要再加 `ky` |
| i18n | 暂不引入 | 文案先集中一个文件 |

**TanStack Query 的定位（定死）**：保留是因为 loading / error / 重试 / 失效这套状态机不值得重写。所有 query **`staleTime` 一律 0**；缓存失效走**主进程推送**（DB 子进程写完 → IPC 广播 `invalidate:<key>` → 渲染端 `invalidateQueries`），**不靠轮询也不靠时间**。"保存后要等一会才变"的根因是漏了推送，调大 `staleTime` 是错的。将来真加远程 API：远程 query 用 `staleTime: 60_000`，`queryKey` 用 `['remote', …]` / `['local', …]` 前缀隔开，且**先写进契约层**再决定主进程代理还是渲染端直连。`ky` / `MSW` 暂不装。

**Zustand 提醒**：v5 底层是 `useSyncExternalStore`，**必须用 selector**（`useStore(s => s.x)`），取整个 store 会在并发渲染下 tearing。

---

## 3. 数据层

| 项 | 选型 | 说明 |
|---|---|---|
| 数据库 | `node:sqlite`（Node 内建） | Node 22.13+ 免 flag；Electron 45 内置 Node 24.23 |
| 运行位置 | 独立 **utilityProcess** | 同步 API 放主进程会冻界面；handle 不能跨进程，所以整个 DB 进子进程，主进程只转发 |
| 查询构建 | Drizzle ORM **`sqlite-proxy`** 驱动（0.45.4） | 不能用 `node-sqlite`，理由见 §3.3；1.0 beta 别跟 |
| 迁移 | `db/migrate.ts`（本仓库 `db/`） | **可用**：判重 + checksum + 每步事务，构建期内联；8 条判据实测通过，见 §3.3② |
| 小配置 | electron-store | 窗口位置、最近文件；业务数据一律进 SQLite |
| 日志 | electron-log | **仅主进程 import**，preload 不能引 |

### 3.1 启动顺序

```
主进程起 → 读 electron-store（窗口位置） → 拉起 DB utilityProcess
        → 就绪信号（最迟 5s） → 开主窗口
        → 超时或崩溃超阈值 → 降级模式开窗口（只读 / 顶部横幅）
```

1. **超时兜底**：5s 没就绪照样开窗口进降级模式。不能因为一个 DB 问题连窗口都打不开。
2. **崩溃重启阈值**：5 分钟内最多自动重启 3 次；超过就停，弹一次对话框给"导出日志 / 重试 / 退出"。不要无限重启把问题掩盖成"时好时坏"。
3. **重启必重跑迁移**：runner 要幂等（`_migrations` 判重 + 每文件单独事务，失败回滚）。现状只做了判重没做事务，见 §3.3②。

### 3.2 同步 API 的边界

DB 进子进程只解决**主进程**不冻；**utilityProcess 内部查询是一条条串行的**，一个大查询会堵住后面所有请求（表现：窗口能拖，界面卡住）。约定：

- 单次结果集上限 1000 行，超限分页。
- 每请求打时间戳，超 2 秒的慢查询记 `electron-log` warn。
- 对外只暴露 `db:query / db:exec / db:tx`，**不暴露原始 `DatabaseSync`**。

### 3.3 用现成代码（本仓库 `db/`）

#### ① `db.ts` —— Drizzle 桥接

`drizzle-orm/sqlite-proxy` + `node:sqlite` 的 `StatementSync`。用 `sqlite-proxy` 而不是 `node-sqlite`，因为 Drizzle **0.45 稳定版没有 `node-sqlite` 导出**（只有 1.0 beta 有）。137 行。

三个一错就查不出数据的点（注释里已写明）：

1. `stmt.setReturnArrays(true)` —— `mapResultRow` 按**数组位置**取值，返回对象会全是空对象。
2. `get` 返回**单行数组**而不是 `[row]` —— `mapGetResult` 把 `rows` 本身当那一行。
3. **参数必须转换** —— `node:sqlite` 只接 `null / number / bigint / string / Uint8Array`；`undefined`、boolean、Date 直接传会抛错。

固化项：WAL（桌面必开）、`foreign_keys = ON`、`synchronous = NORMAL`、`busy_timeout = 5000`、64 条语句缓存。

落位 `packages/core/src/db/index.ts`。

#### ② `migrate.ts` —— 迁移器（2026-12-10 已补全）

> **更正**：v3 原表写「全文无 BEGIN/COMMIT/ROLLBACK」，**这一条是错的** —— 重新逐行核对，
> 2026-12-07 那一版第 61-73 行已经有每步事务。真正缺的只有「运行时读盘」这一条。两件事本轮一起做实：

| 能力 | 现状 |
|---|---|
| checksum 防篡改 | ✅ `sha256` 前 16 位，不一致即抛错并打印两边值 |
| 判重 / 幂等 | ✅ 判重表 `_migrations`，只跳过已成功记录的文件 |
| 每步事务 | ✅ `BEGIN IMMEDIATE` → 执行 SQL → 写 `_migrations` → `COMMIT`；失败 `ROLLBACK` 后抛带文件名的原始错误。**SQL 与记录在同一条事务里**，不留「表建了但没登记」的半截状态 |
| 运行时读盘 | ✅ **已去掉**。签名改成 `migrate(sqlite, list: Migration[])`，迁移内容由构建期生成 |
| 排序 | ✅ 按文件名数字前缀（001 < 002 < 010），不依赖 locale |

**构建期内联**（落位 `packages/core/src/db/`（代码见本仓库 `db/`））：

```
migrations/001_init.sql          ← 手写
      ↓  node scripts/gen-migrations.mjs
migrations.generated.ts          ← 生成物，进 git，不要手改
      ↓  构建时打进 bundle
migrate(sqlite, MIGRATIONS)      ← 运行时零磁盘 IO
```

`gen-migrations.mjs --check` 供 CI：目录内容与生成物不一致就红，不留手工同步。

**已实测**（`migrate.test.mjs`，真实 `node:sqlite`，8 条判据全过）：
首次全部 applied / 再次全部 skipped / 改内容抛错 / 失败整文件回滚（无半截表、`_migrations` 无记录）/ 数字前缀排序。
生成器另测：生成 → `--check` 绿 → 改 `.sql` → `--check` 红 → 重新生成 → 绿；生成物能被 `tsc --noEmit`（TS 7.0.2）吃下。

#### ③ 拷贝注意

- 两份代码带完整注释，**不要重写去注释版**；`migrate.ts` 顶部"替代 sqlite-up"的说明保留。
- `db.ts` 的 PRAGMA 顺序有意义（WAL 在最前），别重排。
- **"跑通"结论未复跑**：定稿里的"Node 26 + drizzle-orm 0.45.4 全场景通过"是拷入前作者的记录，本轮只核对了文件内容。Node 26 与 Electron 内置的 Node 24.23 是**两个运行时**，§7-① 探针必须在 Electron 内真跑。
- 给驱动层留 adapter 接缝：`sqlite-proxy` 的回调本来不绑驱动，换成 `better-sqlite3` 约 15 行，§7-① 失败时无需重写数据层。

---

## 4. 动效

| 场景 | 做法 |
|---|---|
| 常规界面过渡 | **CSS + Tailwind**，150–250ms |
| 拖拽、手势、共享元素过渡、布局动画 | `motion` 15.x（按需引入） |

### 4.1 为什么默认不装 motion

上一版说"ui-kit 预设依赖 motion"——**这是错的**（已核实）：`presets.ts` 的 `SPRING_*` 是纯数据对象；`spring.ts` 的 `springValue()` 是自己用 `requestAnimationFrame` 写的解析解弹簧，**不 import motion**。不装 motion，这些数字照样能抄进 CSS 变量或自有 hook。

真正需要 motion 的只有三件：共享元素过渡（`layoutId`）、布局动画（`layout`）、手势中断续接（`springValue()` 能做数值，但接不到 DOM 布局）。**motion 是"布局 / 共享元素 / 手势"的专用工具，不是动效总开关。** 默认不装，第一次真出现共享元素过渡时再加，加时锁 React 主版本，并在 Electron 升级时一起验证。

UI Moments 官方 README 给了同一判断："零新增依赖……不用为了一套动效引入 framer-motion（约 40KB）"。

### 4.2 直接可用的参数（纯数据）

| 名称 | 参数 | 用在哪 | 落地 |
|---|---|---|---|
| SPRING_STANDARD | `bounce: 0, duration: 0.42` | 大多数位移 | CSS `--dur-base` + `--ease-out` |
| SPRING_SNAPPY | `bounce: 0.1, duration: 0.28` | 按钮、图标 | CSS `--dur-fast` + `--ease-spring` |
| SPRING_BOUNCY | `bounce: 0.22, duration: 0.42` | 手势结束、卡片抛出 | 自有 `springValue()` 或 motion |
| SPRING_LAYOUT | `stiffness: 480, damping: 38, mass: 0.6` | 共享元素（tab 下划线等） | **必须 motion** |
| TAP_FEEDBACK | `scale: 0.96` | 按下反馈 | CSS `:active { transform: scale(.97) }`——**统一取 0.97**（与 ui-moments 同源，`tokens.css:69-71` 已在用） |
| FADE_UP | 300ms, `cubic-bezier(0.16, 1, 0.3, 1)` | 入场 | CSS `@keyframes` |

### 4.3 不采用

GSAP（翻转要收费 Flip 插件、授权非纯 MIT）、React Spring（与 motion 重叠、曲线更陡）、Anime.js（v5 与 v3 教程不兼容、社区薄）。

### 4.4 UI Moments（MIT，作者观默 Guanmo，必须署名）

不是 npm 包，是"按需搬运"的素材库，**零新增依赖**。

| 文件 | 落位 | 内容 |
|---|---|---|
| `interaction.ts`（250 行） | `packages/core/src/motion/interaction.ts` | `rubberBand`、`springValue`、`vibrateOnTouch`、`bindDrag`。**与 ui-kit `core/motion/*` 是同一份代码**（ui-kit 注明"移植自 UI Moments"）→ **只拷这一份**，ui-kit 的 `core/motion/` 不拷 |
| `tokens.css`（107 行） | `packages/ui/src/styles/moments.css` | Tailwind v4 `@theme` 令牌 + 按下/焦点/reduced-motion。用 `--color-*` / `--shadow-moments` 命名，**与 shadcn 的 `--primary`/`--radius`/`--border` 撞名面为 0**（逐行核对），可与 §2.1 的"禁止照抄 ui-kit tokens.css"并存 |

搬运规则：`document.querySelector` → `useRef`；全局 `let` → `useState`；`.style.transform =` → `springValue` 的 `paint` 回调写 ref；`data-theme="dark"` → `.dark`。**`role="switch"` + `aria-checked` 必须保留**。每份搬运文件顶部加 `// Adapted from UI Moments (MIT) — github.com/guanmo-ai/ui-moments / Original author: 观默 (Guanmo)`，并登记到 `packages/ui/THIRD-PARTY-NOTICES.md`。第一批只搬 3 个控件。

---

## 5. 开发体验

| 项 | 选型 |
|---|---|
| 环境变量 | Zod + dotenv 手写 `env.ts` |
| 错误转发 | preload 自定义 IPC → 主进程写 electron-log（preload 不引 electron-log） |
| 组件工作台 | Ladle 5（`@ladle/react` 5.1.1；npm 上的 `ladle` 是无关同名包）。玻璃 story 用 lens 自己的件写（`@lens/react` 的组件，或 `@lens/css` + `data-lens="*"` 属性）；上游 `Glass.stories.tsx` 已随 ui-kit 删除，没有可复用的 story |
| 包体积 | 暂不引；需要时 `rollup-plugin-visualizer ^7` |

---

## 6. 测试与质量

| 项 | 选型 | 说明 |
|---|---|---|
| 单元/集成 | Vitest | 主质量门 |
| 组件 | RTL + user-event + jest-dom | — |
| Mock | 类型化 IPC mock（先用）+ MSW（有远程 API 再加） | 二者职责不同 |
| E2E | Playwright（Electron） | 官方标 experimental，只写 1–2 条冒烟，CI 要 xvfb |
| Lint/格式化 | `@biomejs/biome` **2.6.10**（精确锁；注意 `biome` 是无关同名包，0.3.3） | CI 用 `biome ci` |
| 类型检查 | **TypeScript 7.0.2**，`tsc --noEmit` | **不可省**：Biome 的类型感知只有 typescript-eslint 的约 75%，且没有 `no-literal-string`。已实测 `tsc --noEmit` 通过 React 19 + Router 8 + Drizzle 0.45.4 + Zod 4 |
| Git Hooks | Lefthook | pre-commit：Biome + tsc；**pre-push：`vitest run --changed`** |
| 打包 | electron-builder 26.x | Windows NSIS；**不接 electron-updater** |

三条补充：

1. **pre-push 跑改动测试**：只跑 pre-commit 不跑测试，结果是契约破坏了没人知道。`vitest run --changed` 通常 2–10 秒。
2. **CI 全量 + 两条断言**：`biome ci` / `tsc --noEmit` / `vitest run` / `playwright test`（xvfb），外加 ① `pnpm why @kurumi1ksllq/ui-kit` 为空；② 打包产物能启动并通过 §7-③ 四项。
3. **签名**：没有证书。照常出安装包，SmartScreen 提示"未知发布者"，用户点"仍要运行"是可接受代价（§7-④）。CI 每次都出 `--dir` 产物并跑一次启动，别等发版才发现打包链路没跑通。

**版本已核实（2026-12-10，`npm view` 批量拉取）**：electron **45.7.0** / vite **8.4.2** / vite-plugin-electron **1.2.0** / react **19.3.1** / motion **15.0.2** / drizzle-orm **0.45.4** / shadcn **4.24.1** / tailwindcss **4.3.5** / @ladle/react **5.1.1** / @biomejs/biome **2.6.10** / react-router **8.5.4** / typescript **7.0.2** / electron-builder **26.18.0** / zod **4.6.7** / zustand **5.1.0** / @tanstack/react-query **5.108.7** / vitest **5.1.2** / @playwright/test **1.65.2** / better-sqlite3 **13.2.0**。开工仍需 `pnpm view` 复核一次（上游随时可能发新版）。

---

## 7. 验证清单（开工第一天）

### ① 数据库能不能用（**已实测通过**）

> **版本口径**：本文档里的实测记录写的是**当时跑出来的版本**，不是现在的选型锁定版本。
> 两者不同是正常的，不要为了「看起来一致」去改实测记录里的数字 —— 那会伪造证据。
> 选型锁定版本只看 §6 末尾「版本已核实」那一行。
>
> **2026-12-10 实测通过**：当时为 Electron 45.3.3，主进程内 `require('node:sqlite')` 建表/插入/查询全部走通，
> `{ ok: true, detail: { v: "ok" } }`。运行时是 **Node 24.22.3 / Chrome 156.0.8078.100** ——
> 印证了 §3.3③ 的判断：开发机 Node 与 Electron 内置 Node **确实是两个运行时**，不能拿开发机跑通当结论。
> 下面这段探针建议在你的开发机上复跑一次（Electron GUI 起不来的排查见 §7-②）。

```js
// electron scripts/probe-sqlite.cjs —— 必须在 Electron 内跑，不能用普通 Node 进程代替
const { app } = require('electron')
app.whenReady().then(() => {
  try {
    const { DatabaseSync } = require('node:sqlite')
    const db = new DatabaseSync(':memory:')
    db.exec('CREATE TABLE t(v TEXT)')
    db.prepare('INSERT INTO t VALUES (?)').run('ok')
    console.log('[probe] node:sqlite OK', db.prepare('SELECT v FROM t').get())
  } catch (e) { console.log('[probe] FAIL', e.message) }
  app.quit()
})
```

期望 `node:sqlite OK { v: 'ok' }`。**不过就换 better-sqlite3**（代价：asarUnpack + 每平台原生编译 + `pnpm approve-builds` 放行构建脚本）。必须从终端启动才能看到 `console.log`（GUI 拉起时 stdout 会丢），打包后的验证一律走 ③。

### ② lens 玻璃能不能渲染（**已实测通过**）

> **2026-12-15 实测通过**（Electron 45.7.0 / Chrome 156.0.8078.129 / Node 24.23.0 / Windows x64；版本口径见 §7-①）：
>
> 用指南 §1.1 的安全基线（`contextIsolation:true` / `nodeIntegration:false` /
> `sandbox:true` / `webSecurity:true`）从 `file://` 加载 `dist/css/demo.html`：
>
> ```json
> {
>   "buttons": 1, "switches": 1, "sliders": 1, "placeholders": 0,
>   "canvases": 1,
>   "gpu": "active",          // WebGL 在跑
>   "webglReady": true,       // 舞台拿到了 webgl-ready 类
>   "errors": []              // 零 console 错误
> }
> ```
>
> **`file://` 下的 ES module 在 Electron 里能加载**（这点与普通 Chrome 不同 ——
> Chrome 浏览器会以 CORS 拦掉 `file://` 的模块脚本，Electron 不拦）。
> 严格 CSP `script-src 'self'` 下同样通过。**不需要额外的 IIFE/经典脚本产物。**
>
> **踩坑记录**：Electron GUI 起不来的常见真因之一是默认 profile 坏了
> （`%APPDATA%\Electron`）。症状：`app.whenReady()` 之前 `0xC0000005`，多次偏移完全相同。
> 解法：`--user-data-dir=<新目录>`。
> 本次另遇到一个不同真因：**进程沙箱在本机受限时会崩 `0x80000003`**，
> 加 `--no-sandbox` 才起得来（注意这与 `webPreferences.sandbox: true` 是两回事，
> 后者仍应开启）。排查时先分辨是哪一种。

铺一张有明暗变化的背景，放一个 `.lg-stage` 和若干 lens 控件。**看不到边缘弯折 = WebGL 没起来**。排查顺序：

1. **`<canvas class="lg-canvas">` 在不在**——没有 canvas 说明 `createGlassSystem` 没跑（检查是否 import 了入口并调了 `mount`）；
2. **`canvas.dataset.gpuState` 是不是 `active`**——取值只有 `active` / `idle` / `suspended` / `restoring`（**没有 `fallback`**）。`suspended` 是被 GPU 预算挤掉或 context 丢失、`restoring` 是 context 正在恢复；**`idle` 有两种成因**：没有 WebGL（此时 `.lg-stage` 同时带 `fallback` 类），或被预算挤掉（此时 `.lg-stage` 不带 `fallback`，`onBudget` 会收到 `denied`）；
3. **`.lg-stage` 有没有 `webgl-ready` 类**——有才是真渲染，没有是 CSS 降级；
4. **场景有明暗变化吗**——`data-scene="aurora"` 等预设提供背景；纯色底上折射看不出来；
5. **控件在 stage 里面吗**——放 stage 外面没有折射，只是普通背景。

> 快速自检（在 DevTools Console 里贴）：
>
> ```js
> const c = document.querySelector('canvas.lg-canvas');
> ({ canvas: !!c, gpu: c?.dataset.gpuState, ready: document.querySelector('.lg-stage')?.classList.contains('webgl-ready') })
> // 期望 { canvas: true, gpu: "active", ready: true }
> ```

### ③ 打包后能不能启动

```bash
pnpm build && electron-builder --dir
```

确认四件事：

1. 不白屏（资源路径、`createHashRouter`）；
2. `node:sqlite` 可用；
3. 玻璃折射生效；
4. **跑一次迁移**：走 §3.3② 的内联方案（`MIGRATIONS` 编译进 bundle，打包后不存在"读磁盘 .sql"），验证 `userData` 下建出 db、表建成、`_migrations` 有记录、**再启动一次不重复执行**。

> 开发能跑、装完不能跑是 Electron 最常见的坑，第 4 项专门验证这条。

### ④ 签名与安装

| 项 | 做法 | 代价 |
|---|---|---|
| 平台 | **仅 Windows（x64）** | macOS 不签名跑不起 hardened runtime，不做 |
| 安装包 | electron-builder NSIS | SmartScreen 首启提示"未知发布者" |
| 自动更新 | **不接 electron-updater** | 发新版走重新下载安装包覆盖 |
| CI 验收 | 每次出 `--dir` 并跑一次启动（§7-③） | 防住打包链路悄悄坏掉 |

> 将来拿到 EV 证书再补：签名 + electron-updater + 差分更新，届时本节重写。

### ⑤ Electron 升级自检（每季度）

`pnpm run selfcheck` 是**应用侧**要自己搭的聚合命令（①③ + `pnpm why` 断言 + Playwright 冒烟 +（若已装 motion）motion/React 兼容性），本仓库没有这个 script（`package.json` 只有 `test:db` / `selftest:release` / `selftest:cleanup` / `release-check` / `check:ps` / `test`），CI 也不跑它。升级以季度例行为主；**Chromium 高危安全公告可破例只升 patch**。

---

## 8. 已知问题与未验证项

**已核实（按此执行，不用再查）**

| # | 事实 | 依据 | 处理 |
|---|---|---|---|
| ~~V2~~ | ~~`render()` 在水合前跳过、`attachLiquidGlass()` 只同步调一次~~ | ✅ **已失效**：`refraction.ts` / `use-glass.ts` 随 ui-kit 路线一起删除（§2.2）。现在 canvas 由 `createGlassSystem` 在调用时同步创建，不存在"水合前后两套 DOM 竞争"这一步 | 无 |
| ~~V3~~ | ~~`config` 只在挂载时读一次~~ | ✅ **已失效**：ui-kit 的 `config` 概念随包删除；lens 的材质/场景走 `setMaterial()` / `setScene()`，改完即时生效 | 无 |
| ~~V4~~ | ~~ui-kit `tokens.css` 与 shadcn 撞名~~ | ✅ **已规避**：lens 的变量一律 `--lg-*`（`--lg-color-*` / `--lg-radius-*` / `--lg-space-*` / `--lg-surface-*` …），与 shadcn 的 `--radius`/`--border` 零撞名（§2.2） | 无 |
| ~~V5~~ | ~~`presets.ts` 0.96 与 `tokens.css` 0.97 不一致~~ | ✅ **已失效**：`presets.ts` 随 ui-kit 删除；按下反馈统一取 **0.97**（§4.2） | 无 |
| ~~V8~~ | ~~`migrate.ts` 全文无事务~~ | ✅ **记载有误 + 已补全**：事务原本就有（见 §3.3② 更正），本轮补的是构建期内联；8 条判据实测通过 | 无 |
| V9 | 协议名 `openai-completions` 拼写正确（不是 `openai-compatible`） | 上游枚举核对 | 照抄即可 |

**未验证 / 待开工确认**

| # | 未确认的事 | 风险 | 怎么验 |
|---|---|---|---|
| ~~V1~~ | ~~`.lg` 自带背景可能挡住折射~~ | ✅ **已失效**：折射由 `canvas.lg-canvas`（`position:absolute; inset:0; z-index:-1`）承担，`.lg-stage` 只是它的定位父级，没有"自带背景挡住折射"这一层 | 无 |
| ~~V6~~ | ~~db.ts 全场景未复跑~~ | ✅ **已实测（2026-12-10，当时为 Electron 45.3.3）**：`node:sqlite` 建表/插入/查询全通，内置 Node 是 **24.22.3**。`db.ts` 的 Drizzle 桥接本身仍建议复跑一次 | 无（`node:sqlite` 这一层已排除） |
| ~~V7~~ | ~~版本号真实性~~ | ✅ **已核实（2026-12-10）**：全部版本在 npm 上存在，TS 7.0.2 的 `tsc --noEmit` 通过真实组合；详见 §6 | ~~开工先 `pnpm view`~~ |
| ~~V10~~ | ~~玻璃折射观感未见真机复核~~ | ✅ **已复核渲染链路**：Electron 45.7.0 里 `gpu:"active"` / `webgl-ready` / 0 console 错误（§7-② 有完整实测数据）；观感结论见 §2.2 沿革表 | 无 |

---

## 9. 会咬人的点

1. **`transition: all` 别写**——阴影、边框全部重算，卡且脏。用 `transition-property` 列出来。
2. **Tailwind v4 + monorepo**——UI 包 class 不自动扫，必须 `@source`。
3. **本地查询缓存别设 60s**——用户会以为保存失败。`staleTime` 恒 0，失效靠主进程推送（§2.4）。
4. **SQLite 同步 API**——进子进程只解决主进程不冻；子进程内部仍串行，要限结果集 + 记慢查询（§3.2）。
5. **迁移别在运行时读 `.sql`**——打进 asar 会断，用构建期内联的 `migrations.generated.ts`（§3.3②）。事务 `db/migrate.ts` 已经内置（每步一个，失败整文件回滚，见 §8-V8），不要在外面再包一层 `BEGIN`——SQLite 嵌套 `BEGIN` 会直接报错。
6. **Playwright 别当主质量门**——Electron 支持是 experimental。
7. **Biome 不等于类型检查**——`tsc` 不能省。
8. **玻璃别堆数量**——同页可见 stage 超过 **6** 个时，超出者会被 GPU 预算挤成降级效果（默认按「可见面积 − 距视口中心距离」淘汰；要改顺序用 `eviction:'insertion'` 先到先得，或传自定义比较器）。要更多玻璃就加大 stage 面积、把控件放进去，别加 stage 数量。
9. **窗口 resize 不要自己补偿**——lens 运行时（`@lens/core`，已内联进 `@lens/css` / `@lens/react` 产物）内部已经用 `ResizeObserver`（观察 stage）+ `window.resize` 监听自己重算画布（`devicePixelRatio` 上限 1.75）。外面再加防抖、手动改 canvas 尺寸只会和它打架。掉帧先减 stage 数量。
10. **DB 起不来也要开窗口**——5s 超时进降级模式（§3.1）。
11. **玻璃可能静默不生效**——先查 `canvas.lg-canvas` 在不在、`canvas.dataset.gpuState` 是不是 `active`：`gpuState` 只有 `active`/`idle`/`suspended`/`restoring`（**没有 `fallback`**）；`idle` 且 stage 带 `fallback` 类 = 没有 WebGL，`idle` 但不带 `fallback` 类 = 被预算挤掉（配合 `onBudget` 确认）。别先怀疑 CSS（§7-② 有排查顺序）。
12. **Electron 起了就崩（`0xC0000005`）先换 `--user-data-dir`**——实测：默认 profile（`%APPDATA%\Electron`）坏了会让 Electron 在 `whenReady()` 之前恒定崩溃，6 次偏移完全相同。换一个新目录立刻正常。别先怀疑版本、沙箱或编码（§7-②）。

---

*v3（2026-12-07）相对 v2 的改动：数据层改用本仓库 `db/` 的实测代码（Drizzle 驱动 `node-sqlite` → `sqlite-proxy`）；ui-kit 从 GitHub 依赖改为拷入仓库并补全许可证链条；签名策略落地为"仅 Windows、不自动更新"；补安全基线、DB 降级启动与超时、TanStack Query 定位、motion 引入理由、Electron 季度自检。*

*排版整理（同日）：全文重构，长叙述改表格、重复叙述合并，478 行 → 375 行，章节编号保持不变（§0–§9），以便既有引用不失效。*
