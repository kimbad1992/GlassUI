(function () {
  'use strict';
  const $ = s => document.querySelector(s);
  const all = s => [...document.querySelectorAll(s)];
  const root = $('#catalog');
  const sheet = $('#cat-sheet');
  const toast = $('#cat-toast');
  let toastTimer = 0;

  // Embedded wallpaper data URLs (populated by export.py catalog)
  const wallpapers = {
    skyline: '../demo/wallpapers/skyline.webp',
    alpine: '../demo/wallpapers/alpine.webp',
    forest: '../demo/wallpapers/forest.webp'
  };
  const loaded = new Map();

  function drawPastel(ctx, w, h, light) {
    const base = ctx.createLinearGradient(0, 0, w, h);
    if (light) {
      base.addColorStop(0, '#ffd8d0');
      base.addColorStop(0.32, '#9cb6ff');
      base.addColorStop(0.65, '#86a6ff');
      base.addColorStop(1, '#ffe4e8');
    } else {
      base.addColorStop(0, '#132458');
      base.addColorStop(0.4, '#1b4798');
      base.addColorStop(0.75, '#462b7c');
      base.addColorStop(1, '#7c2b5d');
    }
    ctx.fillStyle = base;
    ctx.fillRect(0, 0, w, h);
    const blob = (x, y, rx, ry, stops) => {
      ctx.save(); ctx.translate(x, y); ctx.scale(rx, ry);
      const g = ctx.createRadialGradient(0, 0, 0, 0, 0, 1);
      for (const [t, c] of stops) g.addColorStop(t, c);
      ctx.fillStyle = g; ctx.fillRect(-1, -1, 2, 2); ctx.restore();
    };
    if (light) {
      blob(w * .14, h * .15, w * .38, h * .42, [[0, '#fff4eaee'], [.55, '#ffd4c888'], [1, '#ffd4c800']]);
      blob(w * .86, h * .34, w * .34, h * .44, [[0, '#ffe4d2ee'], [.55, '#f2b9e888'], [1, '#f2b9e800']]);
      blob(w * .52, h * .76, w * .36, h * .32, [[0, '#e3f4ffee'], [.55, '#b8d8ff66'], [1, '#b8d8ff00']]);
    } else {
      blob(w * .18, h * .18, w * .35, h * .38, [[0, '#3be2ff99'], [.55, '#1b6cff44'], [1, '#1b6cff00']]);
      blob(w * .82, h * .52, w * .34, h * .42, [[0, '#ff6ea899'], [.55, '#8b3be244'], [1, '#8b3be200']]);
    }
  }

  let theme = 'dark', bgKey = 'skyline', contrast = false;
  const ui = GlassomUI.mount(root, {theme, opacity: 22, background: 'azure'});

  function applyBg(from) {
    const src = bgKey === 'pastel' ? drawPastel : (loaded.get(bgKey) || 'azure');
    const patch = {theme, contrast, background: src};
    if (from) ui.transition(patch, from);
    else ui.update(patch);
  }

  // Preload wallpapers
  for (const [k, src] of Object.entries(wallpapers)) {
    const im = new Image();
    im.src = src;
    im.decode().then(() => {
      loaded.set(k, im);
      if (k === bgKey) applyBg();
    }).catch(() => {});
  }

  // Theme toggle
  const themeBtn = $('#cat-theme');
  themeBtn.onclick = e => {
    theme = theme === 'dark' ? 'light' : 'dark';
    themeBtn.querySelector('use').setAttribute('href', theme === 'dark' ? '#xg-sun' : '#xg-moon');
    ui.transition({theme}, e.currentTarget);
  };

  // Background tabs
  all('[data-bg]').forEach(btn => {
    btn.onclick = e => {
      bgKey = btn.dataset.bg;
      all('[data-bg]').forEach(b => b.setAttribute('aria-pressed', String(b === btn)));
      applyBg(e.currentTarget);
    };
  });

  // Glass style. Without WebGL 2 the library keeps drawing Prism.
  all('[data-style]').forEach(btn => {
    btn.disabled = btn.dataset.style === 'dew' && ui.engine !== 'webgl2';
    btn.onclick = e => {
      ui.transition({style: btn.dataset.style}, e.currentTarget);
      all('[data-style]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.style === ui.style)));
    };
  });

  // Brand accent slot preview (official 3-slot customization only)
  const brands = {
    blue: null,
    violet: {a: '#5b21b6', ad: '#e2c4ff', p: '#7c3aed', pd: '#c084fc'},
    emerald: {a: '#046c4e', ad: '#84f5d2', p: '#059669', pd: '#34d399'},
    coral: {a: '#b42346', ad: '#ffb3c7', p: '#e11d48', pd: '#fb7185'}
  };
  all('[data-brand]').forEach(btn => {
    btn.onclick = () => {
      all('[data-brand]').forEach(b => b.setAttribute('aria-pressed', String(b === btn)));
      const b = brands[btn.dataset.brand];
      if (!b) {
        for (const k of ['--xg-brand-accent', '--xg-brand-accent-dark', '--xg-brand-progress', '--xg-brand-progress-dark']) {
          root.style.removeProperty(k);
        }
      } else {
        root.style.setProperty('--xg-brand-accent', b.a);
        root.style.setProperty('--xg-brand-accent-dark', b.ad);
        root.style.setProperty('--xg-brand-progress', b.p);
        root.style.setProperty('--xg-brand-progress-dark', b.pd);
      }
      ui.refresh();
    };
  });

  // Inline nav demo
  all('.xg-nav button').forEach(btn => {
    btn.onclick = () => {
      all('.xg-nav button').forEach(b => b === btn ? b.setAttribute('aria-current', 'page') : b.removeAttribute('aria-current'));
    };
  });

  // Quick toggle buttons
  all('.xg-quick-btn').forEach(btn => {
    btn.onclick = () => {
      const next = btn.getAttribute('aria-pressed') !== 'true';
      btn.setAttribute('aria-pressed', String(next));
      btn.querySelector('small').textContent = next ? '켜짐' : '꺼짐';
      ui.refresh();
    };
  });

  // Switches
  all('[data-xg-switch]').forEach(sw => {
    sw.onclick = () => {
      const next = sw.getAttribute('aria-checked') !== 'true';
      sw.setAttribute('aria-checked', String(next));
      if (sw.id === 'cat-contrast') {
        contrast = next;
        ui.update({contrast});
      }
    };
  });

  // Modal sheet
  const openSheet = () => { sheet.showModal(); ui.refresh(); };
  $('#cat-sheet-open').onclick = openSheet;
  $('#cat-sheet-open-2').onclick = openSheet;
  $('#cat-sheet-close').onclick = () => sheet.close();
  $('#cat-sheet-ok').onclick = () => sheet.close();
  sheet.addEventListener('close', () => ui.refresh());

  // Toast & sample form
  function showToast(msg) {
    toast.textContent = msg;
    toast.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { toast.hidden = true; }, 2600);
  }
  $('#cat-toast-btn').onclick = () => showToast('GlassomUI 3.3 공식 토스트 (.xg-toast)');
  $('#cat-form').onsubmit = e => {
    e.preventDefault();
    const input = e.currentTarget.querySelector('input');
    showToast(input.value.trim() ? '입력됨: ' + input.value.trim() : '입력창이 비어 있습니다.');
    input.value = '';
  };

  // Populate 24 official icon gallery
  const iconNames = [
    'home','calendar','drop','settings','photo','sun','moon','check',
    'plus','close','chevron-right','chevron-left','search','heart','bell','bulb',
    'lamp','pc','wind','play','pause','power','prism','arrow-up-right'
  ];
  const grid = $('#cat-icons');
  for (const name of iconNames) {
    const cell = document.createElement('div');
    cell.className = 'cat-icon-item';
    cell.innerHTML = `<svg class="xg-icon" aria-hidden="true"><use href="#xg-${name}"/></svg><span>#xg-${name}</span>`;
    grid.append(cell);
  }
})();
