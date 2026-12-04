# Third-party notices

This project includes code adapted from the following MIT-licensed sources.

## liquid-glass-js

- Source: https://github.com/dashersw/liquid-glass-js
- Copyright (c) 2025 Armagan Amcalar
- License: MIT
- Used in: `packages/core/src/glass/refraction.ts`
- What was adapted: the refraction displacement field formulas
  (edge/rim/base falloff, corner boost, ripple) and the encode-with-bias step.

## UI Moments

- Source: https://github.com/guanmo-ai/ui-moments
- Copyright (c) 观默 (Guanmo)
- License: MIT
- Used in: `packages/core/src/motion/spring.ts`, `packages/core/src/motion/drag.ts`
- What was adapted: the analytic spring sampler, rubber-band damping,
  and the pointer-drag binding including touch gesture disambiguation.
