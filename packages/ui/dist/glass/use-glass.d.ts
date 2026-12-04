import { type GlassConfig } from '@kurumi1ksllq/ui-kit-core';
/**
 * 把一个元素的 backdrop 换成真折射。
 *
 * 内部用 ResizeObserver 跟踪元素尺寸、监听窗口 resize（防抖 180ms）。
 * 卸载时释放共享的 SVG filter，不会泄漏。
 */
export declare function useGlass<T extends HTMLElement>(config?: Partial<GlassConfig>, enabled?: boolean): React.RefObject<T | null>;
//# sourceMappingURL=use-glass.d.ts.map