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

const SVG_NS = 'http://www.w3.org/2000/svg';

/** 烘焙贴图的超采样倍数。边缘只有 1–2px，1× 会被浏览器重采样成一片模糊 */
const SUPERSAMPLE = 2;
/** 贴图最长边上限（超采样后）。大面板的中间区是平的，不需要 2× 精度 */
const MAX_MAP_EDGE = 1400;
/** 高斯模糊 stdDeviation 与 blurRadius 的换算系数（拟合上游 13-tap 卷积） */
const BLUR_STD_PER_RADIUS = 0.35;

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

export const GLASS_PRESET: GlassConfig = {
  /* 液态玻璃 = 强折射 + 低霜化。
     霜化(blurRadius)是"磨砂玻璃"的手段，加大会把弯折糊掉，
     正好丢掉"液态"的特征。这里压到 1，让弯折可见。 */
  /* 位移量是「视口宽度」的比例：0.03 × 1440px ≈ 43px。
     之前 0.062 相当于 89px，会把整个面板内容搅乱。
     这里降到既能看见弯折、又不破坏内部可读性。 */
  edgeIntensity: 0.017,
  rimIntensity: 0.030,
  baseIntensity: 0.006,
  edgeDistance: 0.55,
  rimDistance: 1.9,       // 衰减更快 → 只影响边缘 1–2px
  baseDistance: 0.2,
  cornerBoost: 0.075,
  rippleEffect: 0.18,
  blurRadius: 1,          // 2 → 1，霜化降到最低
  warp: false,
};

function clampByte(v: number): number {
  return Math.max(0, Math.min(255, Math.round(v)));
}

/** 把计算出的 border-radius（px 或 %）解析成 CSS 像素 */
function resolveRadius(computed: string, w: number, h: number): number {
  const value = parseFloat(computed) || 0;
  return computed.trim().endsWith('%')
    ? (value / 100) * Math.min(w, h)
    : value;
}

/**
 * 烘焙位移贴图
 * 返回 data URL 和 feDisplacementMap 需要的 scale
 */
function buildDisplacementMap(
  w: number,
  h: number,
  radius: number,
  pageW: number,
  pageH: number,
  cfg: GlassConfig,
): { mapUrl: string; scale: number } {
  const ss = Math.max(0.25, Math.min(SUPERSAMPLE, MAX_MAP_EDGE / Math.max(w, h)));
  const bw = Math.max(1, Math.round(w * ss));
  const bh = Math.max(1, Math.round(h * ss));
  const r = radius * ss;
  const minDim = Math.min(w, h);
  const dxs = new Float32Array(bw * bh);
  const dys = new Float32Array(bw * bh);
  let maxAbs = 0;

  for (let py = 0; py < bh; py++) {
    for (let px = 0; px < bw; px++) {
      const cx = (px + 0.5) / bw;
      const cy = (py + 0.5) / bh;

      // 到圆角矩形边缘的有符号距离（超采样 px → CSS px）
      const tx = Math.abs(px + 0.5 - bw / 2) - (bw / 2 - r);
      const ty = Math.abs(py + 0.5 - bh / 2) - (bh / 2 - r);
      const outside = Math.hypot(Math.max(tx, 0), Math.max(ty, 0));
      const inside = Math.min(Math.max(tx, ty), 0);
      const distPx = Math.max(-(outside + inside - r), 0) / ss;

      // 三条指数衰减：边缘、内圈、基底
      const edgeFall = Math.exp(-distPx * cfg.edgeDistance);
      const rimFall = Math.exp(-distPx * cfg.rimDistance);
      const baseFall = 1 - Math.exp(-distPx * cfg.baseDistance);
      const baseComponent = cfg.warp ? baseFall * cfg.baseIntensity : 0;
      const total =
        baseComponent + edgeFall * cfg.edgeIntensity + rimFall * cfg.rimIntensity;

      // texcoord 空间的圆角矩形法线
      let nx = cx - 0.5;
      let ny = cy - 0.5;
      const len = Math.hypot(nx, ny);
      if (len > 0) {
        nx /= len;
        ny /= len;
      }

      // 四角额外加强，让圆角处有透镜感
      const cornerNorm =
        Math.max(Math.min(cx, 1 - cx), Math.min(cy, 1 - cy)) * minDim;
      const corner = Math.exp(-cornerNorm * 0.3) * cfg.cornerBoost;

      // 沿边缘的波纹
      const ripple = Math.sin((distPx / minDim) * 25) * cfg.rippleEffect * rimFall;

      // 法线方向 × (折射 + 角落加强) + 垂直方向 × 波纹
      const fx = (nx * (total + corner) - ny * ripple) * pageW;
      const fy = (ny * (total + corner) + nx * ripple) * pageH;

      const i = py * bw + px;
      dxs[i] = fx;
      dys[i] = fy;
      maxAbs = Math.max(maxAbs, Math.abs(fx), Math.abs(fy));
    }
  }

  const scale = Math.max(maxAbs * 2, 1e-4);
  // feDisplacementMap 把字节 b 解码为 scale*(b/255-0.5)，
  // 而 128/255 ≠ 0.5，所以"朴素中性值 128"会让整个中间偏移 scale/510 px。
  // 预先减掉这个偏差，保证零位移处真的不动。
  const bias = scale * (128 / 255 - 0.5);

  const canvas = document.createElement('canvas');
  canvas.width = bw;
  canvas.height = bh;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('[glass] canvas 2d 不可用');
  const image = ctx.createImageData(bw, bh);
  const data = image.data;
  for (let i = 0; i < bw * bh; i++) {
    data[i * 4] = clampByte(255 * (0.5 + (dxs[i] - bias) / scale));
    data[i * 4 + 1] = clampByte(255 * (0.5 + (dys[i] - bias) / scale));
    data[i * 4 + 2] = 128;
    data[i * 4 + 3] = 255;
  }
  ctx.putImageData(image, 0, 0);

  return { mapUrl: canvas.toDataURL('image/png'), scale };
}

/* ============================================================
 * filter 共享
 * 同尺寸的卡片会命中同一个 key，一份 filter 给多个元素用
 * ============================================================ */
interface FilterEntry {
  id: string;
  node: SVGFilterElement;
  refs: number;
}

const filters = new Map<string, FilterEntry>();
let defsSvg: SVGSVGElement | null = null;
let seq = 0;

function ensureDefs(): SVGSVGElement {
  if (!defsSvg || !defsSvg.isConnected) {
    const svg = document.createElementNS(SVG_NS, 'svg');
    svg.setAttribute('width', '0');
    svg.setAttribute('height', '0');
    svg.setAttribute('aria-hidden', 'true');
    svg.style.position = 'absolute';
    svg.style.pointerEvents = 'none';
    const defs = document.createElementNS(SVG_NS, 'defs');
    svg.appendChild(defs);
    document.body.appendChild(svg);
    defsSvg = svg;
  }
  return defsSvg;
}

function acquireFilter(
  key: string,
  w: number,
  h: number,
  radius: number,
  pageW: number,
  pageH: number,
  cfg: GlassConfig,
): FilterEntry {
  const cached = filters.get(key);
  // 共享 defs 被移除过的话，url(#id) 会静默失效、面板变空白
  if (cached && cached.node.isConnected) {
    cached.refs++;
    return cached;
  }
  if (cached) filters.delete(key);

  const { mapUrl, scale } = buildDisplacementMap(w, h, radius, pageW, pageH, cfg);
  const id = `lg-${++seq}`;

  const filter = document.createElementNS(SVG_NS, 'filter');
  filter.setAttribute('id', id);
  // 边缘像素要采样到 scale/2 之外的背景，再叠上模糊扩散。
  // 区域不够会把这些像素裁成透明 —— 四角会先出问题。
  const marginPx = scale / 2 + 3 * cfg.blurRadius * BLUR_STD_PER_RADIUS;
  const mx = (marginPx / w) * 100;
  const my = (marginPx / h) * 100;
  filter.setAttribute('x', `${-mx}%`);
  filter.setAttribute('y', `${-my}%`);
  filter.setAttribute('width', `${100 + 2 * mx}%`);
  filter.setAttribute('height', `${100 + 2 * my}%`);
  filter.setAttribute('color-interpolation-filters', 'sRGB');

  const feImage = document.createElementNS(SVG_NS, 'feImage');
  feImage.setAttribute('href', mapUrl);
  feImage.setAttribute('x', '0');
  feImage.setAttribute('y', '0');
  // 贴图是超采样的，这里按元素尺寸铺回 1×
  feImage.setAttribute('width', String(w));
  feImage.setAttribute('height', String(h));
  feImage.setAttribute('preserveAspectRatio', 'none');
  feImage.setAttribute('result', 'map');

  const feDisplacement = document.createElementNS(SVG_NS, 'feDisplacementMap');
  feDisplacement.setAttribute('in', 'SourceGraphic');
  feDisplacement.setAttribute('in2', 'map');
  feDisplacement.setAttribute('scale', String(scale));
  feDisplacement.setAttribute('xChannelSelector', 'R');
  feDisplacement.setAttribute('yChannelSelector', 'G');
  feDisplacement.setAttribute('result', 'displaced');

  const feBlur = document.createElementNS(SVG_NS, 'feGaussianBlur');
  feBlur.setAttribute('in', 'displaced');
  feBlur.setAttribute('stdDeviation', String(cfg.blurRadius * BLUR_STD_PER_RADIUS));

  filter.append(feImage, feDisplacement, feBlur);
  ensureDefs().querySelector('defs')!.appendChild(filter);

  const entry: FilterEntry = { id, node: filter, refs: 1 };
  filters.set(key, entry);
  return entry;
}

function releaseFilter(key: string): void {
  const entry = filters.get(key);
  if (!entry) return;
  entry.refs--;
  if (entry.refs <= 0) {
    entry.node.remove();
    filters.delete(key);
  }
}

/* ============================================================
 * 引擎检测
 * 注意：不能用 @supports —— Safari 会解析 url(#filter) 但什么都不画，
 *      特性查询会报告成功，然后面板变空白。
 * ============================================================ */
function supportsSvgBackdropFilter(): boolean {
  const uaData = (navigator as unknown as { userAgentData?: { brands?: { brand: string }[] } })
    .userAgentData;
  if (uaData?.brands) {
    return uaData.brands.some((b) =>
      /Chromium|Google Chrome|Microsoft Edge/i.test(b.brand),
    );
  }
  return /Chrome\//.test(navigator.userAgent);
}

/* ============================================================
 * 主入口
 * ============================================================ */

export interface GlassHandle {
  destroy(): void;
}

export function attachLiquidGlass(
  el: HTMLElement,
  config?: Partial<GlassConfig>,
): GlassHandle {
  if (!supportsSvgBackdropFilter()) {
    // 不支持就什么都不做，CSS 里的 blur() 兜底继续生效
    return { destroy() {} };
  }

  const cfg: GlassConfig = { ...GLASS_PRESET, ...config };
  let currentKey = '';
  let frame = 0;
  let disposed = false;

  function render(): void {
    if (disposed || !el.isConnected) return;

    const rect = el.getBoundingClientRect();
    const w = Math.round(rect.width);
    const h = Math.round(rect.height);
    if (w === 0 || h === 0) return;

    const cs = getComputedStyle(el);
    const radius = Math.min(
      resolveRadius(cs.borderTopLeftRadius, w, h),
      Math.min(w, h) / 2,
    );

    // 位移是视口比例的，所以窗口尺寸变了必须重建
    const pageW = window.innerWidth;
    const pageH = window.innerHeight;

    const key = [w, h, radius, pageW, pageH, JSON.stringify(cfg)].join('|');
    if (key === currentKey) return;

    if (currentKey) releaseFilter(currentKey);
    currentKey = key;

    const entry = acquireFilter(key, w, h, radius, pageW, pageH, cfg);
    el.style.backdropFilter = `url(#${entry.id})`;
    (el.style as unknown as Record<string, string>).webkitBackdropFilter =
      `url(#${entry.id})`;
  }

  function scheduleRender(): void {
    if (frame) return;
    frame = requestAnimationFrame(() => {
      frame = 0;
      render();
    });
  }

  const ro = new ResizeObserver(scheduleRender);
  ro.observe(el);

  let resizeTimer = 0;
  function onWindowResize(): void {
    window.clearTimeout(resizeTimer);
    // 拖窗口时每帧重烘焙所有贴图太重，防抖一下
    resizeTimer = window.setTimeout(scheduleRender, 180);
  }
  window.addEventListener('resize', onWindowResize);

  render();

  return {
    destroy() {
      disposed = true;
      ro.disconnect();
      window.removeEventListener('resize', onWindowResize);
      window.clearTimeout(resizeTimer);
      if (frame) cancelAnimationFrame(frame);
      if (currentKey) releaseFilter(currentKey);
      el.style.backdropFilter = '';
      (el.style as unknown as Record<string, string>).webkitBackdropFilter = '';
    },
  };
}
