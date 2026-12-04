import type { CSSProperties, ElementType, ReactNode, Ref } from 'react';
import type { GlassConfig } from '@kurumi1ksllq/ui-kit-core';
import { useGlass } from './use-glass';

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
export function LiquidGlass({
  tier = 'panel',
  blurRadius = 1,
  refraction,
  as: Tag = 'div',
  className,
  style,
  children,
  ref,
}: LiquidGlassProps) {
  // chip 档不挂折射：批量出现的小件上烘焙贴图太贵
  const useRefraction = tier !== 'chip';
  const glassRef = useGlass<HTMLElement>(
    { blurRadius, ...refraction },
    useRefraction,
  );

  const setRef = (node: HTMLElement | null) => {
    (glassRef as { current: HTMLElement | null }).current = node;
    if (typeof ref === 'function') ref(node);
    else if (ref) (ref as { current: HTMLElement | null }).current = node;
  };

  return (
    <Tag
      ref={setRef}
      className={['lg', `lg--${tier}`, className].filter(Boolean).join(' ')}
      style={style}
    >
      {children}
    </Tag>
  );
}
