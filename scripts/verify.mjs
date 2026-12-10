/**
 * 仓库自检（零依赖）：确认核心交付物存在、可被直接使用
 *
 *   node scripts/verify.mjs                 # 查当前仓库
 *   node scripts/verify.mjs --root <dir>    # 查指定目录（selftest 用）
 *   node scripts/verify.mjs --list-rules    # 打印全部规则 id（selftest 用它查覆盖率）
 *
 * 输出格式是「文件:行号: 说明 [rule:<id>]」——
 * 行号必须指向真正出问题的那一行，规则 id 让 selftest 能证明「每条规则都有用例」。
 *
 * 规则实现上的两个约定（issue #42）：
 *   1. 只扫描声明区（`{` 之后、`;`/`}` 之前），不拿整份文件跑正则 ——
 *      否则 `.glass span:first-child` 会被当成「未知属性 span」。
 *   2. 需要回算行号的地方不删字符。以前先把自定义属性声明 replace 成空串再取 index，
 *      行号会偏出十几行。
 */
import { readFileSync, existsSync, readdirSync, statSync } from 'node:fs';
import { join, resolve, relative, extname } from 'node:path';

const argv = process.argv.slice(2);
const rootFlag = argv.indexOf('--root');
const root = rootFlag >= 0 ? resolve(argv[rootFlag + 1]) : join(import.meta.dirname, '..');

/** 全部规则 id。selftest 会核对每条都有注入用例，缺一条就 FAIL。 */
const RULES = [
  'required-files',
  'repo-only-files',
  'no-svg-filter-url',
  'no-transition-all',
  'has-backdrop-blur',
  'has-parent-contrast',
  'has-diagonal-inset',
  'outline-color-not-hardcoded',
  'css-braces-balanced',
  'css-known-properties',
  'theme-block-no-hardcoded-color',
  'required-css-vars',
  'drop-shadow-follows-height',
  'nested-white-space-reset',
  'demo-no-script',
  'demo-references-css',
  'demo-has-card',
  'demo-no-hardcoded-text-color',
  'demo-no-hardcoded-color',
  'no-local-paths',
  'readme-no-line-counts',
  'readme-image-exists',
  'readme-image-shipped',
  'preview-image-size',
  'license-consistency',
  'scripts-files-consistency',
  'no-shell-string-exec',
  'readme-single-electron-version',
  'glass-box-sizing',
  'no-bare-var-aliases',
];

if (argv.includes('--list-rules')) {
  for (const r of RULES) console.log(r);
  process.exit(0);
}

const failures = [];
const fail = (rule, file, line, msg) => {
  if (!RULES.includes(rule)) throw new Error(`未登记的规则 id: ${rule}`);
  failures.push(line ? `${file}:${line}: ${msg} [rule:${rule}]` : `${file}: ${msg} [rule:${rule}]`);
};

/** 把字符串下标换算成 1 起始的行号 */
const lineOf = (text, index) => text.slice(0, index).split('\n').length;

/** 注释替换成等长空格，保留偏移，方便回算行号 */
const stripComments = (css) => css.replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, ' '));

/**
 * 扫出所有「声明片段」：`{` 之后到 `;` 或 `}` 之前的文本，带绝对偏移。
 * 不进入选择器、也不把嵌套块的序言当声明。
 */
function declarations(css) {
  const out = [];
  let depth = 0;
  let segStart = 0;
  for (let i = 0; i < css.length; i++) {
    const c = css[i];
    if (c === '{') { depth++; segStart = i + 1; }
    else if (c === '}') { depth = Math.max(0, depth - 1); segStart = i + 1; }
    else if (c === ';' && depth >= 1) {
      out.push({ text: css.slice(segStart, i), offset: segStart });
      segStart = i + 1;
    }
  }
  if (depth >= 1) out.push({ text: css.slice(segStart), offset: segStart });
  return out;
}

/** 找某个前导（如 @media 或 .dark）对应的块范围 */
function blockRange(css, openBrace) {
  let depth = 0;
  for (let i = openBrace; i < css.length; i++) {
    if (css[i] === '{') depth++;
    else if (css[i] === '}' && --depth === 0) return { start: openBrace, end: i };
  }
  return null;
}

// 本文件当前用到的属性。新增属性需要在这里登记 —— 这是一次有意识的动作，
// 也是拦住 backdrop-filtr 这类拼写错误的方式（见 issue #12）。
const KNOWN_PROPERTIES = new Set([
  'align-items', 'appearance', 'backdrop-filter', 'background', 'background-color',
  'background-image', 'background-size', 'border', 'border-color', 'border-radius',
  'box-shadow', 'box-sizing', 'color', 'color-scheme', 'content', 'cursor', 'display',
  'filter', 'flex-wrap', 'font', 'gap', 'height', 'inset', 'isolation', 'justify-content',
  'left', 'margin', 'max-width', 'min-height', 'outline', 'outline-color', 'outline-offset',
  'overflow', 'overflow-wrap', 'padding', 'place-items', 'pointer-events', 'position',
  'text-align', 'text-overflow', 'top', 'transform', 'transition', 'transition-duration',
  'transition-property', 'transition-timing-function', 'user-select', 'white-space',
  'width', 'z-index',
]);
const VENDOR = /^-(webkit|moz|ms|o)-/;

const REQUIRED = ['styles/liquid-glass.css', 'examples/glass-demo.html', 'README.md', 'LICENSE', 'THIRD-PARTY-NOTICES.md', 'docs/STACK.md', 'docs/GLASS.md', 'db/db.ts', 'db/migrate.ts', 'db/gen-migrations.mjs'];
const REPO_ONLY = ['preview/glass-demo.png'];

// ---------------------------------------------------------------- 1. 必需文件
for (const rel of REQUIRED) {
  if (!existsSync(join(root, rel))) fail('required-files', rel, 0, '缺失');
}

// ---------------------------------------------------------------- 2 & 3. 样式
const CSS_REL = 'styles/liquid-glass.css';
const cssPath = join(root, CSS_REL);
if (existsSync(cssPath)) {
  const raw = readFileSync(cssPath, 'utf8');
  const css = stripComments(raw);
  const at = (rule, index, msg) => fail(rule, CSS_REL, lineOf(css, index), msg);

  // 2. 拒用的写法
  let m;
  const urlRef = /url\(\s*['"]?\s*#/g;
  while ((m = urlRef.exec(css))) at('no-svg-filter-url', m.index, '不应使用 url(#...)，SVG filter 方案实测无效');

  const transitionAll = /transition(?:-property)?\s*:\s*[^;]*\ball\b/gi;
  while ((m = transitionAll.exec(css))) at('no-transition-all', m.index, '不应使用 transition(-property): all');

  if (!/(?<![\w-])backdrop-filter\s*:\s*blur/.test(css)) {
    fail('has-backdrop-blur', CSS_REL, 0, '缺少 backdrop-filter: blur(...)');
  }

  // 「父层有 contrast」不能靠 backdrop-filter: contrast() 蒙混过关（issue #42）
  const contrastHits = [...css.matchAll(/filter\s*:\s*contrast/gi)];
  const hasParentContrast = contrastHits.some((h) => {
    const before = css.slice(Math.max(0, h.index - 12), h.index);
    return !/backdrop-\s*$/i.test(before);
  });
  if (!hasParentContrast) fail('has-parent-contrast', CSS_REL, 0, '缺少父层 filter: contrast(...)');

  if (!/inset\s+2px\s+-2px/.test(css)) {
    fail('has-diagonal-inset', CSS_REL, 0, '缺少对角硬高光 inset 阴影');
  }

  const outlineHex = /(?<![\w-])outline(?:-color)?\s*:[^;]*#[0-9a-f]{3,8}/gi;
  while ((m = outlineHex.exec(css))) at('outline-color-not-hardcoded', m.index, 'outline 颜色写死，应改用 var(--glass-focus-ring)');

  // 3a. 括号平衡
  const braces = [];
  for (let i = 0; i < css.length; i++) {
    if (css[i] === '{') braces.push(i);
    else if (css[i] === '}') {
      if (!braces.length) at('css-braces-balanced', i, '多余的 }');
      else braces.pop();
    }
  }
  for (const open of braces) at('css-braces-balanced', open, '{ 没有闭合');

  // 3b. 未知属性（只扫声明区，选择器不会误报）
  const decls = declarations(css);
  for (const d of decls) {
    const head = /^\s*([a-zA-Z-]+)\s*:/.exec(d.text);
    if (!head) continue;
    const prop = head[1];
    if (prop.startsWith('--')) continue;             // 自定义属性
    const bare = prop.replace(VENDOR, '');
    if (!KNOWN_PROPERTIES.has(bare)) {
      at('css-known-properties', d.offset + d.text.indexOf(prop),
        `未知属性 ${prop}（拼写错误？新增属性请登记到 KNOWN_PROPERTIES）`);
    }
  }

  // 3c. @media 与 .dark 块里不得写死颜色（自定义属性定义除外）
  //     逐段扫描，不删字符 —— 行号必须准确（issue #42）
  const preludes = /@media[^{]*\{|\.dark(?![\w-])[^{]*\{/g;
  while ((m = preludes.exec(css))) {
    const open = m.index + m[0].length - 1;
    const range = blockRange(css, open);
    if (!range) continue;
    const label = m[0].replace(/\{$/, '').trim();
    for (const d of decls) {
      if (d.offset <= range.start || d.offset >= range.end) continue;
      if (/^\s*--[\w-]+\s*:/.test(d.text)) continue;   // 自定义属性就是在这里定义的
      const color = /#[0-9a-f]{3,8}\b|rgba?\(/i.exec(d.text);
      if (color) {
        at('theme-block-no-hardcoded-color', d.offset + color.index,
          `${label} 块里出现写死的颜色（${color[0]}），应改用变量`);
      }
    }
  }

  // 变量必须定义（文字色/焦点环/高对比）
  for (const v of ['--glass-text', '--glass-text-muted', '--glass-focus-ring', '--glass-contrast-rim', '--glass-contrast-border']) {
    if (!new RegExp(`${v}\\s*:`).test(css)) {
      fail('required-css-vars', CSS_REL, 0, `缺少 ${v}（暗色/高对比主题下需要独立色）`);
    }
  }

  // drop-shadow 的偏移必须跟 --h 挂钩。
  // 判据：把 drop-shadow(...) 参数里的 calc(...) 全部抠掉之后，不该再剩下裸 px
  // （写死 25px 时，chip 上会被 overflow:hidden 整段裁掉，pill 上会变成可见重影）
  css.split('\n').forEach((line, i) => {
    let from = 0;
    for (;;) {
      const open = line.indexOf('drop-shadow(', from);
      if (open < 0) break;
      let depth = 0;
      let end = -1;
      for (let k = open + 'drop-shadow'.length; k < line.length; k++) {
        if (line[k] === '(') depth++;
        else if (line[k] === ')' && --depth === 0) { end = k; break; }
      }
      if (end < 0) break;
      const args = line.slice(open, end + 1).replace(/calc\([^()]*\)/g, 'calc()');
      if (/\d+px/.test(args)) {
        fail('drop-shadow-follows-height', CSS_REL, i + 1,
          `drop-shadow 里有写死的 px 偏移（${line.trim()}），应改为 calc(var(--h) * …)`);
        break;
      }
      from = end + 1;
    }
  });

  // 嵌套内容必须复位 white-space
  if (!/white-space:\s*normal/.test(css)) {
    fail('nested-white-space-reset', CSS_REL, 0, '缺少 white-space: normal 复位，嵌套结构会被祖先 nowrap 硬切');
  }

  // .glass 必须是 border-box（issue #29）：
  // content-box + 1px 边框会让 100px 的 icon 渲染成 102px，
  // 而且装了 preflight 的宿主会把它变回 100px —— 同一份文件两种尺寸。
  const glassOpen = /^\.glass\s*\{/m.exec(css);
  if (!glassOpen) {
    fail('glass-box-sizing', CSS_REL, 0, '找不到 `.glass {` 规则块');
  } else {
    const r = blockRange(css, glassOpen.index + glassOpen[0].length - 1);
    const body = r ? css.slice(r.start + 1, r.end) : '';
    if (!/(?<![\w-])box-sizing\s*:\s*border-box/.test(body)) {
      fail('glass-box-sizing', CSS_REL, lineOf(css, glassOpen.index),
        '.glass 缺少 box-sizing: border-box —— 预设尺寸会因 1px 边框多出 2px，且随宿主的 reset 漂移');
    }
  }

  // 内部短别名 --w/--h/--r/--tr 会继承进整棵子树，遮蔽宿主的同名 token（issue #34）
  for (const alias of ['--w', '--h', '--r', '--tr']) {
    const declared = new RegExp(`(?<![\\w-])${alias}\\s*:`);
    if (declared.test(css)) {
      const idx = css.search(declared);
      at('no-bare-var-aliases', idx, `定义了裸别名 ${alias}（会继承进玻璃子树，遮蔽宿主同名变量），直接用 --glass-* 即可`);
    }
    const used = new RegExp(`var\\(\\s*${alias}\\s*[,)]`);
    if (used.test(css)) {
      const idx = css.search(used);
      at('no-bare-var-aliases', idx, `使用了裸别名 var(${alias})，改用 var(--glass-*)`);
    }
  }
}

// ---------------------------------------------------------------- 4. 示例页
const HTML_REL = 'examples/glass-demo.html';
const htmlPath = join(root, HTML_REL);
if (existsSync(htmlPath)) {
  const html = readFileSync(htmlPath, 'utf8');
  if (/<script/i.test(html)) fail('demo-no-script', HTML_REL, 0, '不应依赖 JS');
  if (!/liquid-glass\.css/.test(html)) fail('demo-references-css', HTML_REL, 0, '没有引用样式');
  if (!/glass--card/.test(html)) fail('demo-has-card', HTML_REL, 0, '缺少 card 预设示例');

  // 3/6/8 位 hex 都要认，且不能把 background-color / border-color 当文字色（issue #42）
  const hardcoded = /(?<![\w-])color\s*:\s*#([0-9a-f]{3,8})\b/gi;
  const hits = [...html.matchAll(hardcoded)];
  if (hits.length) {
    const list = [...new Set(hits.map((h) => '#' + h[1]))].join(', ');
    fail('demo-no-hardcoded-text-color', HTML_REL, lineOf(html, hits[0].index),
      `${hits.length} 处文字颜色写死（${list}），应改用 var(--glass-text)`);
  }

  /* ------------------------------------------------------------
   * 任何写死的颜色（issue #62）
   *
   * 以前这条只认 `color: #hex`，于是 `box-shadow:0 0 6px rgba(0,0,0,.3)`
   * 这种内联硬编码一路绿灯 —— 而示例页自己就违反了「颜色一律走变量」。
   *
   * 判据：示例页是**使用**样式的地方，不应该出现任何字面颜色值；
   *       hex / rgb() / rgba() / hsl() / hsla() / 具名色都算。
   *      例外：`var(--x, 回退值)` 里的回退值（自定义属性的合法用法）。
   * ---------------------------------------------------------- */
  const COLOR_LITERAL = /(?:#[0-9a-f]{3,8}\b|\brgba?\([^)]*\)|\bhsla?\([^)]*\))/gi;
  const inVarFallback = (idx) => {
    // 往回找最近的 var( ，只要它还没闭合就说明这个颜色是回退值
    const before = html.slice(Math.max(0, idx - 200), idx);
    const open = before.lastIndexOf('var(');
    if (open < 0) return false;
    return before.slice(open).indexOf(')') < 0;
  };
  const colorHits = [...html.matchAll(COLOR_LITERAL)].filter((m) => !inVarFallback(m.index));
  if (colorHits.length) {
    const uniq = [...new Set(colorHits.map((h) => h[0]))].slice(0, 5).join(', ');
    fail('demo-no-hardcoded-color', HTML_REL, lineOf(html, colorHits[0].index),
      `${colorHits.length} 处写死的颜色（${uniq}），应改用 var(--glass-*)。` +
      '示例页是「使用样式」的地方，字面颜色会让暗色主题直接坏掉');
  }
}

// ---------------------------------------------------------------- 5. 路径泄漏
const TEXT_EXT = new Set(['.css', '.html', '.md', '.mjs', '.js', '.json', '.ps1', '.yml', '.yaml', '.txt']);
const SKIP_DIRS = new Set(['.git', 'node_modules', '.probe', '.render', '.verify']);
// 文档里的占位符（C:\path\to\…）与各平台默认安装路径不是"泄漏"
const PLACEHOLDER = /^[\\/]?(path[\\/]|Program|Windows[\\/])/i;
// 拆开写：否则本文件自己会被自己的规则命中
const LEAK_WORDS = ['default' + '-workspace', 'deepseek' + '-harness'];

function walk(dir, out = []) {
  for (const name of readdirSync(dir)) {
    if (SKIP_DIRS.has(name)) continue;
    const full = join(dir, name);
    const st = statSync(full);
    if (st.isDirectory()) walk(full, out);
    else if (TEXT_EXT.has(extname(name))) out.push(full);
  }
  return out;
}

if (existsSync(root)) {
  for (const file of walk(root)) {
    const rel = relative(root, file).split('\\').join('/');
    const text = readFileSync(file, 'utf8');
    const lines = text.split('\n');
    lines.forEach((line, i) => {
      // 反斜杠与正斜杠两种写法都算（issue #42：以前只认「盘符 + 反斜杠」）
      const driveRe = /\b[A-Za-z]:[\\/]/g;
      let d;
      while ((d = driveRe.exec(line))) {
        const rest = line.slice(d.index + 3);
        if (!PLACEHOLDER.test(rest)) {
          fail('no-local-paths', rel, i + 1,
            `疑似本机绝对路径 ${line.slice(d.index, d.index + 40).trim()}（文档示例请用 C:\\path\\to\\…）`);
        }
      }
      for (const word of LEAK_WORDS) {
        if (line.includes(word)) fail('no-local-paths', rel, i + 1, `泄漏本机路径片段 "${word}"`);
      }
    });
  }
}

// ---------------------------------------------------------------- 6. README
const README_REL = 'README.md';
const readmePath = join(root, README_REL);
const pkgPath = join(root, 'package.json');
const pkg = existsSync(pkgPath) ? JSON.parse(readFileSync(pkgPath, 'utf8')) : {};
const shipped = Array.isArray(pkg.files) ? pkg.files : [];

if (existsSync(readmePath)) {
  const readmeOwn = readFileSync(readmePath, 'utf8');
  // 玻璃细节已搬到 docs/GLASS.md；契约要同时覆盖两个文件，但报错行号必须落在各自的文件里
  const glassDocPath = join(root, 'docs/GLASS.md');
  const glassDoc = existsSync(glassDocPath) ? readFileSync(glassDocPath, 'utf8') : '';
  const readme = readmeOwn + "\n" + glassDoc;
  /** 契约里一处偏移 → 它实际落在哪个文件、哪一行 */
  const readmeToFile = (index) => index < readmeOwn.length
    ? { file: README_REL, line: lineOf(readmeOwn, index) }
    : { file: 'docs/GLASS.md', line: lineOf(glassDoc, index - readmeOwn.length - 1) };

  // 行数声明没有单一来源，直接禁掉
  const claims = readme.match(/\d+\s*行/g) || [];
  if (claims.length) {
    const loc = readmeToFile(readme.search(/\d+\s*行/));
    fail('readme-no-line-counts', loc.file, loc.line,
      `${claims.length} 处行数声明（${[...new Set(claims)].join(', ')}），请删掉具体数字`);
  }

  // 相对图片路径必须在发布包里，否则 npm 页会指向不存在的文件（issue #14）
  const imgRe = /!\[[^\]]*\]\(([^)\s]+)\)/g;
  let im;
  while ((im = imgRe.exec(readme))) {
    const src = im[1];
    if (/^https?:/i.test(src)) continue;
    const rel = src.replace(/^\.\//, '');
    if (!existsSync(join(root, rel))) {
      const locIm = readmeToFile(im.index);
      fail('readme-image-exists', locIm.file, locIm.line, `图片不存在：${rel}`);
      continue;
    }
    const inPackage = shipped.some((f) => rel === f || rel.startsWith(f.replace(/\/$/, '') + '/'));
    if (!inPackage) {
      const locShip = readmeToFile(im.index);
      fail('readme-image-shipped', locShip.file, locShip.line,
        `图片 ${rel} 不在 package.json 的 files 里，发布后会指向不存在的文件（用绝对 URL 或加进 files）`);
    }
  }

  // 验证环境只能有一个口径（issue #44 / #56）。
  //
  // 以前这条只扫 README.md + docs/GLASS.md，docs/STACK.md 从不检查 ——
  // 结果 STACK.md 里的 45.3.3 与 README 的 45.7.0 长期并存、CI 全绿（issue #56）。
  //
  // 但「全仓只能出现一个 Electron 版本号」是错的规则：实测记录写的是**当时**跑出来的版本，
  // 强行改成选型版本就等于伪造证据。所以现在的判据是：
  //   「选型口径」只有一个 —— 即 STACK.md §6 那行「版本已核实」里写的版本。
  //   其他位置的版本号只有在**同时写明是当时实测**时才算合法。
  const evRe = /Electron\s+(\d+\.\d+\.\d+)/g;
  const docsToScan = [
    README_REL,
    'docs/STACK.md',
    'docs/GLASS.md',
    'styles/liquid-glass.css',
  ].filter((rel) => existsSync(join(root, rel)));

  // 选型口径：从 STACK.md 的「版本已核实」行里取 electron 的版本
  let canonicalElectron = null;
  const stackPath = join(root, 'docs/STACK.md');
  if (existsSync(stackPath)) {
    const stackText = readFileSync(stackPath, 'utf8');
    const verifiedLine = stackText.split('\n').find((l) => /版本已核实/.test(l));
    if (verifiedLine) {
      const m = /electron\s*\**\s*(\d+\.\d+\.\d+)/i.exec(verifiedLine);
      if (m) canonicalElectron = m[1];
    }
  }
  if (!canonicalElectron) {
    fail('readme-single-electron-version', 'docs/STACK.md', 0,
      '找不到选型口径：docs/STACK.md 里的「版本已核实」行应当写明 electron 的锁定版本');
  } else {
    for (const rel of docsToScan) {
      const text = readFileSync(join(root, rel), 'utf8');
      const lines = text.split('\n');
      lines.forEach((line, i) => {
        for (const m of line.matchAll(evRe)) {
          if (m[1] === canonicalElectron) continue;
          // 合法例外：同一行明确交代了「当时实测」，不冒充选型口径
          if (/当时(为|实测)|历史实测/.test(line)) continue;
          fail('readme-single-electron-version', rel, i + 1,
            `Electron ${m[1]} 与选型口径 ${canonicalElectron} 不一致；` +
            `若这是历史实测记录，请在该行写明「当时为 Electron ${m[1]}」，否则改成 ${canonicalElectron}`);
        }
      });
    }
  }
}

// ---------------------------------------------------------------- 7. 预览图
const pngPath = join(root, 'preview/glass-demo.png');
if (existsSync(pngPath)) {
  const size = readFileSync(pngPath).length;
  if (size < 10000) fail('preview-image-size', 'preview/glass-demo.png', 0, `太小（${size} 字节），可能是空图`);
} else if (existsSync(join(root, '.git'))) {
  for (const rel of REPO_ONLY) fail('repo-only-files', rel, 0, '源码仓库里缺失');
}

// ---------------------------------------------------------------- 8. 许可证（issue #27）
{
  const licensePath = join(root, 'LICENSE');
  const noticesPath = join(root, 'THIRD-PARTY-NOTICES.md');
  const declared = (pkg.license ?? '').trim();
  if (!declared) {
    fail('license-consistency', 'package.json', 0, '缺少 license 字段');
  }
  if (existsSync(licensePath) && declared) {
    const firstLine = readFileSync(licensePath, 'utf8').split('\n')[0].trim();
    // MIT 的 LICENSE 首行是 "MIT License"，GPL-2.0 是 "GNU GENERAL PUBLIC LICENSE"
    const expect = declared === 'MIT' ? /^MIT License$/i : declared.startsWith('GPL') ? /^GNU GENERAL PUBLIC LICENSE$/i : null;
    if (expect && !expect.test(firstLine)) {
      fail('license-consistency', 'LICENSE', 1,
        `LICENSE 首行是「${firstLine}」，与 package.json 声明的 ${declared} 不一致`);
    }
  }
  if (existsSync(noticesPath)) {
    const notices = readFileSync(noticesPath, 'utf8');
    const lines = notices.split('\n');
    lines.forEach((line, i) => {
      // 上游实际许可是什么就写什么；把 GPL 写成 MIT 是违约分发的直接证据
      if (/^\s*-\s*License:\s*MIT/i.test(line)) {
        fail('license-consistency', 'THIRD-PARTY-NOTICES.md', i + 1,
          `这里把上游声明成 MIT（${line.trim()}），但本仓库正在使用的那份上游许可是 GPL-2.0`);
      }
    });
    if (declared === 'GPL-2.0' && !/Copyright\s+\(c\)/.test(notices)) {
      fail('license-consistency', 'THIRD-PARTY-NOTICES.md', 0, 'GPL-2.0 要求保留上游版权行，这里一条都没有');
    }
  }
}

// ---------------------------------------------------------------- 9. 打包自洽（issue #37）
{
  // scripts 里每条 `node <file>` 必须指向真实存在的文件，否则装完包跑就是 ENOENT
  for (const [name, cmd] of Object.entries(pkg.scripts ?? {})) {
    const m = /^node\s+(\S+)/.exec(cmd);
    if (!m) continue;
    const rel = m[1].replace(/^\.\//, '');
    if (!existsSync(join(root, rel))) {
      fail('scripts-files-consistency', 'package.json', 0, `scripts.${name} 指向不存在的 ${rel}`);
      continue;
    }
    const inPackage = shipped.some((f) => rel === f || rel.startsWith(f.replace(/\/$/, '') + '/'));
    if (!inPackage) {
      fail('scripts-files-consistency', 'package.json', 0,
        `scripts.${name} 用到的 ${rel} 不在 files 里，安装后会 ENOENT`);
    }
  }
  // 被 import 的本地模块也要在包里
  for (const file of walk(root).filter((f) => f.endsWith('.mjs'))) {
    const rel = relative(root, file).split('\\').join('/');
    if (!shipped.some((f) => rel === f || rel.startsWith(f.replace(/\/$/, '') + '/'))) continue;
    for (const im of readFileSync(file, 'utf8').matchAll(/from\s+'(\.\.?\/[^']+)'/g)) {
      const target = join(file, '..', im[1]);
      if (!existsSync(target)) continue;
      const trel = relative(root, target).split('\\').join('/');
      if (!shipped.some((f) => trel === f || trel.startsWith(f.replace(/\/$/, '') + '/'))) {
        fail('scripts-files-consistency', 'package.json', 0,
          `${rel} 引用了 ${trel}，但它不在 files 里`);
      }
    }
  }
}

// ---------------------------------------------------------------- 10. 不许拼 shell（issue #38）
{
  const scriptsDir = join(root, 'scripts');
  if (existsSync(scriptsDir)) {
    for (const file of walk(scriptsDir).filter((f) => /\.(mjs|js)$/.test(f))) {
      const rel = relative(root, file).split('\\').join('/');
      readFileSync(file, 'utf8').split('\n').forEach((line, i) => {
        if (/\bexecSync\s*\(/.test(line) && !/^\s*(\*|\/\/)/.test(line)) {
          fail('no-shell-string-exec', rel, i + 1,
            '用了 execSync（拼字符串走 shell）；改成 execFileSync/spawnSync 的数组参数');
        }
      });
    }
  }
}

// ---------------------------------------------------------------- 汇总
if (failures.length) {
  console.error(`[verify] ${failures.length} 处问题`);
  for (const f of failures) console.error('  - ' + f);
  process.exit(1);
}

console.log(`[verify] OK — ${REQUIRED.length + 1} 个必需文件齐全，${RULES.length} 条规则全部通过`);
