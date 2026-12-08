# Third-party notices

This project includes work derived from the following MIT-licensed source.

## yzrt · 纯 CSS 液态玻璃

- Source: https://gitee.com/greyd097/yzrt
- License: MIT
- Used in: `styles/liquid-glass.css`
- What was adapted: the pure-CSS liquid glass technique — parent-layer
  `filter: contrast()`, five-layer inset box shadows for glass thickness,
  `::before` blurred inner rim, and the 45° diagonal highlight gradient.
  Generalized here into CSS custom properties with four size presets, a
  light/dark variable override scheme, and light/dark text colors.

## 已移除、当前代码不再包含的部分

以下方案在本仓库历史里出现过，代码已全部删除；当前仓库不含它们的任何内容。

- **liquid-glass-js**（https://github.com/dashersw/liquid-glass-js，
  Copyright (c) 2025 Armagan Amcalar，MIT）：其 SVG `feDisplacementMap`
  折射方案在本机实测不渲染，见 README §8。
- **UI Moments**（https://github.com/guanmo-ai/ui-moments，Copyright (c) 观默，
  MIT）：其 React spring/drag 工具随 React 层一起移除，见 README §9。