import { useEffect, useRef } from 'react';
import {
  attachLiquidGlass,
  type GlassConfig,
  type GlassHandle,
} from '@kurumi1ksllq/ui-kit-core';

/**
 * 把一个元素的 backdrop 换成真折射。
 *
 * 内部用 ResizeObserver 跟踪元素尺寸、监听窗口 resize（防抖 180ms）。
 * 卸载时释放共享的 SVG filter，不会泄漏。
 */
export function useGlass<T extends HTMLElement>(
  config?: Partial<GlassConfig>,
  enabled = true,
): React.RefObject<T | null> {
  const ref = useRef<T | null>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el || !enabled) return;

    const handle: GlassHandle = attachLiquidGlass(el, config);
    return () => handle.destroy();
    // config 变化不应触发重建：传对象字面量会导致每帧重建。
    // 需要动态调参时，改 CSS 变量而不是改这里。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled]);

  return ref;
}
