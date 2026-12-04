# UI Kit

液态玻璃面板 + 弹簧动效 + 中性暗色令牌，用于 Electron / React 桌面应用。

**零业务耦合**，多项目共用。

---

## 里面有什么

单个包，装一次全都有：

| 目录 | 内容 | 依赖 |
|---|---|---|
| `src/core` | 弹簧物理、橡皮筋阻尼、拖拽绑定、SVG 折射引擎 | 无（纯 TS + DOM） |
| `src/glass` | `LiquidGlass` 组件 + `useGlass` hook | React 19 |
| `src/styles` | 设计令牌、玻璃样式、中性暗色主题 | CSS |
| `src/motion` | 动效预设（弹簧参数集中在这） | 无 |

### 液态玻璃是真折射，不是模糊

用 `feDisplacementMap` 按像素位移背景：**中心保持清晰，边缘强烈弯折**。这跟 `backdrop-filter: blur()` 做出来的磨砂玻璃是两种东西。

| | 磨砂玻璃 | 液态玻璃 |
|---|---|---|
| 手段 | `blur(14px)` | 位移贴图 |
| 中心 | 一片糊 | 保持清晰 |
| 边缘 | 也是糊 | 强烈弯折 |
| 观感 | 蒙了一层雾 | 一块有厚度的玻璃 |

**只用 Chromium 渲染。** Electron 天然满足；出 Web 版会自动降级成磨砂玻璃。

---

## 安装

```bash
pnpm add github:kurumi1ksllq/ui-kit#v0.2.1
```

或者本地开发时用 `file:` 引用，改完立刻生效：

```json
{ "dependencies": { "@kurumi1ksllq/ui-kit": "file:../ui-kit" } }
```

---

## 快速开始

```ts
// main.tsx —— 顺序不能错
import '@kurumi1ksllq/ui-kit/styles/tokens.css';        // 令牌先
import '@kurumi1ksllq/ui-kit/styles/themes/neutral.css'; // 主题
import '@kurumi1ksllq/ui-kit/styles/glass.css';          // 玻璃层后
```

```html
<!-- 暗色 -->
<html class="theme-neutral dark">
```

```tsx
import { LiquidGlass } from '@kurumi1ksllq/ui-kit';

export function Toolbar() {
  return (
    <LiquidGlass tier="panel" style={{ padding: 12 }}>
      <div className="lg-inset">内容</div>
    </LiquidGlass>
  );
}
```

---

## 四档层级

| tier | 用在哪 | 折射 |
|---|---|---|
| `chip` | 徽章、标签、列表里批量出现的 | ❌ 只有模糊 |
| `panel` | 卡片、顶栏、dock | ✅ 完整 | 
| `menu` | 下拉、气泡 | ✅ + 洗白，保证文字可读 |
| `modal` | 对话框 | ✅ + 毛玻璃层 |

```tsx
<LiquidGlass tier="chip">进行中</LiquidGlass>
<LiquidGlass tier="menu">…</LiquidGlass>
```

---

## 四条铁律

踩过才知道，每条都有人栽过。

### ① 玻璃的子元素不能有背景和边框

```tsx
// ❌ 不透明填充会盖住折射
<LiquidGlass><div className="bg-card">…</div></LiquidGlass>

// ✅ 用 lg-inset 清除，或者干脆不设
<LiquidGlass><div className="lg-inset">…</div></LiquidGlass>
```

### ② 背景必须有东西可折

玻璃显示的是**背后的内容**。背后一片纯色，它就退化成一块灰方块，然后你会想去加模糊——越加越糟。

**先确认页面在不放玻璃时有内容**（文字、图片、网格），再放玻璃。

### ③ 玻璃本身无彩色

着色是 `oklch(1 0 0 / 7%)` → `2%`，纯白无彩。一旦给 tint 染色，会和背后透上来的颜色打架，面板发浑发脏。

### ④ 同屏玻璃数量上限 8 个

每个折射面要烘焙一张位移贴图。列表里的小件一律用 `tier="chip"`。

---

## 调参

| 想要 | 改哪 |
|---|---|
| 折射更强/更弱 | `LiquidGlass` 的 `refraction={{ rimIntensity }}` |
| 更磨砂 | `blurRadius` 调到 8–14（但就不"液态"了） |
| 换配色 | 只改 `styles/tokens.css` 和 `styles/themes/` |
| 换圆角 | 改 `--radius-*` |

**位移量是视口宽度的比例**：`rimIntensity: 0.03` 在 1440px 屏幕上约等于 43px 位移。超过 0.05 会把面板内容搅乱。

---

## 动效预设

```ts
import { SPRING_STANDARD, SPRING_BOUNCY, SPRING_LAYOUT, FADE_UP } from '@kurumi1ksllq/ui-kit';

<motion.div transition={SPRING_SNAPPY} />
<motion.span layoutId="pill" transition={SPRING_LAYOUT} />
```

用的是 [Motion](https://motion.dev)（原 framer-motion）的 `bounce + duration` 模型。

---

## 本地预览（Ladle）

```bash
pnpm install
pnpm ladle
```

打开 http://localhost:6100，左侧能看到全部 stories：

| story | 看什么 |
|---|---|
| `liquid-glass--refraction-vs-blur` | 真折射 vs 纯模糊，并排对比 |
| `liquid-glass--panel` | 完整折射，看边缘弯折 |
| `liquid-glass--all-tiers` | 四档并排 |
| `liquid-glass--chip` / `menu` / `modal` | 各档单独看 |

> pnpm 11 用 `allowBuilds`（旧版是 `onlyBuiltDependencies`）放行 `esbuild`/`@swc/core`/`msw` 的构建脚本，
> 配置在 `pnpm-workspace.yaml`。不加这一项，`ladle` 启动时的依赖校验会失败。

---

## 许可

MIT。

折射的位移场公式转写自 [dashersw/liquid-glass-js](https://github.com/dashersw/liquid-glass-js)（MIT，© 2025 Armagan Amcalar）。

弹簧与拖拽逻辑移植自 [UI Moments](https://github.com/guanmo-ai/ui-moments)（MIT，© 观默 Guanmo）。
