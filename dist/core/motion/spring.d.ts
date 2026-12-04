/**
 * 弹簧值（解析解，任意帧率都正确）
 *
 * 移植自 UI Moments (MIT) · 作者：观默 (Guanmo)
 * https://github.com/guanmo-ai/ui-moments
 *
 * 比常见的逐帧积分好在：
 *  - 用解析解而不是累加，掉帧/切后台回来位置依然正确
 *  - 支持多轴（x/y 分开算，不会互相拖累）
 *  - 支持传入释放速度，手势交接无接缝
 *  - 中断时从当前视觉位置继续，不跳回起点
 */
export interface SpringValue {
    readonly value: number[];
    set(next: number[]): void;
    to(target: number[], velocity?: number[]): void;
    stop(): void;
}
export declare function springValue(initial: number[], paint: (value: number[]) => void, motionEnabled?: () => boolean): SpringValue;
/**
 * 橡皮筋阻尼
 *
 * 超出边界后不是硬停，而是越拖越难拖 —— "柔软边界"的关键。
 * 用在：抽屉上拉超界、滑块拖到尽头、轮播到头。
 */
export declare function rubberBand(value: number, min: number, max: number, limit?: number): number;
//# sourceMappingURL=spring.d.ts.map