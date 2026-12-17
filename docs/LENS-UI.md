# Lens UI 组件映射（替换 liquid-glass.css 之后）

> 这份文档回答两件事：**lens-ui 能顶掉哪些 shadcn 组件**、**lens-ui 缺的从 shadcn 里拿哪些**。
>
> **lens-ui 仓库：<https://github.com/kurumi1ksllq/lens-ui>（MIT，公开仓库，不发 npm）。** 仓库自带两套构建好的产物：
> `dist/css`（纯 CSS+JS：`lens.css` + `lens.js`，自包含零依赖，包名 `@lens/css`）与
> `dist/react`（React：`index.js` + `styles.css`，core 已内联，peer 只要 `react` / `react-dom`，包名 `@lens/react`）。装法见 §5.1。

---

## 1. 为什么换

| | 旧方案 `styles/liquid-glass.css` | 新方案 lens-ui（`@lens/core` 运行时，`@lens/css` / `@lens/react` 产物） |
| --- | --- | --- |
| 许可证 | **GPL-2.0**（改自 gitee 上游，会传染） | **MIT** |
| 折射 | 没有。`blur()` + 父层 `contrast()`，数学上零位移 | WebGL 实时采样，真折射 |
| 依赖 | 零 | 零（自带 WebGL，零框架） |
| 交互 | 零 JS，只有 CSS 状态 | 18 个控件的完整交互 + 弹性物理 |
| 验证 | 30 条仓库自检规则（随文件一起删除，去向见 §7） | lens-ui 侧 21 个测试 + 单一源闸门 + 双产物逐字节一致 |

**换掉的直接动因是许可证。** GPL-2.0 会传染，混进闭源产品整个产品都得 GPL-2.0。

---

## 2. 分层：谁管什么

```
Electron 窗口
├─ 宿主层（shadcn / Tailwind）        ← 结构、表单、表格、弹层；不放进 .lg-stage
└─ .lg-stage（固定背景层）            ← lens：唯一的 WebGL 舞台
   └─ lens 控件 / 玻璃面板            ← 需要玻璃质感的交互件
```

| 层 | 来源 | 负责 |
| --- | --- | --- |
| 材质与背景 | lens-ui（`@lens/core`，已内联进 `@lens/css` / `@lens/react` 产物） | WebGL 折射舞台、玻璃表面、弹性物理、音效 |
| 高质感控件 | lens-ui 的 18 个组件（`@lens/css` 属性式 / `@lens/react` 组件式） | 按钮、开关、滑杆、标签页、选择器… |
| 结构 / 键盘 / 焦点 / 表单校验 | `shadcn/ui` | lens 没有的那一大片 |
| 布局 / 排版 / 间距 | Tailwind v4 | 由 shadcn 一起带来 |

**关键约束**：

- **不要把 `body`（或 `html`）当舞台。** `.lg-stage` 带着 `overflow:hidden`、`border-radius:34px`、自己的底色和字号，还会改写它内部**所有** `button` / `input` / `[tabindex]` 的边框与焦点环 —— 见 §2.1。舞台应当是独立的背景层，宿主内容在它外面（§5.3）。
- 一个窗口**只用一个 stage**。同页可见 stage 超过 6 个时，超出者会被 GPU 预算挤成降级效果（按「可见面积 − 0.01×距视口中心距离」排序，可用 `onBudget('denied', {limit, visible})` 监听，或用 `eviction:'insertion'` 改先到先得）。
- 玻璃控件必须在 `.lg-stage` **里面**才有折射；放在外面就是普通背景。
- **变量**前缀不冲突：lens 全是 `--lg-*`，shadcn 是 `--radius` / `--border` / `--background`。但变量不冲突 ≠ 规则不冲突，元素级规则见 §2.1。

### 2.1 `.lg-stage` 接管了什么（附豁免办法）

lens 的样式只带 `--lg-*` 变量前缀，但 `components.css` 里有几条**元素级**规则。它们只影响 `.lg-stage` 的子树 —— 所以「把舞台放在哪」决定了它们影响谁：

| 作用对象 | 规则（`packages/core/components.css`） | 后果 |
| --- | --- | --- |
| 舞台自身 | `:2` `.lg-stage{position:relative;isolation:isolate;overflow:hidden;color:…;font:var(--lg-font-control)/1.5 …;background:#cfdeed;border-radius:var(--lg-radius-panel)}` | 落在 `body` 上 = 整页不能滚（`overflow:hidden`）、34px 圆角、底色变成 `#cfdeed`、正文字号被压到 `14px` |
| 全部后代 | `:13` `.lg-stage *{box-sizing:border-box}` | 与 Tailwind 的 preflight 一致，通常无害 |
| 按钮 / 输入 | `:19` `.lg-stage button,.lg-stage input{font:inherit;color:inherit}` | shadcn 的 Button / Input 字号与颜色被舞台字体接管 |
| 按钮 | `:20` `.lg-stage button{border:0;cursor:pointer;touch-action:manipulation}` | **边框归零**：Tailwind 的 `.border`（0,1,0）打不过这条（0,1,1），**与引入顺序无关** |
| 按钮 | `:21` `.lg-stage button:disabled{opacity:.45;cursor:not-allowed}` | 禁用态透明度被强制成 .45 |
| 焦点 | `:22` `.lg-stage :is(button,input,[tabindex]):focus-visible{outline:3px solid var(--lg-color-focus);outline-offset:4px}` | 宿主自己的 `:focus-visible` 环被换成 lens 的 3px 环 |
| 焦点 | `:31` `.lg-stage[data-lg-input=pointer] :focus{outline:none!important}` | 指针模式下**抹掉**宿主所有 `:focus` 环（`!important`） |
| 隐藏 | `:12` `.lg-stage [hidden]{display:none!important}` | 与原生 `hidden` 行为一致，通常无害 |

**豁免办法**（以下都实测过）：

1. **首选：宿主内容不进 stage**。按 §5.3 的结构，shadcn 树放在舞台外面，上面这些规则碰不到它 —— 不需要任何豁免代码。
2. **内容必须放进玻璃面板**（`LensPanel` / `data-lens="panel"` 里放 shadcn）：给宿主子树包一层豁免类，规则写在 lens 样式（`@lens/css/lens.css` 或 `@lens/react/styles.css`；源码在 `packages/core/components.css`）**之后**（同特异性，后写者胜）：
   ```css
   /* app.css —— 必须排在 @lens/css/lens.css（React 为 @lens/react/styles.css）之后 */
   .app-chrome { font: 16px/1.5 var(--font-sans); }
   .app-chrome button { border: 1px solid var(--border); cursor: pointer; }
   .app-chrome :is(button, input, [tabindex]):focus-visible {
     outline: 2px solid var(--ring); outline-offset: 2px;
   }
   ```
   实测：`.app-chrome button` 能拿回 `1px solid` 边框；`.app-chrome :is(…):focus-visible` 能拿回自己的环（与 lens 那条同为 (0,3,0)，后写者胜）。
3. **指针模式的 `outline:none!important` 不要硬抢**。它和 `data-lg-input` 是同一套输入模态：鼠标操作时收环、键盘操作时出环。硬抢的结果是让鼠标用户也看到键盘环。确实需要时，特异性必须高于 lens 那条（多一层类）并自带 `!important`：
   ```css
   .lg-stage[data-lg-input=pointer] .app-chrome :focus { outline: 2px solid var(--ring) !important; }
   ```
   实测有效：lens 那条是 (0,3,0)，这条是 (0,4,0)。

---

## 3. lens-ui 顶掉哪些 shadcn 组件

18 个组件里，**10 个能直接替代** shadcn 对应件，**4 个是独有**，**4 个只能部分替代**。

### 3.1 直接替代

| lens-ui | shadcn 对应 | 说明 |
| --- | --- | --- |
| `button` | Button | 玻璃按钮，`variant: default / success`（`success` 是唯一带样式的变体；**没有 `danger`**，别写） |
| `icon-button` | Button（icon size） | 带 `pressed` 态 |
| `switch` | Switch | 开/关 |
| `choices` | Toggle Group（单选） | 胶囊组，`selectionColor` |
| `slider` | Slider | 带光学填充轨 |
| `progress` | Progress | 可设 `completionColor`、`wave` |
| `card-list` | Card（列表形态） | 卡片列表，适合功能入口 |
| `search` | Input（搜索语义） | 折射搜索框 |
| `notification` | Alert | 静态通知卡（**没有队列/自动消失**） |
| `tabs` | Tabs | **完整**：含 `role=tabpanel` 面板、`aria-controls`、方向键切换、`content` 收字符串或节点 |

### 3.2 部分替代（能看，但缺 shadcn 的能力）

| lens-ui | shadcn 对应 | lens 缺什么 |
| --- | --- | --- |
| `panel` | Sheet / Drawer | 只有弹性拖拽（默认 `motion:'tether'`）。**没有弹层语义**：没有 `role=dialog` / `aria-modal` / 遮罩 / ESC 关闭 / 焦点陷阱 —— 要这些就用 shadcn 的 Sheet / Drawer，把 `panel` 当玻璃容器用 |
| `menu` | Dropdown Menu / Popover | 没有子菜单、没有分组标题、没有 checkbox/radio 项 |
| `drop-select` | Select / Combobox | 没有搜索过滤、没有键盘首字母跳转 |
| `toggle-tile` | Switch + Label | shadcn 那边是组合件，lens 是成品件（更省事） |

### 3.3 lens 独有（shadcn 没有）

| lens-ui | 是什么 |
| --- | --- |
| `dock` | 浮动导航栏（macOS 风格，图标+弹簧） |
| `lens` | 自由拖拽透镜（按住拖动，背景被折射） |
| `xy-slider` | 二维滑块（一个点控制两个轴） |
| `stepper` | 数值步进器（带单位、上下限） |

### 3.4 组合件：已从包入口导出，直接用

> 这一节的 `@lens/core/*` 子入口来自**源码包** `packages/core`，不在 `dist/css` / `dist/react` 产物里。要用先装源码包：`pnpm add file:../lens-ui/packages/core`（见 §5.1）。

| 组合件 | 可替代 shadcn | 拿法 |
| --- | --- | --- |
| `line-chart` / `bar-chart` / `ring-chart` | Chart | `import {mountShowcaseCharts} from '@lens/core/showcase-charts.js'` |
| `records-table` | Table / Data Table | 同上（`mountShowcaseCharts` 挂载） |
| `showcase` 全套示例 | — | `import {mountShowcase} from '@lens/core/showcase.js'` |
| `optical-demo` | — | `import {mountOpticalDemo} from '@lens/core/optical-demo.js'` |

> 核实过（2026-12-17，`pnpm add file:../lens-ui/packages/core` 后实测）：`packages/core/package.json` 的 `exports` 已包含 `./showcase.js`、
> `./showcase-charts.js`、`./showcase.css`、`./showcase-records.css`、`./optical-demo.js`、
> `./optical-demo.css`、`./card-list`；实测 `import('@lens/core/showcase-charts.js')` 解析出
> `mountShowcaseCharts`，`import('@lens/core/showcase.js')` 解析出 `mountShowcase`，
> `import('@lens/core/optical-demo.js')` 解析出 `mountOpticalDemo`。
> 注意：它们是**挂载函数**（挂到容器、返回 `destroy`，如 `mountShowcaseCharts(host, {language, initialState})`），
> 不是 `createComponent()` 工厂；用法见 core 包内的 `SHOWCASE.md`（「入口与实现」一节）。

---

## 4. lens-ui 没有的 —— 从 shadcn/ui 拿

按用途分组，**这些一律用 shadcn**，不要自己写（`Table` / `Data Table` / `Chart` 三个先看 §3.4 —— lens 的组合件已从包入口导出，能用 lens 的先用 lens）。

### 表单（lens 完全没有）

`Input` · `Textarea` · `Label` · `Field` · `Form` · `Checkbox` · `Radio Group` · `Input OTP` · `Input Group`

> lens 的 `search` 是个搜索框，不是通用输入框，不能当 `Input` 用。

### 浮层与弹窗

`Dialog` · `Alert Dialog` · `Sheet` · `Drawer` · `Tooltip` · `Hover Card` · `Popover` · `Context Menu` · `Menubar` · `Command`

> `Command`（⌘K 命令面板）尤其重要，桌面软件几乎必备。

### 数据展示

`Table` · `Data Table` · `Calendar` · `Date Picker`

> **`Table` / `Data Table`**：lens 的 `records-table` 已从包入口导出（`@lens/core/showcase-charts.js` 的
> `mountShowcaseCharts`，见 §3.4）。它是**展示 + 简单筛选/排序**的组合件，要编辑、虚拟滚动、
> 单元格自定义这类数据表能力再上 shadcn `Data Table`；不要重复实现两套表格。`Calendar` / `Date Picker` 一律用 shadcn。
> 注意 `@lens/core/*` 是源码包子入口，需装 `packages/core`（见 §3.4）。

### 布局与结构

`Accordion` · `Collapsible` · `Separator` · `Scroll Area` · `Resizable` · `Aspect Ratio` · `Sidebar` · `Breadcrumb` · `Pagination` · `Navigation Menu` · `Carousel`

### 反馈与装饰

`Skeleton` · `Empty` · `Badge` · `Avatar` · `Kbd` · `Bubble` · `Marker` · `Item`

### 其他

`Toggle` · `Toggle Group`（多选）· `Button Group` · `Code Block` · `Direction` · `Attachment` · `Chart`

> **`Chart`**：lens 的 `line-chart` / `bar-chart` / `ring-chart` 已从包入口导出
> （`@lens/core/showcase-charts.js` 的 `mountShowcaseCharts`，见 §3.4），先用 lens 的；
> 要 shadcn `Chart` 的自由定制能力再上。同样需装 `packages/core` 源码包（见 §3.4）。

---

## 5. 接入

**lens-ui 仓库地址 = <https://github.com/kurumi1ksllq/lens-ui>**。它不发 npm，仓库的 `dist/` 里已经带了两套构建好的产物，clone 下来直接可用（不需要先 `pnpm build`）：

| 产物 | 目录 | 内容 | 装完的包名 |
| --- | --- | --- | --- |
| 纯 CSS+JS | `dist/css/` | `lens.css` + `lens.js`，自包含、零依赖（core 的样式与运行时都在里面） | `@lens/css` |
| React | `dist/react/` | `index.js` + `styles.css`，core 已内联进 `index.js`，peer 只要 `react` / `react-dom` | `@lens/react` |

### 5.1 装

把 lens-ui clone 到你的应用目录旁边（下面的命令假设你的应用目录与 `lens-ui/` 同级，例如 `my-app/` 和 `lens-ui/` 在同一个父目录下；`file:` 后面的相对路径以应用 `package.json` 所在目录为基准，按实际位置调整）：

```bash
# 1. 在应用的上一级目录 clone（会得到 lens-ui/ 目录）
git clone https://github.com/kurumi1ksllq/lens-ui.git

# 2. 进入你的应用目录（package.json 所在处）
cd my-app

# 纯 CSS+JS 版（原生 HTML / 任意框架）
pnpm add file:../lens-ui/dist/css

# React 版（core 已内联，peer 只要 react / react-dom >= 18；新项目把 react react-dom 一并装上）
pnpm add file:../lens-ui/dist/react
```

- 仓库地址：**<https://github.com/kurumi1ksllq/lens-ui>**（公开 GitHub 仓库，MIT；`@lens/css` / `@lens/react` / `@lens/core` 都**不发 npm**，只从仓库取）。
- 装完按包名引用：`@lens/css`（纯 CSS+JS）或 `@lens/react`（React）。`package.json` 里会写成 `"@lens/css": "file:../lens-ui/dist/css"` 这样的本地依赖。
- 不想装包：`dist/css/` 整个目录可以直接拷走（`lens.css` + `lens.js` 自包含、无依赖）。
- `@lens/core` 是**源码包**（`packages/core/`：`tokens.css`、`components.css`、`showcase*.js`、`optical-demo.js` 等子入口）。**只在需要源码级引用时才装**：

```bash
pnpm add file:../lens-ui/packages/core
```

### 5.2 引入样式（顺序固定）

装哪个产物就引哪个产物的 CSS —— **一份文件里已经同时含令牌和组件样式**，不需要再分别引 tokens / components：

React 版（`@lens/react`）：

```css
/* app.css */
@import "tailwindcss";                       /* 1. Tailwind 基础 */
/* shadcn 的变量块（:root / @theme inline）放这里 */
@import "@lens/react/styles.css";            /* 2. lens 令牌 + 组件样式（放最后） */

/* 3. 宿主豁免规则写在 lens 之后（见 §2.1） */
```

纯 CSS+JS 版（`@lens/css`）：把上面那条 `@import "@lens/react/styles.css";` 换成 `@import "@lens/css/lens.css";`（或在 HTML 里 `<link rel="stylesheet" href=".../lens.css">`；Vite 里也可以 `import '@lens/css/lens.css'`）：

```css
@import "@lens/css/lens.css";                /* 纯 CSS+JS 版：令牌 + 组件样式（放最后） */
```

> 两个产物里是**同一份 core 样式**（`dist/css/lens.css` 与 `dist/react/styles.css` 只差生成器注释头）。同时用两个入口时**只引一份**，不要两条都引。

顺序的真实影响：`--lg-*` 与 shadcn 的 `--radius`/`--border` 不同名，**变量层面顺序无所谓**；但 lens 样式里有元素级规则（§2.1，源码在 `packages/core/components.css`），同特异性时后写者胜，所以把 lens 放最后、把宿主豁免规则放 lens 之后，是唯一稳定的写法。这也是 `docs/STACK.md` §2.3 的同一口径。

> 只有装了源码包 `@lens/core`（`pnpm add file:../lens-ui/packages/core`）时，才可以用源码级的两条路径：`@import "@lens/core/tokens.css";` 然后 `@import "@lens/core/components.css";`。只装 `dist/css` 或 `dist/react` 时这两条解析不到。

### 5.3 建舞台

**不要把 `body` 当舞台。** 舞台是独立背景层，宿主内容在它上面：

```html
<!-- 舞台：固定背景层，只放 lens 控件 / 玻璃面板 -->
<div class="lg-stage" data-lens-stage data-scene="aurora"
     style="position:fixed;inset:0;z-index:0;pointer-events:none">
  <div style="pointer-events:auto">
    <button data-lens="button" data-label="保存">保存</button>
  </div>
</div>

<!-- 宿主内容：在舞台之上，不进 .lg-stage（shadcn / Tailwind 随便写） -->
<main id="app-content" style="position:relative;z-index:1">
  <button class="rounded-lg border px-4 py-2">纯 shadcn 按钮</button>
</main>
```

```js
import {mount} from '@lens/css';
const app = mount(document);          // 只挂 [data-lens-stage] 与 [data-lens]
window.addEventListener('pagehide', () => app.destroy());
```

三条实测要点：

1. `pointer-events:none` 加在舞台上，**舞台内的 lens 控件必须重新开启** `pointer-events:auto`（`pointer-events` 会继承），否则控件点不到。
2. 宿主内容层在舞台之上，会**盖住**它下面的 lens 控件。要么让内容层只占自己需要的区域、把玻璃控件放在没被覆盖的位置；要么给内容层也加 `pointer-events:none`、只给交互元素 `pointer-events:auto`（实测可用，代价是纯文本不能被选中/划词）。
3. 如果某个面板**必须**让 shadcn 内容长在玻璃上，那是另一种结构：让那个 `panel` 自己当容器（`LensPanel` / `data-lens="panel"`），内容就进了 stage —— 此时按 §2.1 加豁免层。
4. 焦点模态（`data-lg-input`）也只会落在**舞台元素**上：`mount()` 内部是 `bindKeyboardFocus(stage)`，不是绑 `document`。所以按这个结构，宿主的焦点环不会被 `pointer` 模式抹掉。

React 版：

```jsx
import {LensStage, LensButton} from '@lens/react';

// 舞台只包 lens 控件；shadcn 内容放在舞台兄弟节点
<div className="app-shell">
  <LensStage scene="aurora" style={{position:'fixed', inset:0, zIndex:0, pointerEvents:'none'}}>
    <div style={{pointerEvents:'auto'}}>
      <LensButton onPress={save}>保存</LensButton>
    </div>
  </LensStage>
  <ShadcnToolbar />          {/* 普通 DOM，在舞台之上 */}
</div>
```

### 5.4 Electron

`file://` 直接能用，**不需要额外产物**。实测（Electron 45.7.0 / Chrome 156）：

```
file:// + ES module                  → 加载成功
file:// + ES module + 严格 CSP        → 加载成功，0 错误
lens-ui 的 dist/css/demo.html (file://) → controls 3, WebGL active, 0 错误
```

生产 CSP 用 `default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'` 即可。

> `unsafe-inline` 的准确理由：**不是**给 lens 写 CSS 变量用的。实测在 `style-src 'self'`（不带 `unsafe-inline`）下，`stage.style.setProperty('--lg-*')` 和 `el.style.color=…`（CSSOM）**都正常生效**；被拦的是 HTML 里写死的 `style="…"` 属性与 `setAttribute('style', …)`。所以只有当你（或 demo、内联 SVG、第三方库）依赖 markup 内联样式时才需要 `unsafe-inline`；纯 React 应用可以去掉它。

---

## 6. 迁移清单（从 liquid-glass.css 过来）

| 旧 | 新 |
| --- | --- |
| `<body class="glass-page">` + `<div class="glass-stage">` | 一个 `div.lg-stage[data-lens-stage]` 固定背景层（结构见 §5.3，**不要放到 body 上**） |
| `<button class="glass glass--pill">` | `<button data-lens="button" data-label="…">`（尺寸由 core 决定：`min-height:44px` + padding；旧的固定 320×100 没有对应项，要固定尺寸就自己写 CSS） |
| `<div class="glass glass--card">` | `<div data-lens="panel" data-label="…">`；**静态卡片要写 `data-motion="none"`** —— `panel` 默认 `motion:"tether"`（可拖拽回弹），旧 `.glass--card` 是静态盒子 |
| 纯 CSS 状态（`:hover` / `:active`） | core 的 JS 交互（弹性、音效、焦点管理） |
| 自己写的 `:focus-visible` 环 | lens 的 `data-lg-input=keyboard` 焦点环（宿主自己的环怎么保住，见 §2.1 豁免） |

### 6.1 `--glass-*` → `--lg-*` 逐项对照

旧文件声明了 **27 个** `--glass-*`，lens 定义了 **27 个** `--lg-*` 令牌（`tokens.css` 26 + `components.css` 的 `--lg-optical-color`）+ 3 个材质参数（`refraction` / `blur` / `dispersion`）。**下面这 19 个没有对应项**，迁移时不要幻想调个变量就能改：

| 旧变量 | 新方案 |
| --- | --- |
| `--glass-text` / `--glass-text-muted` | `--lg-color-text` / `--lg-color-muted` |
| `--glass-focus-ring` | `--lg-color-focus`（环宽固定 3px，不是变量） |
| `--glass-blur` | `material` 参数（`setMaterial({blur})` 或 `thick`/`soft`/`clear` 预设） |
| `--glass-brightness` | `renderer.set({brightness})`（JS，不是 CSS 变量） |
| `--glass-r` | `--lg-radius-pill` / `--lg-radius-panel` / `--lg-radius-lens`（按组件取） |
| `--glass-bg` / `--glass-grid` | `data-scene`（`aurora` / `sunset` / `ocean` / `grid`） |
| **`--glass-tint`** | ❌ 无对应：表面颜色由材质预设与着色器决定 |
| **`--glass-rim` / `--glass-rim-soft` / `--glass-rim-inner`** | ❌ 无对应：边缘反光由 WebGL 算 |
| **`--glass-sheen` / `--glass-taper`** | ❌ 无对应：高光形状属于渲染器 |
| **`--glass-edge`** | ❌ 无对应：没有 CSS 描边 |
| **`--glass-inner-shadow` / `--glass-outer-shadow`** | ❌ 无对应：`--lg-surface-shadow` 只有一档，不能逐层调 |
| **`--glass-icon-shadow` / `--glass-text-shadow` / `--glass-arrow-shadow`** | ❌ 无对应 |
| **`--glass-ring-color`** | ❌ 无对应 |
| **`--glass-contrast` / `--glass-contrast-border` / `--glass-contrast-rim` / `--glass-contrast-outer`** | ❌ 无对应：父层 `contrast()` 是旧方案技巧，WebGL 不需要 |
| **`--glass-w` / `--glass-h`** | ❌ 无对应：尺寸由组件 CSS 决定（`--lg-space-*` 只管间距） |

**不要**同时引入两套 —— `--glass-*` 和 `--lg-*` 虽然不撞名，但两层模糊叠加会导致观感发灰。

---

## 7. 旧自检规则的去向

`scripts/verify.mjs` 原有 **30 条规则**（`node verify.mjs --list-rules` 实测 30 条），是为纯 CSS 玻璃写的。删掉代码不等于删掉经验，但**也不能把清单当保险**：这 30 条里的 21 条（17 条通用纪律 + 4 条 demo）已于 2026-12-15 移植进 lens-ui 的测试并在跑（见 §7.2 / §7.3），8 条随技术退役，剩 `no-bare-var-aliases` 1 条未移植（§7.4 前注）。

### 7.1 随技术退役（8 条）

| 规则 | 为什么不再需要 |
| --- | --- |
| `has-backdrop-blur` | lens 用 WebGL 采样，不用 `backdrop-filter`（只有降级路径用 `blur()`） |
| `has-parent-contrast` | 父层 `contrast()` 是纯 CSS 玻璃的技巧，WebGL 不需要 |
| `has-diagonal-inset` | 对角高光同上 |
| `drop-shadow-follows-height` | 玻璃边缘阴影跟随高度，是那份静态 CSS 的约束 |
| `glass-box-sizing` | `.glass` 专属盒模型 |
| `nested-white-space-reset` | `.glass` 内部空白重置 |
| `demo-has-card` | 示例页结构断言（新 demo 里没有「卡片」这个概念） |
| `preview-image-size` | 预览图指纹，lens 不做截图比对 |

### 7.2 改对象（4 条，归 lens-ui 执行，本仓库不重复实现）

`demo-no-script` / `demo-references-css` / `demo-no-hardcoded-text-color` / `demo-no-hardcoded-color`

这 4 条语义不变，检查对象从本仓库的 `examples/glass-demo.html`（已删除）换成 **lens-ui 仓库内的 `dist/css/demo.html`**。归 lens-ui 执行：文件在那边，路径只有那边能解析；在本仓库写一份指向 `../lens-ui/dist/...` 的检查只会在别人克隆时炸。

> ✅ **已落地（2026-12-15 核对）**：4 条都实现在 lens-ui 的 `tests/lib/gate.mjs`（§7.3 同一套引擎），
> 反例注入在 `tests/gate.selftest.test.mjs`，`node --test tests/gate.test.mjs` 24 用例全过。
> 其中 `demo-no-script` 按 t18 之后的 demo 新形态重写：不再禁 `<script>`，改禁**内联**脚本、
> 要求外链 `./demo.js` 且文件存在。

### 7.3 已落地：搬进 lens-ui 的通用纪律（18 条；17 条已实现，差 `no-bare-var-aliases`）

> ✅ **2026-12-15 起在跑。** 引擎在 lens-ui 的 `tests/lib/gate.mjs`（`RULES` 21 条 = 下表 17 条
> + §7.2 的 4 条 demo 规则），仓库级测试 `tests/gate.test.mjs`（24 用例），每条规则的反例注入
> `tests/gate.selftest.test.mjs`（45 用例）；`pnpm test` 90 用例全绿。
> 下表 18 条里**除 `no-bare-var-aliases` 外的 17 条都已实现**；`no-bare-var-aliases` 尚未移植
> （表里留作记录）。移植当天闸门曾命中 4 类真缺陷（`outline-color-not-hardcoded` 4、
> `theme-block-no-hardcoded-color` 1、`required-css-vars` 27、`readme-no-line-counts` 6），
> **当天已全部修复**、`KNOWN_DEFECTS` 基线清空 —— 现在 `runGate()` 21 条全 0 命中。
> 移植时的缺陷清单与反例用例见 `.tmp/lens-review/GATE-PORT.md`。

| 规则 | 拦什么 | 为什么值得留 |
| --- | --- | --- |
| `no-transition-all` | `transition: all` | 阴影/边框全部重算，卡且脏 |
| `css-braces-balanced` | 括号不平衡 | 一处漏括号整份样式失效 |
| `css-known-properties` | 拼错的属性名 | 拼错不会报错，只会静默不生效 |
| `no-svg-filter-url` | `url(#filter)` 引用 | 本项目已证明那条路渲染不出弯折 |
| `outline-color-not-hardcoded` | `outline: … #hex` | **正是焦点环那个坑**：颜色写死后宿主主题适配失效 |
| `theme-block-no-hardcoded-color` | 主题块里写死颜色 | 深色模式会漏 |
| `required-css-vars` | 必需变量缺失 | 改成验 `--lg-*` 的必需集 |
| `required-files` | 仓库必需文件缺失 | 改成 lens 的目录结构 |
| `repo-only-files` | 仓库里混入不该提交的产物 | 同上 |
| `no-local-paths` | 文档写死本机路径 | 换机即失效 |
| `readme-no-line-counts` | README 写「XX 行」 | 必然过期 |
| `readme-image-exists` / `readme-image-shipped` | 文档引用的图不存在 / 没进 `files` | 发布后图挂（本仓库现在没有图片，规则仍适用） |
| `license-consistency` | LICENSE 与文档声明不一致 | **本轮的起因就是许可证** |
| `scripts-files-consistency` | `package.json` 的 script 指向不存在的文件 | 假绿 |
| `no-shell-string-exec` | 字符串拼接执行 shell | 注入面 |
| `readme-single-electron-version` | 同一份文档写两个 Electron 版本 | 版本单源 |
| `no-bare-var-aliases` | 裸别名 `--w` / `--h` / `--r` / `--tr` | 会继承进子树、遮蔽宿主同名变量；lens 侧改成验「除 `--lg-*` 外不定义全局变量」**（本条未移植）** |

### 7.4 尚未实现的 2 条

| 规则 | 拦什么 | 为什么 |
| --- | --- | --- |
| `stage-not-on-root`（建议新增） | `.lg-stage` 出现在 `body` / `html` 上，或宿主内容被塞进 stage | §2.1 的接管清单是这次迁移最容易踩的坑：把舞台放到 body 上，`border:0` 和 `outline:none!important` 会直接打穿整个 shadcn 界面 |
| `no-bare-var-aliases`（待移植） | 裸别名 `--w` / `--h` / `--r` / `--tr`（lens 侧语义：除 `--lg-*` 外不定义全局变量） | §7.3 表里唯一没进 lens-ui `tests/lib/gate.mjs` 的一条；移植时加进 `RULES` 并补反例注入即可 |

**合计：30 = 18（通用纪律，17 已落地、1 条 `no-bare-var-aliases` 未移植）+ 8（退役）+ 4（改对象，已落地）；另有 1 条建议新增。**
