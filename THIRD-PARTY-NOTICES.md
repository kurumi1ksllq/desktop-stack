# Third-party notices

This project includes work derived from the following source. **The derived
work is distributed under the same license as the original (GPL-2.0), and this
repository as a whole is therefore GPL-2.0** — see `LICENSE`.

## yzrt · 纯 CSS 液态玻璃

- Source: https://gitee.com/greyd097/yzrt （目录 `纯CSS液态玻璃/`）
- License: **GPL-2.0**（上游仓库根目录的 `LICENSE` 是 GPL v2 全文；
  Gitee API 也返回 `"license": "GPL-2.0"`）
- Used in: `styles/liquid-glass.css`
- What was adapted: the pure-CSS liquid glass technique — parent-layer
  `filter: contrast()`, five-layer inset box shadows for glass thickness,
  `::before` blurred inner rim, and the 45° diagonal highlight gradient.
  Generalized here into CSS custom properties with four size presets, a
  light/dark variable override scheme, and light/dark text colors.

### 版权行

上游仓库的 `LICENSE` 是 GPL-2.0 标准全文，**没有**单独列出作者版权行。
按 Gitee 账号署名：

```
Copyright (c) greyd097        (https://gitee.com/greyd097/yzrt)
Copyright (c) 2026 kurumi1ksllq   (本仓库的改写与通用化部分)
```

> 早期版本这里写的是 `License: MIT`，是错的：上游是 GPL-2.0，
> 把它按 MIT 分发属于违约。见 issue #27。

## 已移除、当前代码不再包含的部分

以下方案在本仓库历史里出现过，代码已全部删除；当前仓库不含它们的任何内容。

- **liquid-glass-js**（https://github.com/dashersw/liquid-glass-js，
  Copyright (c) 2025 Armagan Amcalar，MIT）：其 SVG `feDisplacementMap`
  折射方案在本机实测不渲染，见 README §8。
- **UI Moments**（https://github.com/guanmo-ai/ui-moments，Copyright (c) 观默，
  MIT）：其 React spring/drag 工具随 React 层一起移除，见 README §9。
