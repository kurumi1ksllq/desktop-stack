/**
 * 动效预设 —— 所有弹簧参数集中在这里
 *
 * 用的是 Motion（原 framer-motion）的 bounce + duration 模型。
 * 这两个数字决定了整个产品的"手感"，换项目通常要保留。
 */
/** 默认：不过冲，落位干净。用在大多数 UI 位移 */
export declare const SPRING_STANDARD: {
    type: "spring";
    bounce: number;
    duration: number;
};
/** 轻快：按钮、图标的小位移 */
export declare const SPRING_SNAPPY: {
    type: "spring";
    bounce: number;
    duration: number;
};
/** 有弹性：手势结束、卡片抛出、dock 邻近放大 */
export declare const SPRING_BOUNCY: {
    type: "spring";
    bounce: number;
    duration: number;
};
/** 布局共享元素（layoutId）：滑动指示块、tab 下划线 */
export declare const SPRING_LAYOUT: {
    type: "spring";
    stiffness: number;
    damping: number;
    mass: number;
};
/** 按下 / 抬起：极短，制造物理感 */
export declare const TAP_FEEDBACK: {
    scale: number;
};
/** 入场：淡入 + 轻微上移 */
export declare const FADE_UP: {
    initial: {
        opacity: number;
        y: number;
    };
    animate: {
        opacity: number;
        y: number;
    };
    exit: {
        opacity: number;
        y: number;
    };
    transition: {
        duration: number;
        ease: readonly [0.16, 1, 0.3, 1];
    };
};
/** 错峰入场：列表项逐个出现。间距 22ms，末项最多等 450ms */
export declare function staggerDelay(index: number, step?: number, max?: number): number;
//# sourceMappingURL=presets.d.ts.map