/**
 * 拖拽绑定 + 触摸反馈
 *
 * 移植自 UI Moments (MIT) · 作者：观默 (Guanmo)
 * https://github.com/guanmo-ai/ui-moments
 *
 * 处理了手写拖拽最容易踩的四个坑：
 *  - 触摸端横向滑动要先赢过竖向滚动，否则页面会跟着滚
 *  - pointer capture，指针移出元素后仍然跟手
 *  - 采样最近 100ms 的速度，用于松手后的动量交接
 *  - SVG 子元素隐式捕获导致的拖拽卡死
 */
export declare function vibrateOnTouch(event?: {
    pointerType?: string;
} | null): void;
export interface DragCallbacks {
    start?: (event: PointerEvent) => boolean | void;
    move?: (event: PointerEvent) => void;
    end?: (event: Event, info: {
        released: boolean;
        vx: number;
        vy: number;
    }) => void;
}
export interface DragOptions {
    /** 只处理横向拖拽（纵向交给页面滚动） */
    horizontal?: boolean;
    /** 原生拖拽：不做 pointer capture，也不抢焦点 */
    native?: boolean;
}
export declare function bindDrag(handle: HTMLElement | SVGElement, { start, move, end, horizontal, native }: DragCallbacks & DragOptions): void;
//# sourceMappingURL=drag.d.ts.map