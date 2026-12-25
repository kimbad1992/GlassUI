#!/usr/bin/env node
// GlassomUI Design System Conformance Checker
// Usage: node skills/glassomui/scripts/check-ui.mjs <path-to-html-or-url>
import {createRequire} from 'node:module';
import {createReadStream, existsSync, statSync} from 'node:fs';
import {createServer} from 'node:http';
import {basename, dirname, extname, resolve} from 'node:path';

const require = createRequire(resolve('package.json'));
const {chromium} = require(process.env.PLAYWRIGHT_MODULE || 'playwright');

const target = process.argv[2];
if (!target) {
  console.error('Usage: node check-ui.mjs <html-file-or-url>');
  process.exit(2);
}

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.webp': 'image/webp',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.woff2': 'font/woff2',
};

async function startStaticServer(filePath) {
  const rootDir = dirname(filePath);
  const server = createServer((req, res) => {
    const reqPath = decodeURIComponent((req.url || '/').split('?')[0]);
    const safePath = resolve(rootDir, '.' + (reqPath === '/' ? '/' + basename(filePath) : reqPath));
    if (!safePath.startsWith(rootDir) || !existsSync(safePath) || !statSync(safePath).isFile()) {
      res.writeHead(404);
      res.end('Not Found');
      return;
    }
    res.writeHead(200, {'Content-Type': MIME[extname(safePath).toLowerCase()] || 'application/octet-stream'});
    createReadStream(safePath).pipe(res);
  });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const {port} = server.address();
  return {server, url: `http://127.0.0.1:${port}/${encodeURIComponent(basename(filePath))}`};
}

let server = null;
let url = target;
if (!/^https?:\/\//i.test(target)) {
  const fullPath = resolve(target);
  if (!existsSync(fullPath)) {
    console.error(`File not found: ${fullPath}`);
    process.exit(2);
  }
  const started = await startStaticServer(fullPath);
  server = started.server;
  url = started.url;
}

function parseRgba(str) {
  const m = str && str.match(/rgba?\(\s*([\d.]+)\s*[, ]\s*([\d.]+)\s*[, ]\s*([\d.]+)(?:\s*[,/]\s*([\d.]+))?\s*\)/i);
  if (!m) return null;
  return {r: +m[1], g: +m[2], b: +m[3], a: m[4] === undefined ? 1 : +m[4]};
}

async function auditViewport(browser, label, width, height) {
  const page = await browser.newPage({
    viewport: {width, height},
    deviceScaleFactor: width < 500 ? 2 : 1,
    isMobile: width < 500,
    hasTouch: width < 500,
    reducedMotion: 'reduce',
    locale: 'ko-KR',
    serviceWorkers: 'block',
  });
  const errors = [];
  page.on('pageerror', e => errors.push(`pageerror: ${e.message}`));
  await page.goto(url, {waitUntil: 'domcontentloaded'});
  await page.evaluate(() => document.fonts?.ready);
  await page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));

  const report = await page.evaluate(() => {
    const violations = [];
    const root = document.querySelector('[data-xg-root]');
    if (!root) {
      violations.push('Missing [data-xg-root] — GlassomUI.mount() was not initialized.');
      return {version: null, render: null, violations};
    }
    const rootStyle = getComputedStyle(root);
    const version = rootStyle.getPropertyValue('--xg-ds-version').trim().replace(/^["']|["']$/g, '');
    const render = root.dataset.xgRender || '';
    if (!version) {
      violations.push('Missing --xg-ds-version token — load glassomui-tokens.css or glassomui-all.css.');
    }
    const veil = parseFloat(rootStyle.getPropertyValue('--xg-veil')) || 0;

    // 1. Horizontal overflow check
    const overflow = document.documentElement.scrollWidth - window.innerWidth;
    if (overflow > 1) {
      violations.push(`Horizontal overflow detected (+${overflow}px).`);
    }

    const visible = el => {
      if (!el || el.closest('[hidden], dialog:not([open])')) return false;
      const r = el.getBoundingClientRect();
      return r.width > 0 && r.height > 0 && getComputedStyle(el).visibility !== 'hidden';
    };
    const labelOf = el => {
      const id = el.id ? '#' + el.id : '';
      const cls = typeof el.className === 'string' && el.className.trim() ? '.' + el.className.trim().split(/\s+/).slice(0, 2).join('.') : '';
      return `${el.tagName.toLowerCase()}${id}${cls}`;
    };
    const alphaOf = bg => {
      if (!bg || bg === 'transparent') return 0;
      const m = bg.match(/rgba?\(\s*[\d.]+\s*[, ]\s*[\d.]+\s*[, ]\s*[\d.]+(?:\s*[,/]\s*([\d.]+))?\s*\)/i);
      return m ? (m[1] === undefined ? 1 : parseFloat(m[1])) : 0;
    };

    // 2. Forbidden opaque background or duplicate backdrop-filter on glass surfaces
    if (render === 'lens') {
      for (const el of root.querySelectorAll('[data-xg-pane], [data-xg-float]')) {
        if (!visible(el)) continue;
        // Skip nested pane inside another pane (intentionally highlighted) or active pressed quick tile
        if (el.parentElement?.closest('[data-xg-pane], [data-xg-float]')) continue;
        if (el.closest('[aria-pressed="true"]') && el.classList.contains('xg-quick-tile')) continue;
        const cs = getComputedStyle(el);
        const bf = cs.backdropFilter || cs.webkitBackdropFilter || 'none';
        if (bf && bf !== 'none') {
          violations.push(`Forbidden CSS backdrop-filter (${bf}) on glass surface ${labelOf(el)} — double blur breaks optics & 120fps.`);
        }
        const a = alphaOf(cs.backgroundColor);
        if (veil < 0.8 && a >= 0.85) {
          violations.push(`Forbidden opaque background (${cs.backgroundColor}) covering glass surface ${labelOf(el)}.`);
        }
      }
    }

    // 3. Canonical touch target minimum (>= 44px) on official interactive components
    const interactiveSel = '.xg-btn, .xg-icon-btn, .xg-nav > button, .xg-nav > a, .xg-segment > button, [data-xg-switch]';
    for (const el of root.querySelectorAll(interactiveSel)) {
      if (!visible(el)) continue;
      const r = el.getBoundingClientRect();
      if (r.width < 43.5 || r.height < 43.5) {
        violations.push(`Touch target below 44x44px (${Math.round(r.width)}x${Math.round(r.height)}) on ${labelOf(el)}.`);
      }
    }

    const radiusPx = (el, r) => {
      const raw = getComputedStyle(el).borderTopLeftRadius.trim();
      return raw.endsWith('%') ? (parseFloat(raw) / 100) * Math.min(r.width, r.height) : parseFloat(raw);
    };

    // 4. Canonical radii discipline
    for (const el of root.querySelectorAll('.xg-card')) {
      if (!visible(el)) continue;
      const r = el.getBoundingClientRect();
      const rad = radiusPx(el, r);
      if (rad < 20 || rad > 36) {
        violations.push(`Non-canonical card radius (${Math.round(rad)}px, expected 24–28px) on ${labelOf(el)}.`);
      }
    }
    for (const el of root.querySelectorAll('[data-xg-pane="pill"], .xg-btn')) {
      if (!visible(el)) continue;
      const r = el.getBoundingClientRect();
      const rad = radiusPx(el, r);
      if (rad < Math.min(r.width, r.height) * 0.5 - 2) {
        violations.push(`Pill element ${labelOf(el)} lacks full pill radius (${Math.round(rad)}px for ${Math.round(r.height)}px height).`);
      }
    }
    for (const el of root.querySelectorAll('[data-xg-pane="circle"]')) {
      if (!visible(el)) continue;
      const r = el.getBoundingClientRect();
      const rad = radiusPx(el, r);
      if (Math.abs(r.width - r.height) > 2 || rad < r.width * 0.5 - 2) {
        violations.push(`Circle element ${labelOf(el)} is not circular (${Math.round(r.width)}x${Math.round(r.height)}, r=${Math.round(rad)}px).`);
      }
    }

    return {version, render, violations};
  });

  await page.close();
  return {label, width, height, ...report, violations: [...errors, ...report.violations]};
}

const browser = await chromium.launch({
  headless: true,
  executablePath: process.env.CHROMIUM_PATH || undefined,
  args: ['--disable-background-networking', '--disable-dev-shm-usage', '--enable-webgl', '--ignore-gpu-blocklist'],
});

try {
  const desktop = await auditViewport(browser, 'desktop', 1280, 800);
  const mobile = await auditViewport(browser, 'mobile', 390, 844);
  const allViolations = [
    ...desktop.violations.map(v => `[desktop 1280x800] ${v}`),
    ...mobile.violations.map(v => `[mobile 390x844] ${v}`),
  ];
  if (allViolations.length) {
    console.error(`FAIL (${allViolations.length} conformance violation(s)) on ${target}:`);
    for (const v of allViolations) console.error('  -', v);
    process.exit(1);
  }
  console.log(`OK. GlassomUI DS v${desktop.version} (${desktop.render}) conformance passed on desktop (1280x800) and mobile (390x844).`);
} finally {
  await browser.close();
  if (server) server.close();
}
