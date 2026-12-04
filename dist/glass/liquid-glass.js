import { jsx as _jsx } from "react/jsx-runtime";
import { useGlass } from './use-glass.js';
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
export function LiquidGlass({ tier = 'panel', blurRadius = 1, refraction, as: Tag = 'div', className, style, children, ref, }) {
    // chip 档不挂折射：批量出现的小件上烘焙贴图太贵
    const useRefraction = tier !== 'chip';
    const glassRef = useGlass({ blurRadius, ...refraction }, useRefraction);
    const setRef = (node) => {
        glassRef.current = node;
        if (typeof ref === 'function')
            ref(node);
        else if (ref)
            ref.current = node;
    };
    return (_jsx(Tag, { ref: setRef, className: ['lg', `lg--${tier}`, className].filter(Boolean).join(' '), style: style, children: children }));
}
//# sourceMappingURL=liquid-glass.js.map