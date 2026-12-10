# 液态玻璃 · 技术栈

> 以后做桌面软件，先看这个仓库就够了。
>
> 所有结论都在 **Electron 45.3.2 / Chromium / Windows x64** 里真跑过并截图确认。
> 标注：**已实测** = 本机跑通；**未验证** = 没在本机确认。
>
> 两个环境别混：§10 那组 `probe.json` 数字来自 **Electron 45.3.2**；首屏那张预览图由
> **Edge 158 headless** 拍（截图条件见下）。渲染门禁在 CI 上跑的是 Linux + Chrome。

![效果](https://raw.githubusercontent.com/kurumi1ksllq/desktop-stack/main/preview/glass-demo.png)

> 这里用绝对 URL 而不是相对路径：`package.json` 的 `files` 不含 `preview/`（预览图只留在源码仓库里），
> 相对路径在发布的包里会指向不存在的文件。仓库内看这张图，点开就是 `preview/glass-demo.png`。
>
> 截图条件：Microsoft Edge 158 headless（Chromium 内核）/ Windows x64 / 1064×555 / 暗色主题 / 1× 缩放。
> 这张图会随样式一起过期，重拍方式见 §10；CI 里有渲染门禁盯着它。

---

## 0. 一句话结论

**别用 SVG `feDisplacementMap` 做液态玻璃，用纯 CSS 的 5 层 inset 阴影 + 45° 对角高光。**

| 方案 | 效果 | 可靠性 | 依赖 |
|---|---|---|---|
| **纯 CSS**（本仓库 `styles/liquid-glass.css`） | ✅ 已截图确认，边缘明暗差明显 | 高，CSS 原生 | **无** |
| SVG `feDisplacementMap`（旧 ui-kit 方案） | ❌ 实测四个参数变体全部无效，只有模糊没有弯折 | 低 | 需烘焙 1400×1400 贴图 |

> **口径说明**：本方案**不做真实折射**。它只有各向同性的 `blur()` 和父层逐像素的 `contrast()`，
> 数学上不产生任何位移；"液态"观感来自模糊边缘被对比度放大后形成的明暗过渡。
> 真折射需要位移贴图，已实测不可用（见 §8）。

---

## 0.5 这个仓库在「技术栈」里的位置

**先说清一件事，免得误读：`ui-kit` 是这个仓库的前身，不是隔壁项目。**

仓库原名 `ui-kit`，是一个 React 组件库（`LiquidGlass` 组件 + SVG `feDisplacementMap` 折射引擎 + 弹簧物理）。
2026-12-08 起改成纯 CSS 技术栈仓库，旧 npm 包内容全部移除（详见文末「附：从旧 ui-kit 迁移」）。
所以「ui-kit 的折射方案」和「本仓库的纯 CSS 方案」是**同一个项目的两个阶段**，不是两个可选方案 ——
前者已被本文档 §8 实测否掉。

**本项目要搭一个 Windows 桌面应用时，各层选型如下**（本仓库只负责其中「玻璃视觉 + 校验方法」那一块）：

| 层 | 选型 | 在本仓库 |
|---|---|---|
| 桌面壳 | Electron 45.x（内置 Node 24.x），锁小版本、季度升 | 只记录环境坑（§7） |
| 构建 | Vite 8 + vite-plugin-electron | — |
| 渲染 | React 19 + TypeScript 7 | — |
| 路由 | React Router 8 Data Mode（`createHashRouter`，生产走 `file://`） | — |
| 样式 | Tailwind v4 + shadcn/ui | **本仓库：`styles/liquid-glass.css`** |
| 数据 | `node:sqlite` 跑在独立 utilityProcess + Drizzle `sqlite-proxy` | 只记录「Electron 内可用」的实测 |
| 测试 | Vitest（主门）+ Playwright 冒烟 + Biome + `tsc --noEmit` | **本仓库：CDP + 亮度指纹 + 反向自测这一套方法** |
| 打包 | electron-builder 26.x，仅 Windows x64，不接自动更新 | — |

> 完整的选型定稿（含安全基线、启动顺序、数据层边界、动效策略、开工验证清单）在工作区的
> `技术栈定稿.md`。本仓库是其中「玻璃怎么做 + 怎么证明它真的渲染了」的执行部分。

**关于许可证**：本仓库是 **GPL-2.0**（上游 `yzrt` 是 GPL-2.0，衍生作品不能改用 MIT）。
把它抄进你的产品意味着你的产品也要 GPL-2.0。要闭源就得换方案或自己重写这套 CSS。

---

## 1. 三条命令跑起来

```bash
git clone https://github.com/kurumi1ksllq/desktop-stack.git
cd desktop-stack
```

**不需要安装任何东西。** 直接用浏览器打开 `examples/glass-demo.html` 就能看到效果。

放进你的 Electron / Vite / 任意前端项目：

```html
<link rel="stylesheet" href="node_modules/@kurumi1ksllq/desktop-stack/styles/liquid-glass.css">
```

或者直接拷贝 `styles/liquid-glass.css` 这一个文件（**单文件、零依赖**）。

---

## 2. 最小可用结构

```html
<body class="glass-page">
  <div class="glass-stage">
    <div class="glass glass--pill">Get started</div>
  </div>
</body>
```

三层结构**不能省**：

```
.glass-page       页面背景（必须有内容可折）
  └ .glass-stage  对比度放大层
      └ .glass    玻璃本身
```

| 类名 | 作用 | 能不能改 |
|---|---|---|
| `.glass-page` | 背景网格 | 换成你自己的背景，但**必须有明暗变化** |
| `.glass-stage` | `filter: contrast(3)` | 必须包住玻璃，值可调 |
| `.glass` | 玻璃本体 | 核心 |
| `.glass--icon` | 100×100 圆形 | 预设 |
| `.glass--pill` | 320×100 胶囊 | 预设 |
| `.glass--card` | 320×180 大圆角 | 预设 |
| `.glass--chip` | 96×36 小标签 | 预设 |

---

## 3. 四个关键点（原理）

### 关键 1：`filter: contrast(3)` 放在**父层**

```css
.glass-stage { filter: contrast(3); }
```

这是整个效果的"放大器"。`backdrop-filter: blur()` 单独用只会得到磨砂玻璃；加了对比度放大后，模糊边缘的明暗差被拉开，形成类似玻璃边缘的观感。

**注意它不产生位移。** `blur()` 是各向同性的，`contrast()` 是逐像素的点运算，两者叠加只会改变明暗，不会像真折射那样把背景"掰弯"。所以别把这条路径当成折射用（真折射的尝试见 §8）。

**必须包住所有玻璃元素**，不能放在 `.glass` 自己身上（会把高光一起放大，发脏）。

### 关键 2：五层 `inset` 阴影 = 玻璃厚度

```css
box-shadow:
  inset 2px -2px 1px -1px rgba(255,255,255,.9),   /* 右下硬高光 */
  inset -2px 2px 1px -1px rgba(255,255,255,.9),   /* 左上硬高光 */
  inset 6px -6px 1px -6px rgba(255,255,255,.55),  /* 右下软高光（范围更大） */
  inset -6px 6px 1px -6px rgba(255,255,255,.55),  /* 左上软高光 */
  inset 0 0 2px rgba(0,0,0,.8),                   /* 一圈内阴影 */
  0 4px 8px rgba(0,0,0,.2);                       /* 外投影 */
```

- **两对斜对角**（硬 + 软），不是四边对称高光 —— 这是"有厚度"的来源
- 第 5 个 `inset 0 0 2px rgba(0,0,0,.8)` 制造**凹透镜的暗边**，没有它玻璃会发飘
- `spread` 用负数（`-1px` / `-6px`）收窄，让高光只出现在边缘

### 关键 3：`::before` 内圈描边

```css
.glass::before {
  content: '';
  position: absolute;
  top: 35%;
  left: 50%;
  transform: translateX(-50%);
  width: calc(var(--w) - 16px);
  height: calc(var(--h) - 16px);
  border-radius: var(--r);
  border: 1px solid rgba(0, 0, 0, 0.9);
  filter: blur(8px);
}
```

`blur(8px)` 是关键 —— 不模糊就是一圈脏边，模糊后变成**渐隐内圈阴影**，强化凹透镜感。`top: 35%` 让它偏上，模拟光源在上方。

### 关键 4：`::after` 45° 对角高光

```css
.glass::after {
  content: '';
  position: absolute;
  inset: 0;
  z-index: 501;
  border-radius: var(--r);
  filter: blur(3px);
  background: linear-gradient(
    45deg,
    rgba(255,255,255,.8) 0%,
    transparent var(--tr),
    transparent calc(100% - var(--tr)),
    rgba(255,255,255,.8) 100%
  );
}
```

两端的白 + 中间透明 + `blur(3px)` → 一条沿对角线的柔和光带。

`--taper` 控制高光长度：`15%` 短（pill）、`25%` 默认、`30%` 长（card）。

---

## 4. 参数全表

| 变量 | 亮色默认 | 暗色默认 | 作用 |
|---|---|---|---|
| `--glass-w` / `--glass-h` | 100px / 100px | 同 | 尺寸（`.glass` 是 `border-box`，这两个值就是真实外框） |
| `--glass-r` | 9999px | 同 | 圆角（9999 = 胶囊） |
| `--glass-taper` | 25% | 同 | 对角高光长度，越小越长 |
| `--glass-tint` | `rgba(255,255,255,.04)` | `.06` | 玻璃乳白度 |
| `--glass-rim` | `rgba(255,255,255,.9)` | 同 | 内边缘硬高光 |
| `--glass-rim-soft` | `rgba(255,255,255,.55)` | `.45` | 内边缘软高光 |
| `--glass-inner-shadow` | `rgba(0,0,0,.8)` | `.9` | 内圈暗边 |
| `--glass-outer-shadow` | `rgba(0,0,0,.2)` | `.45` | 外投影 |
| `--glass-blur` | 2px | 同 | 背景模糊（2px 最能看出折射） |
| `--glass-brightness` | 0.9 | 同 | 整体压暗 |
| `--glass-contrast` | 3 | 同 | 父层对比度（越小越磨砂，越大越"液态"） |
| `--glass-edge` | `rgba(51,51,51,.08)` | 同 | 外描边 |
| `--glass-rim-inner` | `rgba(0,0,0,.9)` | 同 | `::before` 内圈暗边（暗色下几乎不可见，设计使然） |
| `--glass-sheen` | `rgba(255,255,255,.8)` | 同 | `::after` 的 45° 高光 |
| `--glass-ring-color` | `rgba(255,255,255,.2)` | 同 | `.glass-ring` 细描边 |
| `--glass-icon-shadow` | `rgba(102,102,102,.2)` | 同 | 图标投影 |
| `--glass-text-shadow` | `rgba(102,102,102,.15)` | 同 | 文字投影 |
| `--glass-text` | `#3e3e3e` | `#f5f5f5` | 玻璃内主要文字 |
| `--glass-text-muted` | `#7f7f7f` | `#969696` | 玻璃内次要文字 |
| `--glass-focus-ring` | `#3e3e3e` | `#f5f5f5` | 键盘焦点环 |
| `--glass-contrast-border` | `rgba(0,0,0,.4)` | `rgba(255,255,255,.55)` | 高对比模式下的描边 |
| `--glass-contrast-rim` | `rgba(0,0,0,.6)` | `rgba(255,255,255,.9)` | 高对比模式下的内描边 |
| `--glass-contrast-outer` | `rgba(0,0,0,.35)` | `rgba(0,0,0,.6)` | 高对比模式下的外投影 |

> **文字色必须走这两个变量。** `.glass` 上的 `filter: brightness()` 会连文字一起压暗，写死一个中性灰，切到暗色主题就会变成"字和底一样黑"。

### 文字色为什么是这两个值（issue #28）

父层 `contrast()` 会把文字色**重新映射**，公式是：

```
c' = clamp(contrast × brightness × c − 0.5 × contrast + 0.5, 0, 1)
```

代默认值（contrast 3 / brightness 0.9）就是 `c' = clamp(2.7c − 1, 0, 1)`。所以：

| 源色 c | 渲染结果 c' | 含义 |
|---|---|---|
| ≤ 0.37 | 0 | 纯黑（再深也没区别） |
| 0.37 ~ 0.74 | 0.0 ~ 1.0 | 唯一一段渐变 |
| ≥ 0.74 | 1 | 纯白（再亮也没区别） |

表里那两个值就是照这条算的：主文字取端点，次要文字取 `#969696`（暗色，渲染后 ≈ `#868686`，对底 6.4:1）
/ `#7f7f7f`（亮色，渲染后 ≈ `#6b6b6b`，对底 5.1:1）。两档之间差 ≈ 3:1，既分得开又都够读。

> **这条把品牌色的路堵死了一半**：任何强调色放进 `.glass-stage` 都会被夹向端点。
> 想在玻璃里用品牌色，只能把它放在 `.glass-stage` 之外，或者调小 `--glass-contrast`（代价是折射感变弱）。
> `check-render.mjs` 会实测次要文字对底色的对比度，低于 4.5:1 直接红。

自定义尺寸（`glass--nav` 只是**示例里的类名**，样式只提供 `icon` / `pill` / `card` / `chip` 四个预设；自定义时**必须同时写上 `.glass`**）：

```css
.glass--nav {
  --glass-w: 260px;
  --glass-h: 56px;
  --glass-r: 16px;
  --glass-taper: 20%;
}
```

```html
<div class="glass glass--nav">导航</div>
```

---

## 5. 七个会咬人的坑

### 坑 1：背景是纯色 → 玻璃变成灰方块

`backdrop-filter` 折的是**背后的东西**。纯色背景上没有任何可折的内容，玻璃只会显示成一块半透明灰块。

**必须**：背景有网格、条纹、图片、渐变的明暗变化。

### 坑 2：`contrast()` 放错层

```css
.glass { filter: contrast(3); }        /* ❌ 高光也放大，发脏 */
.glass-stage { filter: contrast(3); }  /* ✅ 父层 */
```

### 坑 3：`filter` 会改变包含块 —— 里面的 `position: fixed` 失效

`filter` 值非 `none` 时，元素会成为**绝对/固定定位后代的包含块**（Filter Effects 规范明文）。
`.glass-stage` 上有 `filter: contrast(3)`，`.glass` 上有 `filter: brightness(.9)`，两层都会触发：

```html
<div class="glass-stage">
  <div class="glass glass--card">
    <div style="position:fixed;inset:0">你以为的全屏遮罩</div>
    <!-- 实际相对 .glass 定位，而 .glass 只有 320×180 → 遮罩只盖住卡片 -->
  </div>
</div>
```

实测（Edge 158）：`.glass-stage` 里一个 `position:fixed; left:0; top:0` 的元素，
`getBoundingClientRect()` 是 `(482, 228)` —— 相对 stage，不是视口。
`check-render.mjs` 有一条断言锁着这个行为：哪天它变了，说明文档该改。

**怎么办**：把浮层（下拉、toast、遮罩）渲染到 `.glass-stage` **之外**，
用 portal / 顶层容器，不要塞在玻璃里。

顺带说清另一件事：祖先有 `filter`、`transform`、`opacity < 1` 时 `backdrop-filter`
**可能**失效，那是另一回事。本方案把 `contrast()` 放在**直接父层**，
`.glass` 自己是那个滤镜的"内容"，所以 `backdrop-filter` 仍然工作。

### 坑 4：`::before` / `::after` 没设 `pointer-events: none`

不加的话点不到玻璃，也点不到里面的按钮。

### 坑 5：`transition: all`

```css
.glass { transition: all .25s; }  /* ❌ 卡且脏 */

.glass {
  transition-property: transform, box-shadow, filter;
  transition-duration: 180ms;
}
```

### 坑 6：玻璃是**固定尺寸**的盒子，内容超出会被静默裁掉

`.glass` 同时有固定 `height` 和 `overflow: hidden`。内容多了不会换行撑开、不会出省略号、
也不会出滚动条 —— 上下两端直接被切（`align-items: center` 让溢出从中间往两边走）。

```html
<div class="glass glass--card">…内容比 180px 高…</div>
<!-- scrollHeight 230 / clientHeight 180：多出来的 50px 无声消失 -->
```

`chip`（96×36）更极端，三个中文就满。**要装不定长的内容，别用预设高度**：

```css
.glass--panel { --glass-w: 320px; --glass-h: auto; min-height: 120px; }
```

（`--glass-h: auto` 之后 `::before` 的 `calc(var(--glass-h) - 16px)` 会失效，
需要自己给一条 `::before { inset: 8px; width: auto; height: auto; top: 8px; }`。）

### 坑 7：玻璃仍然会参与宿主的层叠

`.glass` 上**没有** `z-index`（早期版本写了 `z-index: 500`，会把宿主的
下拉/toast 全压住 —— issue #30），但它有 `isolation: isolate`，
内部装饰层的 `z-index` 不会外溢。反过来说：**玻璃内部元素的层级是封闭的**，
别指望用 `.glass` 里的 `z-index: 9999` 去盖住玻璃外面的东西。

---

## 6. 无障碍

| 项 | 做法 |
|---|---|
| 键盘可达 | **只用原生 `<button class="glass">`**。`div` + `role="button"` + `tabindex="0"` 只改可访问性树，Enter/Space 不会触发任何东西 —— 那是 WCAG 2.1.1 失败（issue #32）。`.glass` 已经带了 `appearance/font/margin/padding` 复位，换成 button 观感不变 |
| 非交互玻璃 | 卡片、面板这类不是控件的，**不要**加 `tabindex` —— 否则键盘用户会 Tab 到一个什么都做不了的焦点上。用 `role="group"` + `aria-labelledby` 给它一个名称即可（示例页的 card 就是这样） |
| 焦点环 | `outline: 2px solid var(--glass-focus-ring)` —— 亮色 `#3e3e3e` / 暗色 `#f5f5f5`。**别写死颜色**：`#3e3e3e` 在暗色背景上只有 1.75:1，远低于 WCAG 2.2 要求的 3:1 |
| 减少动效 | `@media (prefers-reduced-motion: reduce)` 已内置 |
| 高对比模式 | `@media (prefers-contrast: more)` 已内置；换成硬边描边、**丢掉玻璃厚度**（有意取舍）。描边色走 `--glass-contrast-*` 变量 —— 早期写死黑色时，暗色下边界对比度只有 1.07:1，比不开还差 |
| 文字对比度 | 走 `--glass-text` / `--glass-text-muted`，且必须按 §4 的公式算过再填 —— 直接写 `#c8c8c8` 这类"看着够亮"的灰，被 `contrast(3)` 夹完会掉到 1.4:1 |
| 指针光标 | `cursor: pointer` 与 `:active` 缩放只作用于 `button` / `a` / `[role="button"]` / `[tabindex]`。卡片是 `role="group"`，不该给"可点"的假承诺（issue #35） |
| 触控区域 | 最小 44×44px；`chip` 预设 96×36 只适合装饰 |
| 文字溢出 | `.glass` 已设 `overflow: hidden`；直接子元素单行省略号，**嵌套内容复位换行**（`white-space` 是继承属性，不复位的话内层块级元素会被祖先 `overflow` 硬切、没有省略号） |
| 图标语义 | 装饰 SVG 加 `aria-hidden="true"`，功能按钮加 `aria-label` |

---

## 7. 在 Electron 里跑的三个环境坑

### 坑 A：`ELECTRON_RUN_AS_NODE=1` 让 Electron 进 Node 模式

从某些宿主进程（如 IDE、agent 工具）拉起的 shell 里，环境块可能带着 `ELECTRON_RUN_AS_NODE=1`：

- 变量存在 → Electron 进 Node 模式，`require('electron')` 返回**二进制路径字符串**，`app` 是 `undefined`
- 变量不存在 → 正常启动

而且 `cmd /c "set VAR= && ..."`、`ProcessStartInfo.Environment.Remove()` 都**删不掉**（会被重新注入）。

**解法**：用原始 Win32 `CreateProcessW` 手工构造一个**干净的 UTF-16 环境块**（`CREATE_UNICODE_ENVIRONMENT`）。

环境块的格式要求：块内每个 `KEY=VALUE` 以**一个** UTF-16 NUL 分隔，整个块以**两个** UTF-16 NUL 结尾。

```powershell
# 块内分隔符：一个 NUL
$envBlock = @(
  "SystemRoot=$env:SystemRoot",
  "windir=$env:windir",
  "PATH=$env:PATH",
  "TEMP=$env:TEMP",
  "TMP=$env:TMP"
) -join "`0"

# 结尾：StringToHGlobalUni 自己会补 1 个终止 NUL，所以再补 1 个就够两个
$ptr = [Runtime.InteropServices.Marshal]::StringToHGlobalUni($envBlock + "`0")
```

> 注意这里**不是** ASCII 环境块。走 `CreateProcessW` + `CREATE_UNICODE_ENVIRONMENT`（`0x400`）
> 时，块是 UTF-16 的：每个字符 2 字节，所以"两个 NUL"是 4 字节，而不是 2 字节。
> 写成 ASCII 块 + 宽字符 API 会得到一堆错位的乱码变量名。

完整实现见 `scripts/run-electron.ps1`。

### 坑 B：`capturePage()` 不带参数抛 `UnknownVizError`

软件渲染（`gpu_compositing: disabled_software`）下：

```js
await win.webContents.capturePage();                                     // ❌ UnknownVizError
await win.webContents.capturePage({ x: 0, y: 0, width: W, height: H });  // ✅ 必须传 region
```

---

### 坑 C：Electron 起了就崩（`0xC0000005`）—— 先换 `--user-data-dir`

**实测（2026-12-10，Electron 45.x / Windows x64）**：一个最小的 app
（`app.whenReady()` → `BrowserWindow` → 载入 `data:` URL）在本机**恒定崩溃**，
WER 记录 6 次偏移全部相同：`0xC0000005 @ 0x7f25c2b`。

排查了一整轮才发现和 Electron 无关：

| 试过 | 结果 |
|---|---|
| 换一个更老的大版本做对照（v40.x） | 崩在**同一处** → 不是 45 的回归 |
| `--no-sandbox` / `--disable-gpu` / `--single-process` / `--no-zygote` / `--in-process-gpu` | 全崩 |
| 绕过 `crashReporter.start()` | 还是崩 |
| 干净环境块（绕开坑 A 的 `ELECTRON_RUN_AS_NODE`） | 还是崩 |
| **加 `--user-data-dir=<新目录>`** | **立刻正常，exitCode=0** |

**根因**：`%APPDATA%\Electron` 这个**默认 profile 坏了**。Electron 在初始化 Chromium
用户数据目录时读到了坏状态，然后在 `whenReady()` 之前就挂了 —— 崩得太早，
所以看起来像"起不来"，实际是"卡在 profile 上"。

**解法**：

```powershell
electron . --user-data-dir="$env:TEMP\my-app-debug"
```

或者在你的 app 里，测试/CI 场景显式设 `app.setPath('userData', <临时目录>)`。

> 同一次实测还顺带复现了**坑 B**：`capturePage()` 不带 region 在 Electron 45.x 上
> 依然抛 `UnknownVizError`，传 `{ x, y, width, height }` 就好了。
## 8. 为什么不用 SVG `feDisplacementMap`

旧方案（ui-kit 的 `refraction.ts`）用 `feDisplacementMap` 烘焙位移贴图，理论上能做到真折射。实测在本机：

| 测试 | 结果 |
|---|---|
| `backdrop-filter: url(#lg-2)` 写入 | ✅ 成功，`getComputedStyle` 能读到 |
| `feImage` 的 `href` | ✅ `data:image/png;base64,...` 正常 |
| `feDisplacementMap` 的 `scale` | ✅ 148.5 |
| **实际渲染** | ❌ **没有任何弯折，和纯 blur 一样** |

四个参数变体（原始 / 贴图用超采样尺寸 / 默认 preserveAspectRatio / 手写 2×2 图）**全部无效**。

对照组的 2×2 手写图在独立 `<filter>` 里是**能出效果的**（见 `preview/refraction-vs-blur.png` 的 B 面板），说明 Chromium 支持 `backdrop-filter: url(#f)`，问题出在 ui-kit 生成的位移贴图内容或尺寸上。

**结论**：这条路的调试成本远高于收益。纯 CSS 方案单文件、零依赖、效果确定，用它。

---

## 9. 仓库结构

```
desktop-stack/
├── styles/
│   └── liquid-glass.css      ← 核心：可直接抄的样式（单文件）
├── examples/
│   └── glass-demo.html       ← 4 个预设的参考页，浏览器直接打开
├── preview/
│   ├── glass-demo.png        ← 实测截图
│   └── refraction-vs-blur.png← SVG 方案 vs 纯 blur 对照
├── scripts/
│   ├── verify.mjs            ← 零依赖自检：文件 / 写法 / CSS 语法 / 路径泄漏 / 文档契约
│   ├── verify.selftest.mjs   ← 自检的自测：逐条注入违规，确认每条规则真的会红
│   ├── release-check.mjs     ← 发布前检查：版本号 / tag / 工作区是否自洽
│   ├── release-check.selftest.mjs ← 发布检查的自测：临时 git 仓库里造 7 个场景
│   ├── check-render.mjs      ← 渲染门禁：真浏览器跑示例页，断言 + 预览图指纹
│   ├── shot.mjs              ← 重拍预览图（用本机 Edge/Chrome，不需要 Electron）
│   ├── lib/render.mjs        ← 上面的共用件：找浏览器、CDP 驱动、取计算样式
│   ├── lib/png.mjs           ← 上面的共用件：PNG 编解码 + 亮度指纹
│   └── run-electron.ps1      ← 可选：在 Electron 里截图复核（要你自己的 electron 运行时）
├── .github/workflows/
│   └── verify.yml            ← CI：verify（形状）+ render（真渲染 + 指纹）
├── package.json              ← 只导出 styles/liquid-glass.css
├── LICENSE
├── THIRD-PARTY-NOTICES.md
└── README.md                 ← 本文档
```

**没有 `src/`、没有 `dist/`、没有构建步骤，也没有 npm 依赖。** 整个仓库就是「一个 CSS 文件 + 一个示例页 + 一份文档」，
外加几个只用 Node 内置模块写成的检查脚本（`node:fs` / `node:zlib` / 全局 `WebSocket` / 全局 `fetch`）。

原本的 React 封装（`LiquidGlass` 组件、`useGlass` hook、spring/drag 工具）和 SVG `feDisplacementMap` 折射引擎已经删除 —— 理由见 §8 和下面的迁移说明。

---

## 10. 复跑验证

```powershell
# 1. 仓库自检（零依赖，在任何目录都能跑）
node scripts/verify.mjs
# 期望：[verify] OK — 6 个必需文件齐全，27 条规则全部通过

# 1b. 自检的自测：27 条规则逐条注入，确认每条都会红、且报错行号指得准
node scripts/verify.selftest.mjs
# 期望：[selftest] OK — 27 条规则全部有用例，30 个注入用例全部被拦住

# 1c. 发布前检查（版本号 / tag / 工作区是否自洽）与它的自测
node scripts/release-check.mjs
node scripts/release-check.selftest.mjs
# 期望：[release] OK — vX.Y.Z 可以发布
#       [release-selftest] OK — 8 个场景全部符合预期

# 1e. 临时目录清理验收：正常跑 + 崩溃注入（%TEMP% 里不许留 glass-release-*）
node scripts/release-check.selftest.check.mjs
# 期望：[selftest-check] OK — 3 条清理判据全部通过

# 1d. 真打一次包，确认 tarball 里有 scripts 注册的那些文件
node scripts/pack-check.mjs
# 期望：[pack] OK — tarball 内容与 package.json 的 scripts 自洽
```

`verify.mjs` 查的是**形状**：必需文件在不在、有没有用被否掉的写法、CSS 括号是否平衡、
属性名有没有拼错（`backdrop-filtr` 这类）、`@media`/`.dark` 块里有没有写死颜色、
有没有泄漏本机绝对路径、README 有没有写死行数、README 里的相对图片路径是否在发布包里。
它**不能**替你判断观感 —— 观感只能看图。

`verify.selftest.mjs` 是它的反向验证：每条规则往临时副本里注入一处已知违规，
确认 `verify` 退出码变 1、输出里出现对应的 `[rule:<id>]`、**而且报出的 `文件:行号` 那一行真的包含违规内容**。
最后一条是关键——行号算错时前两条都会绿（issue #42 就是这么漏掉的）。改 `verify.mjs` 之后跑一遍，
它会用 `--list-rules` 反查覆盖率：任何一条规则没有用例就直接 FAIL。

```powershell
# 2. 渲染门禁：用本机浏览器真跑一遍示例页（不需要 Electron，也不需要装任何依赖）
node scripts/check-render.mjs
# 期望：[render] OK — 主题、对比度、阴影、溢出、指纹全部通过
```

`check-render.mjs` 会自己找 Edge / Chrome / Chromium（找不到时用 `--browser <path>` 或 `CHROME_PATH` 指定），
用 DevTools Protocol 打开示例页，做两层检查：

| 层 | 查什么 | 抓得住 | 抓不住 |
|---|---|---|---|
| **断言** | 主题是否真的切换、高对比描边合成后的对比度是否 ≥ 3:1、chip 阴影偏移是否超出预设高度、嵌套文字是否换行且不溢出 | 上面这些具体结论的回归 | 其他观感变化 |
| **指纹** | 把截图压成 40×21 平均亮度网格，和 `preview/glass-demo.png` 比对 | 主题翻转、元素缺失、整体配色漂移 | 像素级细节 |

指纹刻意做得很粗：跨平台字体差异平均差约 0.0015，而基准图主题错配是 0.85、少一个元素是 0.03，
阈值取 0.05 —— 只挡"图静默过期"，不当像素级回归用。

```powershell
# 3. 改动观感之后，重拍预览图（覆盖 preview/glass-demo.png）
node scripts/shot.mjs
node scripts/shot.mjs --theme light --out .render/light.png   # 亮色 / 只出图不覆盖
```

```powershell
# 4. 浏览器：直接打开 examples/glass-demo.html（最快，不需要任何命令）

# 5. Electron 里截图（可选，仓库不带 electron 运行时）
.\scripts\run-electron.ps1 -ElectronDir 'C:\path\to\node_modules\electron\dist'
#   或者：.\scripts\run-electron.ps1 -ElectronExe 'C:\path\to\electron.exe'
```

第 3 步会在仓库内 `.probe/`（已 gitignore）生成一个最小 Electron 应用、截图、并把**实际生效**的
DOM 尺寸与文字颜色写进 `.probe/probe.json`。实测输出（Electron 45.3.2 / Windows x64 / 暗色主题）：

```json
{
  "dark": true,
  "dom": [
    { "cls": "glass glass--icon", "size": [102, 102], "radius": "9999px", "backdrop": "blur(2px)" },
    { "cls": "glass glass--pill", "size": [322, 102], "radius": "9999px", "backdrop": "blur(2px)" },
    { "cls": "glass glass--chip", "size": [98, 38],   "radius": "9999px", "backdrop": "blur(2px)" },
    { "cls": "glass glass--card", "size": [322, 182], "radius": "28px",   "backdrop": "blur(2px)" }
  ],
  "text": [
    { "sel": "label", "color": "rgb(245, 245, 245)" },
    { "sel": "title", "color": "rgb(245, 245, 245)" }
  ]
}
```

尺寸就是 CSS 里写的 100/320/180/96 —— `.glass` 是 `box-sizing: border-box`，1px 边框算在尺寸里
（issue #29 之前不是，那时会多出 2px；上面这份数字是修之前的实测记录）。

**这个脚本只是可选的复核工具，不是使用前提。** 用这套样式本身不需要 Electron、不需要 Node。

---

## 11. 未验证

- **Safari / Firefox 观感**：`backdrop-filter` 都支持，但 `contrast()` 合成结果可能不同
- **`forced-colors: active`**：只按规范写了退化规则（退回系统色方块），没有在 Windows 真机上验过
- **200% 高 DPI 下的 1px 高光**：可能变成 2 物理像素，观感会变厚
- **同屏 20+ 玻璃元素的帧率**：没测
- **浅色玻璃 + 深色背景**：只验证了深色玻璃 + 浅色背景
- **`--glass-h: auto` 的自适应盒子**：§5 坑 6 给了配方，但没有做成示例页用例，也没有进渲染门禁

---

## 许可

**GPL-2.0**。完整许可见 `LICENSE`。

液态玻璃样式改写自 [gitee.com/greyd097/yzrt](https://gitee.com/greyd097/yzrt) 的「纯 CSS 液态玻璃」，
**那份上游是 GPL-2.0**（不是 MIT），所以这个仓库整体也必须是 GPL-2.0 —— 衍生作品不能改用更宽松的许可证。
版权行与逐条改动说明见 `THIRD-PARTY-NOTICES.md`。

> 早期版本这里写的是 MIT，是错的（issue #27）。如果你在 MIT 期间拿到过这个仓库，请按 GPL-2.0 重新理解授权范围。

---

## 附：从旧 ui-kit 迁移

仓库原名 `ui-kit`，是一个 React 组件库（`LiquidGlass` 组件 + SVG 折射引擎 + 弹簧物理）。
2026-12-08 起改为纯 CSS 技术栈仓库，**旧的 npm 包内容全部移除**。

| 旧的东西 | 现在怎么办 |
|---|---|
| `import { LiquidGlass } from '@kurumi1ksllq/ui-kit'` | 改成 `<div class="glass glass--card">`（`glass--card` 是预设之一，也可以不用预设、只保留 `.glass`）+ 引入 `styles/liquid-glass.css` |
| `import { attachLiquidGlass } from '@kurumi1ksllq/ui-kit/core'` | 直接删掉，不需要 JS |
| `@kurumi1ksllq/ui-kit/styles/glass.css` | 换成 `styles/liquid-glass.css` |
| `springValue` / `rubberBand` / `bindDrag` | 已删除；需要弹簧动画请用 `motion` 库或自己写 |
| `GLASS_PRESET` / `feDisplacementMap` | 已删除，实测无效（见 §8） |

如果你在用旧的 React 包，锁在 `ui-kit` 旧提交上即可，别升级。新版不提供 React 封装。

> `ui-kit` 这个包名只保留给历史版本；新包名是 `@kurumi1ksllq/desktop-stack`（v1.0.0 起）。
