import type { CSSProperties, ElementType, ReactNode, Ref } from 'react';
import type { GlassConfig } from '@kurumi1ksllq/ui-kit-core';
export type GlassTier = 'chip' | 'panel' | 'menu' | 'modal';
export interface LiquidGlassProps {
    /**
     * 层级。对应四种使用场景：
     *  - chip  徽章、标签、列表里批量出现的，只有模糊没有折射
     *  - panel 卡片、顶栏、dock（默认）
     *  - menu  下拉、气泡：重模糊 + 洗白，保证文字可读
     *  - modal 对话框：额外毛玻璃层
     */
    tier?: GlassTier;
    /**
     * 霜化程度。
     *  液态玻璃取 1（默认），磨砂玻璃取 8–14。
     *  加大会把弯折糊掉，正好丢掉"液态"的特征。
     */
    blurRadius?: number;
    /** 其余折射参数，一般不用动 */
    refraction?: Partial<GlassConfig>;
    /** 渲染成什么标签，默认 div */
    as?: ElementType;
    className?: string;
    style?: CSSProperties;
    children?: ReactNode;
    ref?: Ref<HTMLElement>;
}
/**
 * 液态玻璃面板。
 *
 * 重要：里面的子元素不能有自己的背景和边框，
 * 否则会盖住折射。用 `lg-inset` 清除，或者干脆不设。
 *
 * ```tsx
 * <LiquidGlass tier="panel">
 *   <div className="lg-inset">…</div>
 * </LiquidGlass>
 * ```
 */
export declare function LiquidGlass({ tier, blurRadius, refraction, as: Tag, className, style, children, ref, }: LiquidGlassProps): import("react").JSX.Element;
//# sourceMappingURL=liquid-glass.d.ts.map