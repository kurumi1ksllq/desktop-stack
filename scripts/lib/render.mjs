/**
 * 零依赖浏览器渲染：找一个 Chromium 内核浏览器，用 DevTools Protocol 打开本地页面，
 * 取计算样式 + 截图。不需要 Electron，也不需要 playwright/puppeteer。
 *
 * 浏览器查找顺序：
 *   1. --browser <path> / 环境变量 CHROME_PATH
 *   2. 各平台常见安装路径（Edge / Chrome / Chromium）
 */
import { spawn } from 'node:child_process';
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

class CDP {
  constructor(url) {
    this.url = url;
    this.id = 0;
    this.pending = new Map();
  }

  async open() {
    this.ws = new WebSocket(this.url);
    await new Promise((resolve, reject) => {
      this.ws.addEventListener('open', resolve, { once: true });
      this.ws.addEventListener('error', () => reject(new Error('CDP WebSocket 连接失败')), { once: true });
    });
    this.ws.addEventListener('message', (ev) => {
      const msg = JSON.parse(ev.data);
      const slot = this.pending.get(msg.id);
      if (!slot) return;
      this.pending.delete(msg.id);
      msg.error ? slot.reject(new Error(JSON.stringify(msg.error))) : slot.resolve(msg.result);
    });
  }

  send(method, params = {}) {
    const id = ++this.id;
    this.ws.send(JSON.stringify({ id, method, params }));
    return new Promise((resolve, reject) => this.pending.set(id, { resolve, reject }));
  }

  close() {
    try { this.ws.close(); } catch {}
  }
}

/**
 * 打开浏览器 → 依次渲染若干场景 → 回调拿到 { png, measure }。
 * 每个场景可指定 prefers-color-scheme / prefers-contrast 等媒体特性。
 */
export async function withRenderedScenes({ browserPath, pageUrl, width = 1064, height = 555, scenes, onScene }) {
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

  const cleanup = () => {
    try { proc.kill(); } catch {}
    try { rmSync(profile, { recursive: true, force: true }); } catch {}
  };

  let cdp;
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
    return { browser: version.Browser, executable: exe };
  } finally {
    if (cdp) cdp.close();
    cleanup();
  }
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
  const rect = (el) => { const b = el.getBoundingClientRect(); return [Math.round(b.width), Math.round(b.height)]; };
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
    chipTextGapBottom: chip && chipSpan ? Math.round(chip.getBoundingClientRect().bottom - chipSpan.getBoundingClientRect().bottom) : null,
    hintWhiteSpace: hint ? cs(hint, 'white-space') : null,
    hintScrollW: hint ? hint.scrollWidth : null,
    hintClientW: hint ? hint.clientWidth : null,
    glassCount: document.querySelectorAll('.glass').length,
    focusRing: (() => {
      // pill 是 role=button + tabindex=0，用它在真实键盘路径上取焦点环颜色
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
