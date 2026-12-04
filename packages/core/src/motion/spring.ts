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

const clamp = (v: number, min: number, max: number) =>
  Math.min(max, Math.max(min, v));

export function springValue(
  initial: number[],
  paint: (value: number[]) => void,
  motionEnabled: () => boolean = () => true,
): SpringValue {
  let value = initial;
  let frame = 0;

  function stop(): void {
    cancelAnimationFrame(frame);
    frame = 0;
  }

  function set(next: number[]): void {
    stop();
    value = next;
    paint(value);
  }

  function to(target: number[], velocity: number[] = []): void {
    stop();
    if (!motionEnabled()) return set(target);

    const from = value;
    const start = performance.now();

    function tick(now: number): void {
      const time = Math.max(0, now - start) / 1000;
      if (!motionEnabled() || time >= 0.48) return set(target);

      const decay = Math.exp(-15 * time);
      const cos = Math.cos(13 * time);
      const sin = Math.sin(13 * time);

      value = target.map((end, index) => {
        const distance = from[index] - end;
        const speed = clamp(velocity[index] ?? 0, -1100, 1100);
        return (
          end + decay * (distance * cos + ((speed + 15 * distance) / 13) * sin)
        );
      });

      paint(value);
      frame = requestAnimationFrame(tick);
    }

    frame = requestAnimationFrame(tick);
  }

  return {
    get value() {
      return value;
    },
    set,
    to,
    stop,
  };
}

/**
 * 橡皮筋阻尼
 *
 * 超出边界后不是硬停，而是越拖越难拖 —— "柔软边界"的关键。
 * 用在：抽屉上拉超界、滑块拖到尽头、轮播到头。
 */
export function rubberBand(
  value: number,
  min: number,
  max: number,
  limit = 28,
): number {
  const edge = clamp(value, min, max);
  const excess = (value - edge) * 0.35;
  return edge + excess / (1 + Math.abs(excess) / limit);
}
