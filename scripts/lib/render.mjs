/**
 * 零依赖浏览器渲染：找一个 Chromium 内核浏览器，用 DevTools Protocol 打开本地页面，
 * 取计算样式 + 截图。不需要 Electron，也不需要 playwright/puppeteer。
 *
 * 浏览器查找顺序：
 *   1. --browser <path> / 环境变量 CHROME_PATH
 *   2. 各平台常见安装路径（Edge / Chrome / Chromium）
 *
 * 两个健壮性约定（issue #40）：
 *   - 每条 CDP 命令都有超时。没有超时的话，浏览器半死时 await 永不 settle，
 *     finally 也跑不到，CI 会一直挂到 6 小时上限。
 *   - 临时 profile 要等到进程真的退出、并且带重试地删；删不掉必须出声，
 *     否则每次运行静默漏 10MB（本机实测漏了 223MB 而脚本照旧 exit 0）。
 */
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const CANDIDATES = [
  process.env.CHROME_PATH,
  process.env.EDGE_PATH,
  // Windows
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
  'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
  // macOS
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
  '/Applications/Chromium.app/Contents/MacOS/Chromium',
  // Linux
  '/usr/bin/google-chrome',
  '/usr/bin/google-chrome-stable',
  '/usr/bin/chromium',
  '/usr/bin/chromium-browser',
  '/snap/bin/chromium',
];

export function findBrowser(explicit) {
  const list = [explicit, ...CANDIDATES].filter(Boolean);
  for (const p of list) {
    if (p && existsSync(p)) return p;
  }
  throw new Error(
    '找不到 Chromium 内核浏览器。用 --browser <path> 或 CHROME_PATH 指定，\n' +
      'CI 里可以用 browser-actions/setup-chrome 提供 chrome-path。'
  );
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** 全局 WebSocket 是 Node 22 才默认有的；20.x 上根本不存在（issue #39） */
function assertWebSocket() {
  if (typeof WebSocket !== 'function') {
    throw new Error(
      `当前 Node ${process.version} 没有全局 WebSocket（需要 Node >= 22）。\n` +
        'package.json 的 engines 已经声明了这一点；升级 Node 后重试。'
    );
  }
}

const CMD_TIMEOUT_MS = 20000;

class CDP {
  constructor(url) {
    this.url = url;
    this.id = 0;
    this.pending = new Map();
  }

  async open() {
    this.ws = new WebSocket(this.url);
    await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('CDP WebSocket 连接超时（10s）')), 10000);
      this.ws.addEventListener('open', () => { clearTimeout(timer); resolve(); }, { once: true });
      this.ws.addEventListener('error', () => {
        clearTimeout(timer);
        reject(new Error('CDP WebSocket 连接失败'));
      }, { once: true });
    });
    this.ws.addEventListener('message', (ev) => {
      const msg = JSON.parse(ev.data);
      const slot = this.pending.get(msg.id);
      if (!slot) return;
      this.pending.delete(msg.id);
      msg.error ? slot.reject(new Error(JSON.stringify(msg.error))) : slot.resolve(msg.result);
    });
  }

  send(method, params = {}, timeoutMs = CMD_TIMEOUT_MS) {
    const id = ++this.id;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`CDP ${method} 超时（${timeoutMs}ms 没有响应）`));
      }, timeoutMs);
      this.pending.set(id, {
        resolve: (v) => { clearTimeout(timer); resolve(v); },
        reject: (e) => { clearTimeout(timer); reject(e); },
      });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }

  close() {
    try { this.ws.close(); } catch {}
    for (const [, slot] of this.pending) slot.reject(new Error('CDP 连接已关闭'));
    this.pending.clear();
  }
}

/** 杀掉浏览器进程树并删掉临时 profile；删不掉返回 removed:false（调用方据此报错） */
async function cleanupBrowser(proc, profile) {
  try { proc.kill(); } catch {}

  // Windows 上 kill() 不带走子进程，profile 会被子进程继续占着 —— 按 PID 精确杀整棵树
  if (process.platform === 'win32' && proc.pid) {
    try {
      spawnSync('taskkill', ['/PID', String(proc.pid), '/T', '/F'], { stdio: 'ignore' });
    } catch {}
  }

  for (let i = 0; i < 20 && proc.exitCode === null; i++) await sleep(100);

  for (let attempt = 0; attempt < 10; attempt++) {
    try {
      rmSync(profile, { recursive: true, force: true });
      return { profile, removed: true, attempts: attempt + 1 };
    } catch {
      await sleep(200);
    }
  }
  console.warn(`[render] 警告：临时 profile 没删掉，请手动清理：${profile}`);
  return { profile, removed: false, attempts: 10 };
}

/**
 * 打开浏览器 → 依次渲染若干场景 → 回调拿到 { png, measure }。
 * 每个场景可指定 prefers-color-scheme / prefers-contrast 等媒体特性。
 *
 * 返回值里的 `cleanup` 说明临时目录有没有删干净 —— 调用方应当据此让失败可见。
 */
export async function withRenderedScenes({ browserPath, pageUrl, width = 1064, height = 555, scenes, onScene }) {
  assertWebSocket();
  const exe = findBrowser(browserPath);
  const profile = mkdtempSync(join(tmpdir(), 'glass-render-'));
  const port = 9400 + Math.floor(Math.random() * 400);
  const proc = spawn(exe, [
    '--headless=new',
    `--remote-debugging-port=${port}`,
    '--remote-allow-origins=*',
    '--disable-gpu',
    '--hide-scrollbars',
    '--no-first-run',
    '--no-default-browser-check',
    '--disable-extensions',
    // CI 容器里常见的两个坑：没有 user namespace、/dev/shm 太小
    ...(process.env.CI ? ['--no-sandbox', '--disable-dev-shm-usage'] : []),
    `--user-data-dir=${profile}`,
    'about:blank',
  ], { stdio: 'ignore' });

  let cdp;
  let result;
  try {
    let version;
    for (let i = 0; i < 60; i++) {
      try {
        const res = await fetch(`http://127.0.0.1:${port}/json/version`);
        if (res.ok) { version = await res.json(); break; }
      } catch {}
      await sleep(250);
    }
    if (!version) throw new Error('浏览器没有在 15s 内开放 CDP 端口');

    const targets = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
    const page = targets.find((t) => t.type === 'page');
    if (!page) throw new Error('找不到可用的页面 target');

    cdp = new CDP(page.webSocketDebuggerUrl);
    await cdp.open();
    await cdp.send('Page.enable');
    await cdp.send('Runtime.enable');
    await cdp.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });

    for (const scene of scenes) {
      await cdp.send('Emulation.setEmulatedMedia', { features: scene.features ?? [] });
      await cdp.send('Page.navigate', { url: pageUrl });
      await sleep(scene.settleMs ?? 1000);
      if (scene.afterLoad) {
        await cdp.send('Runtime.evaluate', { expression: scene.afterLoad });
        await sleep(150);
      }
      const evaluated = await cdp.send('Runtime.evaluate', {
        expression: 'window.__probe()',
        returnByValue: true,
        awaitPromise: false,
      });
      if (evaluated.exceptionDetails) {
        throw new Error(`场景 ${scene.name} 取数失败：${JSON.stringify(evaluated.exceptionDetails)}`);
      }
      const shot = await cdp.send('Page.captureScreenshot', { format: 'png' });
      await onScene({
        name: scene.name,
        measure: evaluated.result.value,
        png: Buffer.from(shot.data, 'base64'),
      });
    }
    result = { browser: version.Browser, executable: exe };
  } finally {
    if (cdp) cdp.close();
    const cleanup = await cleanupBrowser(proc, profile);
    if (result) result.cleanup = cleanup;
  }
  return result;
}

/** 注入到页面里的取数函数：只读计算样式与几何，不改任何东西 */
export const PROBE_SOURCE = `
window.__probe = () => {
  const cs = (el, prop) => getComputedStyle(el).getPropertyValue(prop);
  const root = getComputedStyle(document.documentElement);
  const chip = document.querySelector('.glass--chip');
  const chipSpan = chip && chip.querySelector('span');
  const card = document.querySelector('.glass--card');
  const hint = card && card.querySelector('.hint');
  const pill = document.querySelector('.glass--pill');
  const pillSpan = pill && pill.querySelector('span');
  const icon = document.querySelector('.glass--icon');
  const title = card && card.querySelector('.title');
  const sub = card && card.querySelector('.sub');
  const inlineIcon = card && card.querySelector('.inline-icon');
  const rect = (el) => { const b = el.getBoundingClientRect(); return [Math.round(b.width), Math.round(b.height)]; };
  const box = (el) => { const b = el.getBoundingClientRect();
    return [Math.round(b.left), Math.round(b.top), Math.round(b.width), Math.round(b.height)]; };

  // —— issue #31：父层 filter 会把 position: fixed 变成「相对 stage 定位」——
  // 这里现场造一个 fixed 元素量一下，用来锁住 README 里写的那条结论。
  const stage = document.querySelector('.glass-stage');
  let fixedIsViewportRelative = null;
  if (stage) {
    const probe = document.createElement('div');
    probe.style.cssText = 'position:fixed;left:0;top:0;width:1px;height:1px;visibility:hidden';
    stage.appendChild(probe);
    const b = probe.getBoundingClientRect();
    fixedIsViewportRelative = Math.abs(b.left) < 1 && Math.abs(b.top) < 1;
    probe.remove();
  }

  // —— issue #28：父层 contrast 会把文字色夹向端点 ——
  // 按 c' = clamp(contrast*(brightness*c) - 0.5*contrast + 0.5, 0, 1) 算一遍，
  // 看主/次文字渲染后还分不分得开。
  const hex = (s) => {
    const t = String(s).trim().replace('#', '');
    const n = t.length === 3 ? t.split('').map((c) => c + c).join('') : t;
    return [0, 2, 4].map((i) => parseInt(n.slice(i, i + 2), 16) / 255);
  };
  const contrast = parseFloat(root.getPropertyValue('--glass-contrast')) || 3;
  const bright = parseFloat(root.getPropertyValue('--glass-brightness')) || 0.9;
  const survive = (v) => {
    const c = hex(v)[0];
    return Math.min(1, Math.max(0, contrast * (bright * c) - 0.5 * contrast + 0.5));
  };
  const tText = root.getPropertyValue('--glass-text');
  const tMuted = root.getPropertyValue('--glass-text-muted');

  return {
    dark: matchMedia('(prefers-color-scheme: dark)').matches,
    contrastMore: matchMedia('(prefers-contrast: more)').matches,
    contrastRim: root.getPropertyValue('--glass-contrast-rim').trim(),
    pageBg: cs(document.body, 'background-color'),
    borderColor: card ? cs(card, 'border-top-color') : null,
    cardBoxShadow: card ? cs(card, 'box-shadow').slice(0, 160) : null,
    chipFilter: chipSpan ? cs(chipSpan, 'filter') : null,
    pillFilter: pillSpan ? cs(pillSpan, 'filter') : null,
    chipBox: chip ? rect(chip) : null,
    iconBox: icon ? rect(icon) : null,
    iconBoxSizing: icon ? cs(icon, 'box-sizing') : null,
    cardCursor: card ? cs(card, 'cursor') : null,
    inlineIconW: inlineIcon ? Math.round(inlineIcon.getBoundingClientRect().width) : null,
    fixedIsViewportRelative,
    textSurvived: { text: survive(tText), muted: survive(tMuted) },
    titleBox: title ? box(title) : null,
    subBox: sub ? box(sub) : null,
    // 可聚焦的玻璃元素必须都是原生 button（issue #32）
    interactiveTagOk: Array.from(document.querySelectorAll('.glass'))
      .filter((el) => el.tabIndex >= 0 || el.getAttribute('role') === 'button')
      .every((el) => el.tagName === 'BUTTON'),
    chipTextGapBottom: chip && chipSpan ? Math.round(chip.getBoundingClientRect().bottom - chipSpan.getBoundingClientRect().bottom) : null,
    hintWhiteSpace: hint ? cs(hint, 'white-space') : null,
    hintScrollW: hint ? hint.scrollWidth : null,
    hintClientW: hint ? hint.clientWidth : null,
    glassCount: document.querySelectorAll('.glass').length,
    focusRing: (() => {
      // pill 现在是原生 button，用它在真实键盘路径上取焦点环颜色
      const btn = document.querySelector('.glass--pill');
      if (!btn) return null;
      btn.focus();
      const v = cs(btn, 'outline-color');
      btn.blur();
      return v;
    })(),
  };
};
`;
