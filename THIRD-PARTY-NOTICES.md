# Third-party notices

本仓库**已不再包含任何 GPL 代码**。视觉层换成 lens-ui（<https://github.com/kurumi1ksllq/lens-ui>，MIT）之后，
原先改编自 GPL-2.0 上游的 `styles/liquid-glass.css` 已整体删除，
因此本仓库整体从 **GPL-2.0 改为 MIT**（见 `LICENSE`）。

> 为什么这是一次许可证变更：旧版 `styles/liquid-glass.css` 改编自
> `gitee.com/greyd097/yzrt` 的「纯 CSS 液态玻璃」，上游是 **GPL-2.0**，
> 会传染——那份文件在仓库里，整个仓库就必须 GPL-2.0。
> 删除它之后传染源消失，本仓库可自主选择许可证。详见 issue #27 与原
> `THIRD-PARTY-NOTICES.md`（git 历史可查）。

---

## 当前依赖的外部工作

| 组件 | 来源 | 许可证 | 怎么用 |
| --- | --- | --- | --- |
| lens-ui（`@lens/core` 源码包；`@lens/css` / `@lens/react` 产物） | <https://github.com/kurumi1ksllq/lens-ui>（原 design-system） | **MIT** | 玻璃材质、WebGL 舞台、18 个控件 |
| `shadcn/ui` | https://ui.shadcn.com | **MIT** | 表单、弹层、表格、布局等基础件 |
| Tailwind CSS v4 | https://tailwindcss.com | **MIT** | 样式引擎 |
| `node:sqlite` / Drizzle ORM | Node 内建 / https://orm.drizzle.team | MIT / Apache-2.0 | 数据层 |

`db/` 目录里的桥接与迁移器是本仓库自己写的，不改编自第三方。

---

## 已移除、当前代码不再包含的部分

以下内容在仓库历史里出现过，代码已全部删除，**当前仓库不含它们的任何内容**。

### 1. yzrt · 纯 CSS 液态玻璃（GPL-2.0）

- 来源：https://gitee.com/greyd097/yzrt （目录 `纯CSS液态玻璃/`）
- 许可证：**GPL-2.0**
- 曾经在：`styles/liquid-glass.css`（437 行 / 17836 字节）
- 删除原因：GPL-2.0 会传染，与闭源产品不兼容。视觉层改用 MIT 的 `@lens/core`。

### 2. liquid-glass-js（MIT）

- 来源：https://github.com/dashersw/liquid-glass-js
- 作者：Copyright (c) 2025 Armagan Amcalar
- 许可证：MIT
- 删除原因：其 SVG `feDisplacementMap` 折射方案在本机实测不渲染
  （四组参数变体全部无效，对照组证明 Chromium 支持该 CSS 属性，
  问题出在烘焙的位移贴图本身）。

### 3. UI Moments（MIT）

- 来源：https://github.com/guanmo-ai/ui-moments
- 作者：Copyright (c) 观默
- 许可证：MIT
- 删除原因：其 React spring/drag 工具随旧 React 层一起移除。

---

## 关于 `styles/` 目录

`styles/liquid-glass.css` 删除后，这个目录已不存在。

如果你是从旧版迁移过来的，把引用换成：

```diff
- @import "./styles/liquid-glass.css";
+ @import "@lens/css/lens.css";   /* 纯 CSS+JS 产物；React 用 @import "@lens/react/styles.css"; */
```

装法（从 GitHub 仓库 clone 后 `pnpm add file:../lens-ui/dist/css` 或 `file:../lens-ui/dist/react`）见 [`docs/LENS-UI.md`](docs/LENS-UI.md) §5.1；迁移对照表见同文 §6。
