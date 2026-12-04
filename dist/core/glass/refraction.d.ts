/**
 * 真·液态玻璃折射
 *
 * 移植自 dashersw/liquid-glass-js (MIT, © 2025 Armagan Amcalar)
 * 经 DSH liquid-glass skill 整理为框架无关流程
 *
 * 原理：CSS 没有"折射"这个原语。
 *      用 feDisplacementMap —— 它按第二张图的通道值移动每个像素。
 *      所以我们按元素尺寸烘焙一张位移贴图：
 *        边缘 1–2px 内偏移最大，中间完全不变（warp:false）
 *      再把它挂到 backdrop-filter 上。
 *
 * 因为用的是 backdrop-filter，SourceGraphic 是元素背后的实时页面，
 * 所以滚动、切主题、动画都自动跟随，不需要重新截图。
 */
export interface GlassConfig {
    edgeIntensity: number;
    rimIntensity: number;
    baseIntensity: number;
    edgeDistance: number;
    rimDistance: number;
    baseDistance: number;
    cornerBoost: number;
    rippleEffect: number;
    blurRadius: number;
    warp: boolean;
}
export declare const GLASS_PRESET: GlassConfig;
export interface GlassHandle {
    destroy(): void;
}
export declare function attachLiquidGlass(el: HTMLElement, config?: Partial<GlassConfig>): GlassHandle;
//# sourceMappingURL=refraction.d.ts.map