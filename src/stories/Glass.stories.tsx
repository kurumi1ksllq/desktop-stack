import type { ReactNode } from 'react';
import { LiquidGlass } from '../glass/liquid-glass';

import '../styles/tokens.css';
import '../styles/themes/neutral.css';
import '../styles/glass.css';
import './setup.css';

export default { title: 'Liquid Glass' };

/** 提供一个有内容的背景，玻璃才有东西可折 */
function Stage({
  pattern = 'radial',
  children,
}: {
  pattern?: 'radial' | 'ring' | 'stripe';
  children: ReactNode;
}) {
  return (
    <div className="story-stage lg-scope theme-neutral dark">
      <div className="story-mesh" />
      <div className={`story-pat story-pat--${pattern}`} />
      <div className="story-content">{children}</div>
    </div>
  );
}

const Row = ({ children }: { children: ReactNode }) => (
  <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap', alignItems: 'center' }}>
    {children}
  </div>
);

/** panel：默认档。卡片、顶栏、dock 用这个 */
export const Panel = () => (
  <Stage pattern="radial">
    <div className="story-label">tier=&#34;panel&#34; · 完整折射</div>
    <LiquidGlass tier="panel" style={{ padding: 22, maxWidth: 420 }}>
      <div className="lg-inset">
        <div style={{ fontSize: 15, fontWeight: 620, color: 'oklch(0.99 0 0)', letterSpacing: '-.01em' }}>
          素材库
        </div>
        <div style={{ fontSize: 12, color: 'oklch(0.7 0 0)', marginTop: 4 }}>
          24 个素材 · 按最近修改排序
        </div>
        <div style={{ height: 1, background: 'oklch(1 0 0 / 8%)', margin: '14px 0' }} />
        <div style={{ fontSize: 12.5, color: 'oklch(0.78 0 0)', lineHeight: 1.9 }}>
          中心区域你还能看清背后的放射线，<br />
          但到了边缘就被掰弯了 —— 这就是折射。
        </div>
      </div>
    </LiquidGlass>
    <div className="story-note">
      注意看左右边缘：背后的放射线被压成尖锥状。中间保持清晰。
      如果只是 <code>backdrop-filter: blur()</code>，边缘会是糊的而不是弯的。
    </div>
  </Stage>
);

/** chip：小件，只有模糊没有折射 */
export const Chip = () => (
  <Stage pattern="stripe">
    <div className="story-label">tier=&#34;chip&#34; · 无折射</div>
    <Row>
      {[
        { t: '进行中', c: 'oklch(0.78 0.12 160)' },
        { t: '评审中', c: 'oklch(0.82 0.12 85)' },
        { t: '已延期', c: 'oklch(0.75 0.14 40)' },
        { t: '归档', c: 'oklch(0.7 0 0)' },
      ].map((x) => (
        <LiquidGlass
          key={x.t}
          tier="chip"
          style={{ padding: '4px 11px', fontSize: 11, color: x.c }}
        >
          {x.t}
        </LiquidGlass>
      ))}
    </Row>
    <div className="story-note">
      小件不挂折射：每个折射面要烘焙一张位移贴图，列表里几十个 chip 全用会掉帧。
      <code>tier=&#34;chip&#34;</code> 只保留模糊和边缘高光。
    </div>
  </Stage>
);

/** menu：下拉、气泡，重模糊 + 洗白 */
export const Menu = () => (
  <Stage pattern="ring">
    <div className="story-label">tier=&#34;menu&#34; · 重模糊 + 洗白</div>
    <LiquidGlass tier="menu" style={{ width: 210, padding: 6 }}>
      {['重命名', '复制链接', '移动到…', '归档'].map((t) => (
        <div
          key={t}
          className="lg-inset"
          style={{
            padding: '8px 10px',
            borderRadius: 7,
            fontSize: 12.5,
            color: 'oklch(0.82 0 0)',
          }}
        >
          {t}
        </div>
      ))}
    </LiquidGlass>
    <div className="story-note">
      菜单浮在任意内容上，必须保证文字可读。所以它牺牲透明度换了一层洗白 ——
      这是规范里 menu 档存在的唯一理由，不要「修」回普通玻璃。
    </div>
  </Stage>
);

/** modal：对话框，额外毛玻璃 */
export const Modal = () => (
  <Stage pattern="ring">
    <div className="story-label">tier=&#34;modal&#34; · 额外毛玻璃层</div>
    <LiquidGlass tier="modal" style={{ padding: 20, width: 320 }}>
      <div className="lg-inset">
        <div style={{ fontSize: 14.5, fontWeight: 620, color: 'oklch(0.99 0 0)' }}>
          确认删除？
        </div>
        <div style={{ fontSize: 12.5, color: 'oklch(0.72 0 0)', marginTop: 8, lineHeight: 1.7 }}>
          这个操作不可撤销。对话框背后通常还有滚动内容，所以额外加了一层毛玻璃。
        </div>
        <div style={{ display: 'flex', gap: 8, marginTop: 16, justifyContent: 'flex-end' }}>
          <button
            style={{
              padding: '6px 14px', borderRadius: 8, fontSize: 12,
              border: '1px solid oklch(1 0 0 / 14%)',
              background: 'transparent', color: 'oklch(0.85 0 0)',
              fontFamily: 'inherit', cursor: 'pointer',
            }}
          >
            取消
          </button>
          <button
            style={{
              padding: '6px 14px', borderRadius: 8, fontSize: 12,
              border: 0, background: 'oklch(0.97 0 0)', color: 'oklch(0.14 0 0)',
              fontWeight: 560, fontFamily: 'inherit', cursor: 'pointer',
            }}
          >
            删除
          </button>
        </div>
      </div>
    </LiquidGlass>
  </Stage>
);

/** 四档并排对比 */
export const AllTiers = () => (
  <Stage pattern="stripe">
    <div className="story-label">四档并排</div>
    <Row>
      {(['chip', 'panel', 'menu', 'modal'] as const).map((tier) => (
        <LiquidGlass
          key={tier}
          tier={tier}
          style={{
            padding: tier === 'chip' ? '5px 12px' : 16,
            width: tier === 'chip' ? 'auto' : 168,
            fontSize: 11.5,
            color: 'oklch(0.82 0 0)',
          }}
        >
          <div className="lg-inset" style={{ fontSize: 11, letterSpacing: '.04em' }}>
            {tier}
          </div>
        </LiquidGlass>
      ))}
    </Row>
    <div className="story-note">
      <code>chip</code> 只模糊 · <code>panel</code> 完整折射 ·
      <code>menu</code> 加重洗白 · <code>modal</code> 再加毛玻璃。
    </div>
  </Stage>
);

/** 真折射 vs 纯模糊 */
export const RefractionVsBlur = () => (
  <Stage pattern="stripe">
    <div className="story-label">真折射 vs 纯模糊</div>
    <Row>
      <div style={{ textAlign: 'center' }}>
        <LiquidGlass tier="panel" style={{ width: 180, height: 110 }} />
        <div style={{ fontSize: 10.5, color: 'oklch(0.62 0 0)', marginTop: 8, letterSpacing: '.06em' }}>
          折射（本库）
        </div>
      </div>
      <div style={{ textAlign: 'center' }}>
        <div
          style={{
            width: 180, height: 110, borderRadius: 16,
            border: '1px solid oklch(1 0 0 / 12%)',
            background: 'oklch(1 0 0 / 7%)',
            backdropFilter: 'blur(6px)',
            WebkitBackdropFilter: 'blur(6px)',
            boxShadow: 'inset 0 1px 0 oklch(1 0 0 / 50%)',
          }}
        />
        <div style={{ fontSize: 10.5, color: 'oklch(0.62 0 0)', marginTop: 8, letterSpacing: '.06em' }}>
          纯 blur（gitee 那种）
        </div>
      </div>
    </Row>
    <div className="story-note">
      左边边缘的条纹被掰弯且有方向性；右边只是变糊，边缘仍是直的。
      这是「液态」和「磨砂」的分界。
    </div>
  </Stage>
);
