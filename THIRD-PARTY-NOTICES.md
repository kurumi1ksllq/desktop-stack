# Third-party notices

This project includes work derived from the following MIT-licensed sources.

## yzrt · 纯 CSS 液态玻璃

- Source: https://gitee.com/greyd097/yzrt
- License: MIT
- Used in: `styles/liquid-glass.css`
- What was adapted: the pure-CSS liquid glass technique — parent-layer
  `filter: contrast()`, five-layer inset box shadows for glass thickness,
  `::before` blurred inner rim, and the 45° diagonal highlight gradient.
  Generalized here into CSS custom properties with four size presets and a
  light/dark variable override scheme.

## liquid-glass-js

- Source: https://github.com/dashersw/liquid-glass-js
- Copyright (c) 2025 Armagan Amcalar
- License: MIT
- Historical reference only. The SVG `feDisplacementMap` approach from this
  library was tested and found not to render on the target platform; it has
  been removed from this repository. Documented in README §8.

## UI Moments

- Source: https://github.com/guanmo-ai/ui-moments
- Copyright (c) 观默 (Guanmo)
- License: MIT
- Historical reference only. The React spring/drag helpers that used to ship
  here were removed together with the React layer. Documented in README §9.
