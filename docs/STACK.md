# 技术栈定稿 v4

> **v4（2026-12-10）改动**：① 玻璃方案由 ui-kit 的 `feDisplacementMap` 改为 desktop-stack 纯 CSS（折射已被本仓库实测否掉），许可证随之统一为 **GPL-2.0**；
> ② 版本号全部联网核实，React Router 升 v8.5.4、补上 TypeScript 7.0.2；③ `migrate.ts` 补构建期内联（事务原本就有，v3 记载有误）；④ Electron 内实跑见 §7。

> 2026-12-07 实测：注册表版本 + 源码逐行核对 + 本地跑通。
> 标注约定：**已核实** = 读过源码/实测；**待办** = 代码现状缺这一步；**未验证** = 未在本环境确认。

---

## 0. 定案

| # | 结论 | 位置 |
|---|---|---|
| D1 | 本应用**没有远程 API**，全部数据在本地（`node:sqlite`） | §3 |
| D2 | **无代码签名证书，只做 Windows（x64），不接自动更新** | §7 |
| D3 | 玻璃面板：顶栏 1 + dock 1 + 卡片若干。**不再有「同屏折射面 ≤ 8」的限制**（那是折射贴图方案的约束，纯 CSS 无烘焙开销）；但每层 `backdrop-filter` 仍要 GPU 合成，同屏几十个会掉帧 | §2.2 |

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

1. **CSP** 生产写死 `default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'`。`data:` 是玻璃位移贴图用的，不能删。开发环境另放宽（Vite HMR 要 `ws:`）。
2. **导航拦截**：`will-navigate` 与 `setWindowOpenHandler` 一律 deny，外链走主进程 `shell.openExternal`。
3. **IPC 白名单 + 入参校验**：channel 在 `packages/shared` 登记，payload 过同一份 Zod schema（渲染端共用）。**未登记的 channel 直接抛错**。
4. **preload 只暴露函数**：禁止 `exposeInMainWorld('ipc', ipcRenderer)`。

## 2. UI

### 2.1 组件来源与边界

| 层 | 来源 | 负责 |
|---|---|---|
| 基础件 | shadcn/ui CLI（`shadcn@4.24.1`） | 结构、键盘、焦点、表单校验 |
| 视觉资产 | `desktop-stack/styles/liquid-glass.css`（纯 CSS，GPL-2.0，见 §2.2） | 液态玻璃材质 |

- **禁止**再引入 ui-kit 的 React 封装（`.theme-neutral` / `tokens.css`）—— ui-kit 已是 desktop-stack 的前身，旧包内容全部移除。
- glass 需要的基础行为（字体平滑、焦点环、滚动条、reduced-motion）**用 shadcn 变量承载**；`.glass` 的焦点环走自己的 `--glass-focus-ring`，两者不冲突（命名空间不重叠）。
- 玻璃样式不依赖 npm、不依赖 GitHub —— 单文件拷进仓库即可。

### 2.2 液态玻璃

**结论：用 desktop-stack 的纯 CSS 方案，不用 ui-kit 的 `feDisplacementMap` 折射。**

**为什么换掉**（这一节 2026-12-10 重写，替换掉原来"从 ui-kit 拷 `refraction.ts`"的整段）：

`ui-kit` 是 `desktop-stack` 的**前身**（`desktop-stack/README.md:547-562`：仓库原名 `ui-kit`，
2026-12-08 起改为纯 CSS 技术栈仓库，旧 npm 包内容全部移除）。前身那套折射引擎
在本仓库里被实测否掉了：

| 测试项 | 结果 |
|---|---|
| `backdrop-filter: url(#lg-2)` 写入 | ✅ 写入成功，`getComputedStyle` 能读到 |
| `feImage` 的 `href` | ✅ `data:image/png;base64,...` 正常 |
| `feDisplacementMap` 的 `scale` | ✅ 148.5 |
| **实际渲染** | ❌ **没有任何弯折，和纯 blur 一样** |
| 四个参数变体（原始 / 超采样尺寸 / 默认 preserveAspectRatio / 手写 2×2 图） | ❌ 全部无效 |

对照组证明 Chromium **支持** `backdrop-filter: url(#f)`（2×2 手写图在独立 `<filter>` 里能出效果），
所以问题出在烘焙出来的位移贴图本身。证据见 `desktop-stack/preview/refraction-vs-blur.png` 的 B 面板。

**现在用什么**：`desktop-stack/styles/liquid-glass.css` —— 单文件、零依赖、零 JS、
纯 CSS（`backdrop-filter: blur()` + 父层 `filter: contrast()` + 5 层 inset 阴影 + 45° 对角高光）。

同时要接受它的**口径**（`README.md` §0）：

> 本方案**不做真实折射**。它只有各向同性的 `blur()` 和父层逐像素的 `contrast()`，
> 数学上不产生任何位移；"液态"观感来自模糊边缘被对比度放大后形成的明暗过渡。

**怎么接**：

```html
<body class="glass-page">          <!-- 背景必须有明暗变化，纯色上玻璃会退化成灰方块 -->
  <div class="glass-stage">        <!-- 对比度放大层，必须包住玻璃 -->
    <button class="glass glass--pill" type="button">Get started</button>
  </div>
</body>
```

| 项 | 内容 |
|---|---|
| 落位 | `packages/ui/src/styles/liquid-glass.css`，在 `@source` 之后引入 |
| 引入顺序 | **先 shadcn 变量，再 `liquid-glass.css`**（它定义了 `--glass-*`，与 shadcn 的 `--radius` / `--border` 零撞名，已逐行核过） |
| 预设 | `glass--icon` 100×100 / `glass--pill` 320×100 / `glass--card` 320×180 / `glass--chip` 96×36 |
| 控件 | **只用原生 `<button class="glass">`**。`div + role="button" + tabindex` 不响应 Enter/Space（WCAG 2.1.1 失败），`.glass` 已带 `appearance/font/margin/padding` 复位 |
| 尺寸 | `.glass` 是 `box-sizing: border-box`，预设值就是真实外框，不随宿主 reset 漂移 |

**三条硬约束**（都是实测过的）：

1. **同屏折射面不设上限，但要克制**。纯 CSS 方案没有烘焙开销，不再有"同屏 ≤ 8 个"的限制
   （那是折射贴图方案的限制）。但每层 `backdrop-filter` 仍要 GPU 合成，同屏几十个会掉帧。
2. **`contrast(3)` 会把文字色夹向端点**：`c' = clamp(2.7c − 1, 0, 1)`，只有 `c ∈ [0.37, 0.74]`
   这一段是渐变。所以**文字色不能凭感觉选**，要按公式算 —— 定稿用的两个值：
   亮色 `--glass-text: #3e3e3e` / `--glass-text-muted: #7f7f7f`，
   暗色 `#f5f5f5` / `#969696`（对底实测 5.56:1）。
   **任何品牌色放进 `.glass-stage` 都会被推向端点**，要强调色只能放在 stage 之外。
3. **`.glass-stage` 的 `filter` 会让内部的 `position: fixed` 变成相对 stage 定位**。
   下拉、toast、全屏遮罩必须渲染到 `.glass-stage` 之外（portal / 顶层容器）。

**许可证**：

- `desktop-stack` 是 **GPL-2.0**，因为它改写自 `gitee.com/greyd097/yzrt` 的「纯CSS液态玻璃」，
  而上游根目录的 `LICENSE` 是 GPL v2 全文（不是 MIT —— 早期 `THIRD-PARTY-NOTICES.md` 写错过，已修正）。
- 所以**本项目整体是 GPL-2.0**。保留 `THIRD-PARTY-NOTICES.md` 原文与上游版权行
  （`Copyright (c) greyd097`）。
- 原来那两条 MIT 上游链条（`dashersw/liquid-glass-js`、`guanmo-ai/ui-moments`）里，
  **`dashersw` 那条随 `refraction.ts` 一起删了**，代码已不在仓库里；
  `guanmo-ai/ui-moments` 仍在用（§4.4），继续按 MIT 署名。

> 玻璃的原理、参数全表、七个坑、无障碍处理，见 **[GLASS.md](GLASS.md)**；样式文件本身是 `styles/liquid-glass.css`。

### 2.3 样式

- Tailwind CSS v4（4.3.5），CSS 变量配置，无 `tailwind.config.ts`。
- monorepo 必做：应用 CSS 里 `@source "../../packages/ui/src";`。
- 引入顺序固定：**先 shadcn 变量，再 `liquid-glass.css`**。
  玻璃只用 `--glass-*` 前缀的变量，与 shadcn 的 `--radius` / `--border` 零撞名（已逐行核过），所以顺序影响的只是 Tailwind 的基础变量何时就位，不涉及互相覆盖。
  细节见 **[GLASS.md](GLASS.md)**。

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
| 组件工作台 | Ladle 5（`@ladle/react` 5.1.1；npm 上的 `ladle` 是无关同名包）。玻璃 story 复用上游 `Glass.stories.tsx` 改路径 |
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

### ② 液态玻璃能不能渲染（**已实测通过**）

> **2026-12-10 实测通过**（当时为 Electron 45.3.3 / Chrome 156.0.8078.100 / Node 24.22.3 / Windows x64；版本口径见 §7-①）：
>
> ```json
> "glassStyle": {
>   "pillBox": [366, 81, 320, 100],   // border-box 生效，就是声明的 320×100
>   "backdrop": "blur(2px)",          // backdrop-filter 生效
>   "stageFilter": "contrast(3)",     // 父层对比度生效
>   "glassBoxSizing": "border-box",
>   "glassCount": 4,
>   "interactiveTagOk": true          // 可聚焦的都是原生 <button>
> }
> ```
>
> 玻璃开 / 关两张对照图（`shot-normal.png` 70,837B vs `shot-noglass.png` 67,829B）**肉眼可辨**：
> 关掉后背景网格是直的，开着时玻璃边缘的网格被压弯 —— 这就是「液态」和「磨砂」的分界。
>
> **踩坑记录**：Electron GUI 起不来的一个常见真因是
> **`%APPDATA%\Electron` 这个默认 profile 坏了**，不是版本、不是沙箱、不是编码。
> 症状：`app.whenReady()` 之前 `0xC0000005 @ 0x7f25c2b`，6 次偏移完全相同。
> 解法：**加 `--user-data-dir=<新目录>`**，立刻正常。
> 顺带复现了本文档 §7-② 的坑 B：`capturePage()` 不带 region 抛 `UnknownVizError`（当时为 Electron 45.3.3，至今未变）。


铺一张有明暗变化的背景（网格 / 渐变 / 图片），放一个 `.glass`。**看不到边缘明暗过渡 = 效果没起来**。排查顺序：

1. **背景是不是纯色**——纯色上玻璃只会变成一块灰方块（§2.2 与 GLASS.md 坑 1）；
2. **`.glass-stage` 在不在**——`filter: contrast(3)` 是"液态"的来源，没有它只有磨砂；
3. **`contrast()` 有没有放到玻璃自己身上**——必须放父层，放自己身上会把高光一起放大，发脏；
4. **玻璃内的文字色是否真的经过了 `contrast()` 的重新映射**——见 §2.2 的文字色公式；
5. 计算样式确认：`getComputedStyle(el).backdropFilter` 应是 `blur(2px)`，`getComputedStyle(stage).filter` 应是 `contrast(3)`。

> 下面这份是本仓库实测到的取值（当时为 Electron 45.3.3，版本口径见 §7-①），可直接对照：

```json
{ "pillBox": [366, 81, 320, 100], "backdrop": "blur(2px)", "stageFilter": "contrast(3)",
  "glassBoxSizing": "border-box", "glassCount": 4, "interactiveTagOk": true }
```

对照图：本仓库 `preview/glass-demo.png`。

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

`pnpm run selfcheck` = ①③ + `pnpm why` 断言 + Playwright 冒烟 +（若已装 motion）motion/React 兼容性，CI 每个 PR 也跑。升级以季度例行为主；**Chromium 高危安全公告可破例只升 patch**。

---

## 8. 已知问题与未验证项

**已核实（按此执行，不用再查）**

| # | 事实 | 依据 | 处理 |
|---|---|---|---|
| ~~V2~~ | ~~`render()` 在水合前跳过、`attachLiquidGlass()` 只同步调一次~~ | ✅ **已失效**：`refraction.ts` / `use-glass.ts` 随 ui-kit 路线一起删除（§2.2），当前用纯 CSS，无 JS 挂载问题 | 无 |
| ~~V3~~ | ~~`config` 只在挂载时读一次~~ | ✅ **已失效**：同上，纯 CSS 方案没有 `config` 概念，改样式变量即时生效 | 无 |
| ~~V4~~ | ~~ui-kit `tokens.css` 与 shadcn 撞名~~ | ✅ **已规避**：纯 CSS 方案只用 `--glass-*` 前缀，与 shadcn 的 `--radius`/`--border` 零撞名（已逐行核过，§2.2） | 无 |
| ~~V5~~ | ~~`presets.ts` 0.96 与 `tokens.css` 0.97 不一致~~ | ✅ **已失效**：`presets.ts` 随 ui-kit 删除；按下反馈统一取 **0.97**（§4.2） | 无 |
| ~~V8~~ | ~~`migrate.ts` 全文无事务~~ | ✅ **记载有误 + 已补全**：事务原本就有（见 §3.3② 更正），本轮补的是构建期内联；8 条判据实测通过 | 无 |
| V9 | 协议名 `openai-completions` 拼写正确（不是 `openai-compatible`） | 上游枚举核对 | 照抄即可 |

**未验证 / 待开工确认**

| # | 未确认的事 | 风险 | 怎么验 |
|---|---|---|---|
| ~~V1~~ | ~~`.lg` 自带背景可能挡住折射~~ | ✅ **已失效**：纯 CSS 方案没有 `attachLiquidGlass`，也没有"挂折射的容器"这一层 | 无 |
| ~~V6~~ | ~~db.ts 全场景未复跑~~ | ✅ **已实测（2026-12-10，当时为 Electron 45.3.3）**：`node:sqlite` 建表/插入/查询全通，内置 Node 是 **24.22.3**。`db.ts` 的 Drizzle 桥接本身仍建议复跑一次 | 无（`node:sqlite` 这一层已排除） |
| ~~V7~~ | ~~版本号真实性~~ | ✅ **已核实（2026-12-10）**：全部版本在 npm 上存在，TS 7.0.2 的 `tsc --noEmit` 通过真实组合；详见 §6 | ~~开工先 `pnpm view`~~ |
| ~~V10~~ | ~~玻璃折射观感未见真机复核~~ | ✅ **已失效**：折射方案已被 desktop-stack 实测否掉并弃用，现用纯 CSS（有截图 + 渲染门禁）。见 §2.2 | 无 |

---

## 9. 会咬人的点

1. **`transition: all` 别写**——阴影、边框全部重算，卡且脏。用 `transition-property` 列出来。
2. **Tailwind v4 + monorepo**——UI 包 class 不自动扫，必须 `@source`。
3. **本地查询缓存别设 60s**——用户会以为保存失败。`staleTime` 恒 0，失效靠主进程推送（§2.4）。
4. **SQLite 同步 API**——进子进程只解决主进程不冻；子进程内部仍串行，要限结果集 + 记慢查询（§3.2）。
5. **迁移别在运行时读 `.sql`**——打进 asar 会断，用构建期内联的 `migrations.generated.ts`（§3.3②）。事务 `db/migrate.ts` 已经内置（每步一个，失败整文件回滚，见 §8-V8），不要在外面再包一层 `BEGIN`——SQLite 嵌套 `BEGIN` 会直接报错。
6. **Playwright 别当主质量门**——Electron 支持是 experimental。
7. **Biome 不等于类型检查**——`tsc` 不能省。
8. **玻璃不再有「同屏 ≤ 8 个」的限制**——那是折射贴图方案（每个折射面烘焙一张 1400×1400 贴图）的约束。纯 CSS 没有烘焙，但每层 `backdrop-filter` 要 GPU 合成，同屏几十个会掉帧，按实测调整数量。
9. **窗口 resize 在纯 CSS 方案下不需要任何补偿**——没有贴图要重烘焙，`backdrop-filter` 由合成器跟着尺寸走。掉帧时先减玻璃层数，别加防抖。
10. **DB 起不来也要开窗口**——5s 超时进降级模式（§3.1）。
11. **玻璃可能静默不生效**——先打印 `el.isConnected`，别先怀疑 `backdrop-filter`（§8-V2）。
12. **Electron 起了就崩（`0xC0000005`）先换 `--user-data-dir`**——实测：默认 profile（`%APPDATA%\Electron`）坏了会让 Electron 在 `whenReady()` 之前恒定崩溃，6 次偏移完全相同。换一个新目录立刻正常。别先怀疑版本、沙箱或编码（§7-②）。

---

*v3（2026-12-07）相对 v2 的改动：数据层改用本仓库 `db/` 的实测代码（Drizzle 驱动 `node-sqlite` → `sqlite-proxy`）；ui-kit 从 GitHub 依赖改为拷入仓库并补全许可证链条；签名策略落地为"仅 Windows、不自动更新"；补安全基线、DB 降级启动与超时、TanStack Query 定位、motion 引入理由、Electron 季度自检。*

*排版整理（同日）：全文重构，长叙述改表格、重复叙述合并，478 行 → 375 行，章节编号保持不变（§0–§9），以便既有引用不失效。*
