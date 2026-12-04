/**
 * 动效预设 —— 所有弹簧参数集中在这里
 *
 * 用的是 Motion（原 framer-motion）的 bounce + duration 模型。
 * 这两个数字决定了整个产品的"手感"，换项目通常要保留。
 */
/** 默认：不过冲，落位干净。用在大多数 UI 位移 */
export const SPRING_STANDARD = {
    type: 'spring',
    bounce: 0,
    duration: 0.42,
};
/** 轻快：按钮、图标的小位移 */
export const SPRING_SNAPPY = {
    type: 'spring',
    bounce: 0.1,
    duration: 0.28,
};
/** 有弹性：手势结束、卡片抛出、dock 邻近放大 */
export const SPRING_BOUNCY = {
    type: 'spring',
    bounce: 0.22,
    duration: 0.42,
};
/** 布局共享元素（layoutId）：滑动指示块、tab 下划线 */
export const SPRING_LAYOUT = {
    type: 'spring',
    stiffness: 480,
    damping: 38,
    mass: 0.6,
};
/** 按下 / 抬起：极短，制造物理感 */
export const TAP_FEEDBACK = { scale: 0.96 };
/** 入场：淡入 + 轻微上移 */
export const FADE_UP = {
    initial: { opacity: 0, y: 8 },
    animate: { opacity: 1, y: 0 },
    exit: { opacity: 0, y: -5 },
    transition: { duration: 0.3, ease: [0.16, 1, 0.3, 1] },
};
/** 错峰入场：列表项逐个出现。间距 22ms，末项最多等 450ms */
export function staggerDelay(index, step = 0.022, max = 0.45) {
    return Math.min(index * step, max);
}
//# sourceMappingURL=presets.js.map