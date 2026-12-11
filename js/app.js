/* Visitenkarten-Scanner – App-Logik. Keine Netzwerkzugriffe außer auf eigene App-Dateien. */
(function () {
  'use strict';
  const $ = (s, r) => (r || document).querySelector(s);
  const $$ = (s, r) => Array.from((r || document).querySelectorAll(s));
  const F = window.VKFormats; const DB = window.VKDB; const P = window.VKParser;
  const abs = (p) => new URL(p, location.href).href.replace(/\/$/, '');

  const state = {
    contacts: [], selected: new Set(), view: 'list',
    sides: { front: null, back: null },
    edit: null, // {contact, isNew, existing:[], pending:[], removed:[], dirty, ocrLines}
    exportIds: null
  };

  /* ---------------- Hilfsfunktionen ---------------- */
  function toast(msg, ms) {
    const t = $('#toast'); t.textContent = msg; t.classList.remove('hidden');
    clearTimeout(toast._t); toast._t = setTimeout(() => t.classList.add('hidden'), ms || 3500);
  }
  function busy(on, text) { $('#busy').classList.toggle('hidden', !on); if (text) $('#busyText').textContent = text; }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }
  function today() { return new Date().toISOString().slice(0, 10); }
  function fmtSize(n) { return n > 1048576 ? (n / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round(n / 1024)) + ' KB'; }
  function canvasToBlob(c, type, q) { return new Promise((res) => c.toBlob(res, type || 'image/jpeg', q || 0.85)); }
  function scaleCanvas(src, maxSide) {
    const s = Math.min(1, maxSide / Math.max(src.width, src.height));
    const c = document.createElement('canvas'); c.width = Math.round(src.width * s); c.height = Math.round(src.height * s);
    const x = c.getContext('2d'); x.imageSmoothingQuality = 'high'; x.drawImage(src, 0, 0, c.width, c.height); return c;
  }
  async function loadImage(blob) {
    const url = URL.createObjectURL(blob);
    try {
      const img = new Image(); img.src = url; await img.decode(); return img;
    } finally { setTimeout(() => URL.revokeObjectURL(url), 1000); }
  }
  function imgToCanvas(img, maxSide) {
    const w = img.naturalWidth || img.width; const h = img.naturalHeight || img.height;
    const s = Math.min(1, maxSide / Math.max(w, h));
    const c = document.createElement('canvas'); c.width = Math.round(w * s); c.height = Math.round(h * s);
    c.getContext('2d').drawImage(img, 0, 0, c.width, c.height); return c;
  }
  async function thumbFrom(canvasOrImg) {
    const c = canvasOrImg instanceof HTMLCanvasElement ? scaleCanvas(canvasOrImg, 260) : imgToCanvas(canvasOrImg, 260);
    return c.toDataURL('image/jpeg', 0.7);
  }

  /* ---------------- Navigation ---------------- */
  const TITLES = { list: 'Visitenkarten', scan: 'Karte scannen', edit: 'Kontakt', privacy: 'Datenschutz & Info', lock: 'Visitenkarten' };
  function show(view) {
    state.view = view;
    ['lock', 'list', 'scan', 'edit', 'privacy'].forEach((v) => $('#view' + v[0].toUpperCase() + v.slice(1)).classList.toggle('hidden', v !== view));
    $('#viewTitle').textContent = TITLES[view];
    $('#btnBack').classList.toggle('hidden', view === 'list' || view === 'lock');
    $('#btnMenu').classList.toggle('hidden', view === 'lock');
    window.scrollTo(0, 0);
    if (view === 'list') renderList();
    if (view === 'privacy') showStorageInfo();
  }
  $('#btnBack').addEventListener('click', () => {
    if (state.view === 'edit' && state.edit && state.edit.dirty && !confirm('Änderungen verwerfen?')) return;
    if (state.view === 'edit' && state.edit && state.edit.fromScan && state.edit.isNew) { state.edit = null; show('scan'); return; }
    state.edit = null; show('list');
  });

  function lastEvent() {
    const withEv = state.contacts.filter((c) => c.event).sort((a, b) => (b.updatedAt || '').localeCompare(a.updatedAt || ''));
    return withEv.length ? withEv[0].event : '';
  }

  /* ---------------- Liste ---------------- */
  async function loadContacts() { state.contacts = await DB.allContacts(); }
  function matches(c, q) {
    if (!q) return true;
    const hay = F.FIELDS.map((k) => c[k] || '').join(' ').toLowerCase();
    return q.toLowerCase().split(/\s+/).every((w) => hay.includes(w));
  }
  function sorted(list) {
    const s = $('#sort').value; const cmp = (a, b) => a.localeCompare(b, 'de', { sensitivity: 'base' });
    if (s === 'last') return list.sort((a, b) => cmp((a.lastName || a.company || '') + a.firstName, (b.lastName || b.company || '') + b.firstName));
    if (s === 'company') return list.sort((a, b) => cmp(a.company || '~', b.company || '~') || cmp(a.lastName || '', b.lastName || ''));
    return list.sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
  }
  function renderList() {
    const q = $('#search').value.trim();
    const list = sorted(state.contacts.filter((c) => matches(c, q)));
    const ul = $('#contactList'); ul.innerHTML = '';
    list.forEach((c) => {
      const li = document.createElement('li'); li.dataset.id = c.id;
      const initials = ((c.firstName || '')[0] || '') + ((c.lastName || c.company || '?')[0] || '');
      li.innerHTML =
        '<input type="checkbox" class="sel" aria-label="Auswählen"' + (state.selected.has(c.id) ? ' checked' : '') + '>' +
        (c.thumb ? '<img class="thumb" alt="" src="' + esc(c.thumb) + '">' : '<div class="thumb ph">' + esc(initials.toUpperCase()) + '</div>') +
        '<div class="info"><div class="name">' + esc(F.displayName(c)) + '</div>' +
        '<div class="sub">' + esc([c.title, c.company].filter(Boolean).join(' · ')) + '</div>' +
        '<div class="sub">' + esc([c.email, c.phoneMobile || c.phoneWork, c.city].filter(Boolean).join(' · ')) +
        (c.event ? '<span class="badge">' + esc(c.event) + '</span>' : '') + '</div></div>';
      ul.appendChild(li);
    });
    $('#emptyHint').classList.toggle('hidden', state.contacts.length > 0);
    updateSelInfo();
  }
  function updateSelInfo() {
    const n = state.selected.size;
    $('#selInfo').textContent = n ? n + ' ausgewählt' : state.contacts.length + ' Kontakte';
    $('#btnExportSel').disabled = n === 0;
    $('#selAll').checked = n > 0 && n === state.contacts.length;
  }
  $('#contactList').addEventListener('click', (e) => {
    const li = e.target.closest('li'); if (!li) return;
    if (e.target.classList.contains('sel')) {
      if (e.target.checked) state.selected.add(li.dataset.id); else state.selected.delete(li.dataset.id);
      updateSelInfo(); return;
    }
    openContact(li.dataset.id);
  });
  $('#selAll').addEventListener('change', (e) => {
    state.selected = e.target.checked ? new Set(state.contacts.map((c) => c.id)) : new Set(); renderList();
  });
  $('#search').addEventListener('input', renderList);
  $('#sort').addEventListener('change', renderList);
  $('#btnExportSel').addEventListener('click', () => openExport(Array.from(state.selected)));

  /* ---------------- Scan: Bildbearbeitung ---------------- */
  function sideEl(side) { return $('.side[data-side="' + side + '"]'); }
  function resetScan() {
    ['front', 'back'].forEach((s) => { state.sides[s] = null; renderSide(s); });
    $('#ocrProgress').classList.add('hidden');
    $('#pasteText').value = ''; $('#pasteBox').open = false;
    updateOcrBtn();
  }
  function updateOcrBtn() {
    const hasText = $('#pasteText').value.trim().length > 0;
    $('#btnOcr').disabled = !(state.sides.front || state.sides.back || hasText);
    $('#btnOcr').textContent = hasText ? 'Text übernehmen ›' : 'Text erkennen ›';
  }
  $('#pasteText').addEventListener('input', updateOcrBtn);
  $('#btnPaste').addEventListener('click', async () => {
    try { const t = await navigator.clipboard.readText(); if (t) { $('#pasteText').value = t; updateOcrBtn(); } else toast('Zwischenablage ist leer.'); }
    catch (e) { toast('Bitte lange in das Textfeld tippen und „Einsetzen“ wählen.'); $('#pasteText').focus(); }
  });
  $('#btnPasteNew').addEventListener('click', () => { resetScan(); show('scan'); $('#pasteBox').open = true; $('#pasteText').focus(); });

  async function setSideImage(side, file) {
    if (!file) return;
    busy(true, 'Bild wird geladen …');
    try {
      const img = await loadImage(file);
      const src = imgToCanvas(img, 4032);
      const auto = autoCrop(src);
      state.sides[side] = { src, cur: auto || copyCanvas(src), crop: null, cropping: false };
      renderSide(side);
      if (auto) toast('Karte automatisch zugeschnitten. Mit „Zurücksetzen“ siehst du wieder das ganze Foto.', 3000);
    } catch (e) { toast('Bild konnte nicht geladen werden: ' + e.message); }
    busy(false); updateOcrBtn();
  }
  /** Findet die Visitenkarte im Foto (größte helle bzw. sich abhebende Fläche) und schneidet sie aus. */
  function autoCrop(src) {
    try {
      const S = 320 / Math.max(src.width, src.height);
      const w = Math.round(src.width * S); const h = Math.round(src.height * S);
      const c = document.createElement('canvas'); c.width = w; c.height = h;
      const x = c.getContext('2d', { willReadFrequently: true }); x.drawImage(src, 0, 0, w, h);
      const d = x.getImageData(0, 0, w, h).data; const g = new Uint8Array(w * h); const hist = new Uint32Array(256);
      for (let i = 0; i < w * h; i++) { const v = (d[i * 4] * 299 + d[i * 4 + 1] * 587 + d[i * 4 + 2] * 114) / 1000 | 0; g[i] = v; hist[v]++; }
      // Otsu-Schwelle
      let sum = 0; for (let i = 0; i < 256; i++) sum += i * hist[i];
      let sB = 0; let wB = 0; let best = 0; let thr = 128; const N = w * h;
      for (let t = 0; t < 256; t++) { wB += hist[t]; if (!wB) continue; const wF = N - wB; if (!wF) break; sB += t * hist[t]; const mB = sB / wB; const mF = (sum - sB) / wF; const between = wB * wF * (mB - mF) * (mB - mF); if (between > best) { best = between; thr = t; } }
      // Karte = Komponente, die NICHT den Rand dominiert (hell auf dunkel oder dunkel auf hell)
      let borderBright = 0; let borderN = 0;
      for (let i = 0; i < w; i++) { borderBright += g[i] > thr; borderBright += g[(h - 1) * w + i] > thr; borderN += 2; }
      for (let j = 0; j < h; j++) { borderBright += g[j * w] > thr; borderBright += g[j * w + w - 1] > thr; borderN += 2; }
      const cardBright = borderBright / borderN < 0.5;
      const mask = new Uint8Array(N); for (let i = 0; i < N; i++) mask[i] = (g[i] > thr) === cardBright ? 1 : 0;
      // größte zusammenhängende Fläche
      const lab = new Int32Array(N); let bestBox = null; let bestA = 0; const stack = [];
      for (let i = 0; i < N; i++) {
        if (!mask[i] || lab[i]) continue;
        let a = 0; let x0 = w; let y0 = h; let x1 = 0; let y1 = 0; stack.push(i); lab[i] = 1;
        while (stack.length) {
          const p = stack.pop(); const px = p % w; const py = (p / w) | 0; a++;
          if (px < x0) x0 = px; if (px > x1) x1 = px; if (py < y0) y0 = py; if (py > y1) y1 = py;
          const nb = [p - 1, p + 1, p - w, p + w];
          for (let k = 0; k < 4; k++) { const q = nb[k]; if (q < 0 || q >= N || lab[q] || !mask[q]) continue; if ((k === 0 && px === 0) || (k === 1 && px === w - 1)) continue; lab[q] = 1; stack.push(q); }
        }
        if (a > bestA) { bestA = a; bestBox = { x0, y0, x1, y1 }; }
      }
      if (!bestBox) return null;
      const bw = bestBox.x1 - bestBox.x0 + 1; const bh = bestBox.y1 - bestBox.y0 + 1;
      const frac = (bw * bh) / N; const fill = bestA / (bw * bh); const ar = Math.max(bw, bh) / Math.min(bw, bh);
      if (frac < 0.08 || frac > 0.85 || fill < 0.6 || ar < 1.2 || ar > 2.4) return null;
      const m = 0.02 * Math.max(bw, bh);
      const sx = Math.max(0, (bestBox.x0 - m) / S); const sy = Math.max(0, (bestBox.y0 - m) / S);
      const ex = Math.min(src.width, (bestBox.x1 + 1 + m) / S); const ey = Math.min(src.height, (bestBox.y1 + 1 + m) / S);
      const out = document.createElement('canvas'); out.width = Math.round(ex - sx); out.height = Math.round(ey - sy);
      out.getContext('2d').drawImage(src, sx, sy, ex - sx, ey - sy, 0, 0, out.width, out.height);
      return out;
    } catch (e) { console.warn('Auto-Zuschnitt', e); return null; }
  }
  function copyCanvas(c) { const n = document.createElement('canvas'); n.width = c.width; n.height = c.height; n.getContext('2d').drawImage(c, 0, 0); return n; }
  function rotateCanvas(c, dir) {
    const n = document.createElement('canvas'); n.width = c.height; n.height = c.width;
    const x = n.getContext('2d'); x.translate(n.width / 2, n.height / 2); x.rotate(dir * Math.PI / 2); x.drawImage(c, -c.width / 2, -c.height / 2); return n;
  }
  function renderSide(side) {
    const el = sideEl(side); const st = state.sides[side];
    $('.side-empty', el).classList.toggle('hidden', !!st);
    $('.side-edit', el).classList.toggle('hidden', !st);
    if (!st) return;
    const cv = $('.edit-canvas', el);
    const disp = Math.min(1, 1400 / Math.max(st.cur.width, st.cur.height));
    cv.width = Math.round(st.cur.width * disp); cv.height = Math.round(st.cur.height * disp);
    const x = cv.getContext('2d'); x.drawImage(st.cur, 0, 0, cv.width, cv.height);
    if (st.cropping && st.crop) {
      const r = normRect(st.crop);
      x.fillStyle = 'rgba(0,0,0,.55)';
      x.fillRect(0, 0, cv.width, r.y); x.fillRect(0, r.y + r.h, cv.width, cv.height - r.y - r.h);
      x.fillRect(0, r.y, r.x, r.h); x.fillRect(r.x + r.w, r.y, cv.width - r.x - r.w, r.h);
      x.strokeStyle = '#ffc83c'; x.lineWidth = Math.max(2, cv.width / 300); x.strokeRect(r.x, r.y, r.w, r.h);
    }
    $('.crop-toggle', el).classList.toggle('hidden', st.cropping);
    $('.crop-apply', el).classList.toggle('hidden', !st.cropping);
    $('.crop-hint', el).classList.toggle('hidden', !st.cropping);
  }
  function normRect(r) { return { x: Math.min(r.x0, r.x1), y: Math.min(r.y0, r.y1), w: Math.abs(r.x1 - r.x0), h: Math.abs(r.y1 - r.y0) }; }

  ['front', 'back'].forEach((side) => {
    const el = sideEl(side);
    $$('input[type=file]', el).forEach((inp) => inp.addEventListener('change', () => { setSideImage(side, inp.files[0]); inp.value = ''; }));
    $('.rot-l', el).addEventListener('click', () => { const s = state.sides[side]; s.cur = rotateCanvas(s.cur, -1); s.cropping = false; renderSide(side); });
    $('.rot-r', el).addEventListener('click', () => { const s = state.sides[side]; s.cur = rotateCanvas(s.cur, 1); s.cropping = false; renderSide(side); });
    $('.reset', el).addEventListener('click', () => { const s = state.sides[side]; s.cur = copyCanvas(s.src); s.cropping = false; s.crop = null; renderSide(side); });
    $('.remove', el).addEventListener('click', () => { state.sides[side] = null; renderSide(side); updateOcrBtn(); });
    $('.crop-toggle', el).addEventListener('click', () => { const s = state.sides[side]; s.cropping = true; s.crop = null; renderSide(side); });
    $('.crop-apply', el).addEventListener('click', () => {
      const s = state.sides[side]; const cv = $('.edit-canvas', el);
      if (s.crop) {
        const r = normRect(s.crop); const k = s.cur.width / cv.width;
        if (r.w > 20 && r.h > 20) {
          const n = document.createElement('canvas'); n.width = Math.round(r.w * k); n.height = Math.round(r.h * k);
          n.getContext('2d').drawImage(s.cur, r.x * k, r.y * k, r.w * k, r.h * k, 0, 0, n.width, n.height); s.cur = n;
        }
      }
      s.cropping = false; s.crop = null; renderSide(side);
    });
    const cv = $('.edit-canvas', el);
    const pos = (e) => { const b = cv.getBoundingClientRect(); return { x: (e.clientX - b.left) * cv.width / b.width, y: (e.clientY - b.top) * cv.height / b.height }; };
    cv.addEventListener('pointerdown', (e) => {
      const s = state.sides[side]; if (!s || !s.cropping) return;
      cv.setPointerCapture(e.pointerId); const p = pos(e); s.crop = { x0: p.x, y0: p.y, x1: p.x, y1: p.y }; s.dragging = true; e.preventDefault();
    });
    cv.addEventListener('pointermove', (e) => {
      const s = state.sides[side]; if (!s || !s.dragging) return;
      const p = pos(e); s.crop.x1 = Math.max(0, Math.min(cv.width, p.x)); s.crop.y1 = Math.max(0, Math.min(cv.height, p.y)); renderSide(side);
    });
    const end = () => { const s = state.sides[side]; if (s) s.dragging = false; };
    cv.addEventListener('pointerup', end); cv.addEventListener('pointercancel', end);
  });

  /* ---------------- OCR ---------------- */
  const APP_VERSION = '2.0.0';
  let workerP = null; let progressCb = null; let paddleP = null;
  function loadScript(src) {
    return new Promise((resolve, reject) => {
      const el = document.createElement('script'); el.src = src; el.onload = resolve;
      el.onerror = () => reject(new Error('Skript nicht ladbar: ' + src)); document.head.appendChild(el);
    });
  }
  /** KI-Texterkennung PaddleOCR PP-OCRv5 (ONNX Runtime, vollständig lokal). */
  function getPaddle() {
    if (paddleP) return paddleP;
    paddleP = (async () => {
      if (!window.ort || !window.PPOCR) throw new Error('OCR-Bibliothek fehlt');
      ort.env.wasm.wasmPaths = abs('lib/ort') + '/';
      ort.env.wasm.numThreads = 1;
      ort.env.wasm.proxy = false;
      const dict = await (await fetch('lib/models/dict.txt')).text();
      const eng = PPOCR.create(ort, abs('lib/models/det.ort'), abs('lib/models/rec.onnx'), dict, { maxSide: 1280 });
      await eng.init({ executionProviders: ['wasm'], graphOptimizationLevel: 'all' });
      return eng;
    })().catch((e) => { paddleP = null; throw e; });
    return paddleP;
  }
  async function getWorker() {
    if (!window.Tesseract) await loadScript('lib/tesseract.min.js');
    return getTesseract();
  }
  function getTesseract() {
    if (workerP) return workerP;
    workerP = Tesseract.createWorker(['deu', 'eng'], 1, {
      workerPath: abs('lib/worker.min.js'),
      corePath: abs('lib/core'),
      langPath: abs('lib/lang'),
      workerBlobURL: false,
      gzip: true,
      logger: (m) => { if (progressCb) progressCb(m); }
    }).then(async (w) => {
      await w.setParameters({ tessedit_pageseg_mode: '11', preserve_interword_spaces: '1', user_defined_dpi: '300' });
      return w;
    }).catch((e) => { workerP = null; throw e; });
    return workerP;
  }

  /** Bildaufbereitung: Größe, Graustufen, Kontrast, ggf. Invertieren (helle Schrift auf dunklem Grund). */
  function preprocess(src) {
    const long = Math.max(src.width, src.height);
    const target = Math.min(2600, Math.max(2200, Math.min(long * 2, 2600)));
    const s = target / long;
    const c = document.createElement('canvas'); c.width = Math.round(src.width * s); c.height = Math.round(src.height * s);
    const x = c.getContext('2d', { willReadFrequently: true }); x.imageSmoothingQuality = 'high'; x.drawImage(src, 0, 0, c.width, c.height);
    const id = x.getImageData(0, 0, c.width, c.height); const d = id.data; const hist = new Uint32Array(256);
    for (let i = 0; i < d.length; i += 4) { const g = (d[i] * 299 + d[i + 1] * 587 + d[i + 2] * 114) / 1000 | 0; d[i] = g; hist[g]++; }
    const n = d.length / 4; let acc = 0; let lo = 0; let hi = 255; let sum = 0;
    for (let i = 0; i < 256; i++) { sum += i * hist[i]; }
    for (let i = 0; i < 256; i++) { acc += hist[i]; if (acc > n * 0.02) { lo = i; break; } }
    acc = 0; for (let i = 255; i >= 0; i--) { acc += hist[i]; if (acc > n * 0.02) { hi = i; break; } }
    const mean = sum / n; const invert = mean < 100;
    const range = Math.max(1, hi - lo);
    for (let i = 0; i < d.length; i += 4) {
      let v = (d[i] - lo) * 255 / range; v = v < 0 ? 0 : v > 255 ? 255 : v; if (invert) v = 255 - v;
      d[i] = d[i + 1] = d[i + 2] = v;
    }
    x.putImageData(id, 0, 0); return c;
  }

  async function ocrCanvas(canvas, label, base, span) {
    const setP = (p, t) => { $('.fill', $('#ocrProgress')).style.width = Math.round((base + p * span) * 100) + '%'; $('.ptext', $('#ocrProgress')).textContent = t; };
    try {
      setP(0.02, label + ': KI-Texterkennung wird geladen …');
      const eng = await getPaddle();
      setP(0.1, label + ': Text wird gesucht …');
      const src = scaleCanvas(canvas, 2600);
      const ctx = src.getContext('2d', { willReadFrequently: true });
      const id = ctx.getImageData(0, 0, src.width, src.height);
      const lines = await eng.recognize({ data: id.data, width: src.width, height: src.height },
        (p) => setP(0.1 + 0.9 * p, label + ': Text wird gelesen … ' + Math.round(p * 100) + ' %'));
      return { lines, text: lines.map((l) => l.text).join('\n'), engine: 'PaddleOCR' };
    } catch (e) {
      console.warn('PaddleOCR nicht verfügbar, nutze Tesseract:', e);
      toast('KI-Erkennung nicht verfügbar (' + e.message + '). Es wird die Reserve-Erkennung verwendet.', 5000);
    }
    return ocrTesseract(canvas, label, base, span, setP);
  }
  async function ocrTesseract(canvas, label, base, span, setP) {
    progressCb = (m) => {
      if (m.status === 'recognizing text') setP(m.progress, label + ': Text wird erkannt … ' + Math.round(m.progress * 100) + ' %');
      else setP(0, 'OCR wird geladen (' + m.status + ') …');
    };
    const w = await getWorker();
    const pre = preprocess(canvas);
    const { data } = await w.recognize(pre, {}, { text: true, blocks: true });
    const lines = [];
    (data.blocks || []).forEach((b) => (b.paragraphs || []).forEach((p) => (p.lines || []).forEach((l) => {
      const t = (l.text || '').replace(/\s+/g, ' ').trim();
      if (!t) return;
      if (l.confidence < 35 && t.replace(/[^A-Za-z0-9]/g, '').length < 4) return;
      lines.push({ text: t, height: l.rowAttributes && l.rowAttributes.rowHeight ? l.rowAttributes.rowHeight : (l.bbox.y1 - l.bbox.y0), conf: l.confidence, y: l.bbox.y0, x: l.bbox.x0 });
    })));
    if (!lines.length && data.text) data.text.split('\n').forEach((t) => { if (t.trim()) lines.push({ text: t.trim(), height: 0, conf: data.confidence }); });
    // Lesereihenfolge: oben nach unten, bei gleicher Höhe links nach rechts
    lines.sort((a, b) => (Math.abs(a.y - b.y) < Math.min(a.height, b.height) * 0.5 ? a.x - b.x : a.y - b.y));
    return { lines, text: data.text || '' };
  }

  $('#btnOcr').addEventListener('click', async () => {
    const btn = $('#btnOcr'); btn.disabled = true; $('#ocrProgress').classList.remove('hidden');
    try {
      const doBack = state.sides.back && $('#ocrOnBack').checked;
      const sides = [state.sides.front ? 'front' : null, doBack ? 'back' : null].filter(Boolean);
      let allLines = []; let text = '';
      const pasted = $('#pasteText').value.trim();
      if (pasted) { text = pasted; allLines = textToLines(pasted); sides.length = 0; }
      for (let i = 0; i < sides.length; i++) {
        const r = await ocrCanvas(state.sides[sides[i]].cur, sides[i] === 'front' ? 'Vorderseite' : 'Rückseite', i / sides.length, 1 / sides.length);
        allLines = allLines.concat(r.lines); text += (text ? '\n---\n' : '') + r.text;
      }
      const parsed = P.parse(allLines);
      const c = Object.assign(F.emptyContact(), parsed.fields);
      c.id = DB.uid(); c.ocrText = text; c.event = lastEvent();
      const pending = [];
      for (const s of ['front', 'back']) {
        const st = state.sides[s]; if (!st) continue;
        const blob = await canvasToBlob(scaleCanvas(st.cur, 1800), 'image/jpeg', 0.85);
        pending.push({ kind: s, name: (s === 'front' ? 'Vorderseite' : 'Rückseite') + '.jpg', type: 'image/jpeg', blob, size: blob.size });
        if (s === 'front' || !c.thumb) c.thumb = await thumbFrom(st.cur);
      }
      startEdit(c, { isNew: true, pending, ocrLines: parsed.lines, fromScan: true });
      if (!allLines.length) toast('Es wurde kein Text erkannt. Bitte Foto prüfen oder Felder manuell ausfüllen.', 5000);
    } catch (e) {
      console.error(e); toast('Texterkennung fehlgeschlagen: ' + (e && e.message ? e.message : e), 6000);
    } finally {
      btn.disabled = false; $('#ocrProgress').classList.add('hidden');
    }
  });

  function textToLines(t) {
    return t.replace(/\r/g, '').split('\n').map((x) => x.trim()).filter(Boolean).map((x) => ({ text: x, height: 0, conf: 95 }));
  }
  /** Text aus Adresse übernehmen (#text=…, z. B. aus einem Kurzbefehl). Der Teil nach # wird nie an den Server gesendet. */
  function takeHashText() {
    const m = location.hash.match(/[#&]text=([^&]*)/);
    if (!m) return null;
    history.replaceState(null, '', location.pathname + location.search);
    try { return decodeURIComponent(m[1].replace(/\+/g, ' ')); } catch (e) { return null; }
  }
  const hashText = takeHashText();
  function applyHashText() {
    if (!hashText) return;
    resetScan(); show('scan'); $('#pasteBox').open = true; $('#pasteText').value = hashText; updateOcrBtn();
    toast('Text aus Kurzbefehl übernommen. Optional Foto hinzufügen, dann „Text übernehmen“.', 5000);
  }
  window.addEventListener('hashchange', () => { const t = takeHashText(); if (t && DB.unlocked) { resetScan(); show('scan'); $('#pasteBox').open = true; $('#pasteText').value = t; updateOcrBtn(); } });

  $('#btnScan').addEventListener('click', () => { resetScan(); show('scan'); getPaddle().catch(() => {}); });
  $('#btnNew').addEventListener('click', () => {
    const c = F.emptyContact(); c.id = DB.uid(); c.event = lastEvent();
    startEdit(c, { isNew: true, pending: [], ocrLines: null });
  });

  /* ---------------- Bearbeiten ---------------- */
  const LINE_OPTIONS = [['', '— nicht verwenden —'], ['fullname', 'Name (Vor- + Nachname)'], ['prefix', 'Titel/Anrede'], ['firstName', 'Vorname'],
    ['lastName', 'Nachname'], ['company', 'Firma'], ['department', 'Abteilung'], ['title', 'Position'], ['phoneWork', 'Telefon'],
    ['phoneMobile', 'Mobil'], ['fax', 'Fax'], ['phoneOther', 'Telefon 2'], ['email', 'E-Mail'], ['website', 'Website'], ['street', 'Straße'],
    ['zipcity', 'PLZ + Ort'], ['zip', 'PLZ'], ['city', 'Ort'], ['country', 'Land'], ['event', 'Kennengelernt bei'], ['notes', 'Notizen']];
  const PARSER_TO_OPT = { name: 'fullname', address: 'street', multi: '__multi' };

  async function openContact(id) {
    const c = await DB.getContact(id); if (!c) return;
    const existing = await DB.attachmentsFor(id);
    startEdit(Object.assign(F.emptyContact(), c), { isNew: false, existing, pending: [], ocrLines: c.ocrLines || null });
  }

  function startEdit(c, o) {
    state.edit = { contact: c, isNew: o.isNew, existing: o.existing || [], pending: o.pending || [], removed: [], dirty: o.isNew && !!o.pending.length, ocrLines: o.ocrLines, fromScan: !!o.fromScan };
    const form = $('#contactForm');
    F.FIELDS.forEach((k) => { if (form.elements[k]) form.elements[k].value = c[k] || ''; });
    $('#btnDelete').classList.toggle('hidden', o.isNew);
    $('#metaInfo').textContent = o.isNew ? 'Neuer Kontakt – noch nicht gespeichert.' : 'Erfasst: ' + new Date(c.createdAt).toLocaleString('de-DE') + (c.updatedAt ? ' · geändert: ' + new Date(c.updatedAt).toLocaleString('de-DE') : '');
    const events = Array.from(new Set(state.contacts.map((x) => x.event).filter(Boolean)));
    $('#eventList').innerHTML = events.map((e) => '<option value="' + esc(e) + '">').join('');
    renderOcrLines(); renderAttachments(); checkDup();
    show('edit');
    $('#viewTitle').textContent = o.isNew ? 'Neuer Kontakt' : F.displayName(c);
  }

  function renderOcrLines() {
    const lines = state.edit.ocrLines; const box = $('#ocrBox');
    box.classList.toggle('hidden', !lines || !lines.length);
    if (!lines) return;
    const ul = $('#ocrLines'); ul.innerHTML = '';
    lines.forEach((l, i) => {
      const li = document.createElement('li');
      const cur = l.field ? (PARSER_TO_OPT[l.field] || l.field) : '';
      li.classList.toggle('assigned', !!cur);
      let opts = LINE_OPTIONS.map(([v, t]) => '<option value="' + v + '"' + (v === cur ? ' selected' : '') + '>' + t + '</option>').join('');
      if (cur === '__multi') opts = '<option value="__multi" selected>mehrere Felder</option>' + opts;
      li.innerHTML = '<span class="t">' + esc(l.text) + '</span><select data-i="' + i + '" aria-label="Feld zuordnen">' + opts + '</select>';
      ul.appendChild(li);
    });
  }
  $('#ocrLines').addEventListener('change', (e) => {
    const sel = e.target.closest('select'); if (!sel) return;
    const i = +sel.dataset.i; const line = state.edit.ocrLines[i]; const field = sel.value;
    line.field = field || null;
    sel.closest('li').classList.toggle('assigned', !!field);
    if (!field || field === '__multi') return;
    const form = $('#contactForm'); const cur = {};
    F.FIELDS.forEach((k) => { cur[k] = form.elements[k].value; });
    P.applyLine(cur, field, line.text);
    F.FIELDS.forEach((k) => { if (form.elements[k].value !== cur[k]) { form.elements[k].value = cur[k]; flash(form.elements[k]); } });
    state.edit.dirty = true; checkDup();
  });
  function flash(el) { el.style.transition = 'background .6s'; el.style.background = '#fff2b3'; setTimeout(() => { el.style.background = ''; }, 700); }

  function allAtts() { return state.edit.existing.filter((a) => !state.edit.removed.includes(a.id)).concat(state.edit.pending); }
  function attBlob(a) { return a.blob || DB.blobOf(a); }
  const urlCache = new Map();
  function attUrl(a) {
    const key = a.id || a; if (urlCache.has(key)) return urlCache.get(key);
    const u = URL.createObjectURL(attBlob(a)); urlCache.set(key, u); return u;
  }
  function renderAttachments() {
    const atts = allAtts();
    const imgs = atts.filter((a) => a.kind === 'front' || a.kind === 'back' || a.kind === 'photo');
    $('#cardImages').innerHTML = '';
    imgs.forEach((a) => {
      const fig = document.createElement('figure');
      fig.innerHTML = '<img alt="" src="' + attUrl(a) + '"><figcaption>' + esc(a.kind === 'front' ? 'Vorderseite' : a.kind === 'back' ? 'Rückseite' : 'Kontaktbild') + '</figcaption>';
      $('img', fig).addEventListener('click', () => { $('#viewerImg').src = attUrl(a); $('#viewer').classList.remove('hidden'); });
      $('#cardImages').appendChild(fig);
    });
    const ul = $('#attList'); ul.innerHTML = '';
    if (!atts.length) ul.innerHTML = '<li class="muted">Keine Anhänge</li>';
    atts.forEach((a, i) => {
      const li = document.createElement('li');
      const isImg = /^image\//.test(a.type || '');
      li.innerHTML = (isImg ? '<img alt="" src="' + attUrl(a) + '">' : '<span>📄</span>') +
        '<span class="an">' + esc(a.name) + ' <span class="muted small">' + fmtSize(a.size || 0) + '</span></span>' +
        '<button type="button" class="btn small" data-a="open" data-i="' + i + '">Öffnen</button>' +
        '<button type="button" class="btn small danger" data-a="del" data-i="' + i + '">✕</button>';
      ul.appendChild(li);
    });
  }
  $('#attList').addEventListener('click', async (e) => {
    const b = e.target.closest('button'); if (!b) return;
    const a = allAtts()[+b.dataset.i]; if (!a) return;
    if (b.dataset.a === 'open') {
      if (/^image\//.test(a.type)) { $('#viewerImg').src = attUrl(a); $('#viewer').classList.remove('hidden'); }
      else deliver(attBlob(a), a.name, 'share');
    } else if (confirm('Anhang „' + a.name + '“ entfernen?')) {
      if (a.id) state.edit.removed.push(a.id); else state.edit.pending.splice(state.edit.pending.indexOf(a), 1);
      state.edit.dirty = true; renderAttachments();
    }
  });
  async function addFiles(files) {
    for (const f of files) {
      let blob = f; let name = f.name || 'Datei'; let type = f.type || 'application/octet-stream';
      // Fotos von der Kamera verkleinern, um Speicher zu sparen
      if (/^image\/(jpeg|png|heic|heif)/.test(type) && f.size > 2.5e6) {
        try { const img = await loadImage(f); blob = await canvasToBlob(imgToCanvas(img, 2400), 'image/jpeg', 0.85); type = 'image/jpeg'; name = name.replace(/\.\w+$/, '') + '.jpg'; } catch (e) { /* Original behalten */ }
      }
      state.edit.pending.push({ kind: 'file', name, type, blob, size: blob.size });
    }
    state.edit.dirty = true; renderAttachments();
  }
  $('#attAdd').addEventListener('change', (e) => { addFiles(Array.from(e.target.files)); e.target.value = ''; });
  $('#attCam').addEventListener('change', (e) => { const f = e.target.files[0]; if (f) addFiles([new File([f], 'Foto_' + today() + '.jpg', { type: f.type || 'image/jpeg' })]); e.target.value = ''; });

  $('#contactForm').addEventListener('input', () => { state.edit.dirty = true; checkDup(); });
  function checkDup() {
    const form = $('#contactForm'); const em = form.elements.email.value.trim().toLowerCase();
    const fn = (form.elements.firstName.value + ' ' + form.elements.lastName.value).trim().toLowerCase();
    const d = state.contacts.find((c) => c.id !== state.edit.contact.id && ((em && (c.email || '').toLowerCase() === em) || (fn.length > 3 && ((c.firstName || '') + ' ' + (c.lastName || '')).trim().toLowerCase() === fn)));
    const w = $('#dupWarn');
    if (d) { w.textContent = 'Möglicher Duplikat: „' + F.displayName(d) + '“' + (d.company ? ' (' + d.company + ')' : '') + ' ist bereits gespeichert.'; w.classList.remove('hidden'); }
    else w.classList.add('hidden');
  }

  $('#contactForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const form = e.target; const c = state.edit.contact;
    F.FIELDS.forEach((k) => { c[k] = form.elements[k].value.trim(); });
    if (!F.FIELDS.some((k) => c[k]) && !allAtts().length) { toast('Bitte mindestens ein Feld ausfüllen.'); return; }
    c.ocrLines = state.edit.ocrLines || c.ocrLines || null;
    busy(true, 'Speichern …');
    try {
      for (const id of state.edit.removed) await DB.deleteAttachment(id);
      for (const a of state.edit.pending) { a.contactId = c.id; await DB.saveAttachment(a); }
      const remaining = await DB.attachmentsFor(c.id);
      const front = remaining.find((a) => a.kind === 'front') || remaining.find((a) => a.kind === 'photo') || remaining.find((a) => a.kind === 'back');
      if (front && !c.thumb) { try { c.thumb = await thumbFrom(await loadImage(DB.blobOf(front))); } catch (err) { /* ok */ } }
      if (!front) c.thumb = '';
      await DB.saveContact(c);
      requestPersist();
      await loadContacts();
      state.edit = null; toast('Gespeichert: ' + F.displayName(c)); show('list');
    } catch (err) { console.error(err); toast('Speichern fehlgeschlagen: ' + err.message, 6000); }
    busy(false);
  });

  $('#btnDelete').addEventListener('click', async () => {
    const c = state.edit.contact;
    if (!confirm('Kontakt „' + F.displayName(c) + '“ inklusive Fotos und Anhängen endgültig löschen?')) return;
    await DB.deleteContact(c.id); state.selected.delete(c.id); await loadContacts(); state.edit = null; toast('Kontakt gelöscht.'); show('list');
  });

  $('#btnShareVcf').addEventListener('click', async () => {
    const form = $('#contactForm'); const c = Object.assign({}, state.edit.contact);
    F.FIELDS.forEach((k) => { c[k] = form.elements[k].value.trim(); });
    const photo = await photoB64For(allAtts());
    deliver(new Blob([F.toVCard(c, { photoBase64: photo })], { type: 'text/vcard' }), F.safeName(F.displayName(c)) + '.vcf', 'share');
  });

  $('#viewerClose').addEventListener('click', () => $('#viewer').classList.add('hidden'));

  async function photoB64For(atts) {
    const a = atts.find((x) => x.kind === 'photo') || atts.find((x) => x.kind === 'front');
    if (!a) return null;
    try {
      const img = await loadImage(attBlob(a)); const blob = await canvasToBlob(imgToCanvas(img, 480), 'image/jpeg', 0.75);
      return F.b64FromBuffer(await blob.arrayBuffer());
    } catch (e) { return null; }
  }

  /* ---------------- Export ---------------- */
  function openExport(ids) {
    state.exportIds = ids;
    $('#exportTitle').textContent = ids ? ids.length + ' Kontakt(e) exportieren' : 'Alle ' + state.contacts.length + ' Kontakte exportieren';
    $('#exportDlg').classList.remove('hidden');
  }
  $('#btnExportClose').addEventListener('click', () => $('#exportDlg').classList.add('hidden'));
  $('#btnDoShare').addEventListener('click', () => doExport('share'));
  $('#btnDoDownload').addEventListener('click', () => doExport('download'));

  async function buildExport() {
    const fmt = $('input[name=fmt]:checked', $('#exportDlg')).value;
    const ids = state.exportIds;
    const list = sorted(state.contacts.filter((c) => !ids || ids.includes(c.id)).slice());
    if (!list.length) throw new Error('Keine Kontakte zum Exportieren.');
    const stamp = today(); const base = 'visitenkarten_' + stamp;
    if (fmt === 'vcf') {
      const withPhoto = $('#vcfPhoto').checked; let out = '';
      for (const c of list) out += F.toVCard(c, { photoBase64: withPhoto ? await photoB64For(await DB.attachmentsFor(c.id)) : null });
      return { blob: new Blob([out], { type: 'text/vcard' }), name: (list.length === 1 ? F.safeName(F.displayName(list[0])) : base) + '.vcf' };
    }
    if (fmt === 'csv') return { blob: new Blob([F.toCSV(list)], { type: 'text/csv' }), name: base + '.csv' };
    if (fmt === 'csv-outlook') return { blob: new Blob([F.toCSV(list, 'outlook')], { type: 'text/csv' }), name: base + '_outlook.csv' };
    if (fmt === 'zip') {
      const files = [
        { name: 'kontakte.vcf', data: list.map((c) => F.toVCard(c)).join('') },
        { name: 'kontakte.csv', data: F.toCSV(list) },
        { name: 'kontakte_outlook.csv', data: F.toCSV(list, 'outlook') }
      ];
      const usedDirs = new Set();
      for (const c of list) {
        const atts = await DB.attachmentsFor(c.id); if (!atts.length) continue;
        let dir = F.safeName(F.displayName(c) + (c.company ? ' - ' + c.company : '')); let n = 2;
        while (usedDirs.has(dir)) dir = F.safeName(F.displayName(c)) + ' (' + n++ + ')';
        usedDirs.add(dir); const usedNames = new Set();
        atts.forEach((a) => {
          let nm = F.safeName(a.name); let k = 2;
          while (usedNames.has(nm)) nm = nm.replace(/(\.\w+)?$/, ' (' + k++ + ')$1');
          usedNames.add(nm); files.push({ name: 'anhaenge/' + dir + '/' + nm, data: new Uint8Array(a.data) });
        });
      }
      return { blob: F.makeZip(files), name: base + '.zip' };
    }
    // JSON-Sicherung
    const atts = [];
    for (const c of list) (await DB.attachmentsFor(c.id)).forEach((a) => atts.push(Object.assign({}, a, { data: undefined, dataB64: F.b64FromBuffer(a.data) })));
    const payload = { app: 'visitenkarten-scanner', version: 1, exportedAt: new Date().toISOString(), contacts: list, attachments: atts };
    busy(true, 'Sicherung wird verschlüsselt …');
    const json = JSON.stringify(await DB.encryptBackup(payload, state.backupPw));
    state.backupPw = null;
    return { blob: new Blob([json], { type: 'application/json' }), name: 'sicherung_' + base + '.json' };
  }

  async function doExport(mode) {
    if ($('input[name=fmt]:checked', $('#exportDlg')).value === 'json') {
      const v = await askPassword({
        title: 'Passwort für die Sicherung',
        text: 'Die Sicherungsdatei wird mit diesem Passwort verschlüsselt. Sie können Ihr App-Passwort oder ein eigenes verwenden – ohne dieses Passwort lässt sich die Sicherung nicht wiederherstellen.',
        fields: [{ id: 'a', label: 'Passwort', ac: 'new-password' }, { id: 'b', label: 'Passwort wiederholen', ac: 'new-password' }],
        validate: (x) => (x.a.length < 8 ? 'Mindestens 8 Zeichen.' : x.a !== x.b ? 'Die Passwörter stimmen nicht überein.' : null)
      });
      if (!v) return;
      state.backupPw = v.a;
    }
    busy(true, 'Export wird erstellt …');
    try {
      const { blob, name } = await buildExport();
      busy(false);
      await deliver(blob, name, mode);
      $('#exportDlg').classList.add('hidden');
    } catch (e) { busy(false); toast(e.message, 5000); }
  }

  async function deliver(blob, name, mode) {
    name = name.replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/Ä/g, 'Ae').replace(/Ö/g, 'Oe').replace(/Ü/g, 'Ue').replace(/ß/g, 'ss')
      .replace(/[^A-Za-z0-9 ._()\-]/g, '_').replace(/^\.+/, '') || 'export';
    const file = new File([blob], name, { type: blob.type });
    if (mode === 'share' && navigator.canShare && navigator.canShare({ files: [file] })) {
      try { await navigator.share({ files: [file], title: name }); return; }
      catch (e) {
        if (e.name === 'AbortError') return;
        if (e.name === 'NotAllowedError') { // Nutzeraktivierung abgelaufen → erneut tippen lassen
          if (confirm('Datei „' + name + '“ ist bereit. Jetzt teilen?')) { try { await navigator.share({ files: [file], title: name }); return; } catch (e2) { if (e2.name === 'AbortError') return; } }
        }
      }
    }
    const url = URL.createObjectURL(blob); const a = document.createElement('a');
    a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
    toast('Download gestartet: ' + name);
  }

  /* ---------------- Import ---------------- */
  function isDuplicate(c, pool) {
    const em = (c.email || '').toLowerCase();
    const nm = ((c.firstName || '') + '|' + (c.lastName || '') + '|' + (c.company || '')).toLowerCase();
    return pool.some((x) => (em && (x.email || '').toLowerCase() === em) || (nm !== '||' && ((x.firstName || '') + '|' + (x.lastName || '') + '|' + (x.company || '')).toLowerCase() === nm));
  }
  $('#importFile').addEventListener('change', async (e) => {
    const files = Array.from(e.target.files); e.target.value = ''; closeMenu();
    if (!files.length) return;
    busy(true, 'Import läuft …');
    let added = 0; let dup = 0; const notes = [];
    try {
      const pool = state.contacts.slice();
      for (const file of files) {
        const text = await F.readText(file);
        let items = [];
        if (/BEGIN:VCARD/i.test(text)) items = F.parseVCards(text);
        else {
          const r = F.parseCSV(text); items = r.contacts.map((contact) => ({ contact, photo: null }));
          const cols = Object.keys(r.mapping).filter((k) => F.LABELS[k]).map((k) => F.LABELS[k]);
          notes.push(file.name + ': erkannte Spalten – ' + (cols.join(', ') || 'keine'));
        }
        for (const { contact, photo } of items) {
          if (isDuplicate(contact, pool)) { dup++; continue; }
          contact.id = DB.uid(); contact.source = 'Import: ' + file.name;
          if (photo) {
            try {
              const blob = new Blob([F.bufferFromB64(photo.base64)], { type: photo.type || 'image/jpeg' });
              await DB.saveAttachment({ contactId: contact.id, kind: 'photo', name: 'Kontaktbild.jpg', type: blob.type, blob });
              contact.thumb = await thumbFrom(await loadImage(blob));
            } catch (err) { /* Bild ignorieren */ }
          }
          await DB.saveContact(contact); pool.push(contact); added++;
        }
      }
      await loadContacts(); renderList(); requestPersist();
      toast(added + ' Kontakt(e) importiert' + (dup ? ', ' + dup + ' Duplikat(e) übersprungen' : '') + '.' + (notes.length ? '\n' + notes.join('\n') : ''), 7000);
    } catch (err) { console.error(err); toast('Import fehlgeschlagen: ' + err.message, 6000); }
    busy(false);
  });

  $('#restoreFile').addEventListener('change', async (e) => {
    const file = e.target.files[0]; e.target.value = ''; closeMenu(); if (!file) return;
    busy(true, 'Sicherung wird eingelesen …');
    try {
      let data = JSON.parse(await F.readText(file));
      if (data.app !== 'visitenkarten-scanner') throw new Error('Keine gültige Sicherungsdatei dieser App.');
      if (data.encrypted) {
        busy(false);
        let pw = null;
        const v = await askPassword({ title: 'Sicherung entschlüsseln', text: 'Passwort, mit dem die Sicherung erstellt wurde:', fields: [{ id: 'a', label: 'Passwort', ac: 'current-password' }],
          check: async (x) => { try { busy(true, 'Entschlüsseln …'); data = await DB.decryptBackup(data, x.a); pw = x.a; return null; } catch (err) { return err.message; } finally { busy(false); } } });
        if (!v || !pw) return;
        busy(true, 'Sicherung wird eingelesen …');
      }
      if (!Array.isArray(data.contacts)) throw new Error('Keine gültige Sicherungsdatei dieser App.');
      for (const c of data.contacts) await DB.saveContact(c);
      for (const a of data.attachments || []) { const att = Object.assign({}, a, { data: F.bufferFromB64(a.dataB64) }); delete att.dataB64; await DB.saveAttachment(att); }
      await loadContacts(); renderList(); requestPersist();
      toast(data.contacts.length + ' Kontakt(e) wiederhergestellt.');
    } catch (err) { toast('Wiederherstellung fehlgeschlagen: ' + err.message, 6000); }
    busy(false);
  });

  /* ---------------- Menü ---------------- */
  function closeMenu() { $('#menu').classList.add('hidden'); }
  $('#btnMenu').addEventListener('click', () => $('#menu').classList.remove('hidden'));
  $('#menu').addEventListener('click', async (e) => {
    if (e.target === $('#menu')) { closeMenu(); return; }
    const act = e.target.dataset && e.target.dataset.act; if (!act) return;
    closeMenu();
    if (act === 'export-all') openExport(null);
    if (act === 'privacy') show('privacy');
    if (act === 'lock') lockNow();
    if (act === 'update') checkUpdate(true);
    if (act === 'changepw') {
      const v = await askPassword({
        title: 'Passwort ändern', text: 'Mindestens 8 Zeichen. Gut merken: Ohne Passwort sind die Daten nicht wiederherstellbar.',
        fields: [{ id: 'o', label: 'Aktuelles Passwort', ac: 'current-password' }, { id: 'a', label: 'Neues Passwort', ac: 'new-password' }, { id: 'b', label: 'Neues Passwort wiederholen', ac: 'new-password' }],
        validate: (x) => (x.a.length < 8 ? 'Das neue Passwort muss mindestens 8 Zeichen haben.' : x.a !== x.b ? 'Die neuen Passwörter stimmen nicht überein.' : null),
        check: async (x) => { try { busy(true, 'Passwort wird geändert …'); await DB.changePassword(x.o, x.a); return null; } catch (err) { return err.message; } finally { busy(false); } }
      });
      if (v) toast('Passwort geändert.');
    }
    if (act === 'wipe') {
      if (!confirm('Wirklich ALLE ' + state.contacts.length + ' Kontakte inklusive Fotos und Anhänge unwiderruflich löschen?')) return;
      if (prompt('Zur Bestätigung bitte LÖSCHEN eingeben:') !== 'LÖSCHEN') { toast('Abgebrochen.'); return; }
      await DB.clearAll(false); state.selected.clear(); await loadContacts(); toast('Alle Daten wurden gelöscht.'); show('list');
    }
  });
  $('#exportDlg').addEventListener('click', (e) => { if (e.target === $('#exportDlg')) $('#exportDlg').classList.add('hidden'); });

  async function requestPersist() { try { if (navigator.storage && navigator.storage.persist) await navigator.storage.persist(); } catch (e) { /* ok */ } }
  async function showStorageInfo() {
    let t = state.contacts.length + ' Kontakte gespeichert.';
    try {
      if (navigator.storage && navigator.storage.estimate) { const est = await navigator.storage.estimate(); t += ' Belegter Speicher: ' + fmtSize(est.usage || 0) + '.'; }
      if (navigator.storage && navigator.storage.persisted) t += (await navigator.storage.persisted()) ? ' Speicher ist als dauerhaft markiert.' : ' Speicher ist nicht als dauerhaft markiert – App am besten zum Home-Bildschirm hinzufügen.';
    } catch (e) { /* ok */ }
    $('#storageInfo').textContent = t;
  }

  window.addEventListener('beforeunload', (e) => { if (state.edit && state.edit.dirty) { e.preventDefault(); e.returnValue = ''; } });

  /* ---------------- Live-Kamera mit Rahmen ---------------- */
  let camStream = null; let camSide = 'front'; let camPortrait = false;
  const CARD_AR = 85 / 55;
  function layoutFrame() {
    const v = $('#camView'); const W = v.clientWidth; const H = v.clientHeight - 120;
    const ar = camPortrait ? 1 / CARD_AR : CARD_AR;
    let fw = W * 0.86; let fh = fw / ar;
    if (fh > H * 0.86) { fh = H * 0.86; fw = fh * ar; }
    const f = $('#camFrame'); f.style.width = fw + 'px'; f.style.height = fh + 'px';
  }
  async function openCamera(side) {
    camSide = side;
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) { sideEl(side).querySelector('.file-cam').click(); return; }
    try {
      camStream = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: 'environment' }, width: { ideal: 3840 }, height: { ideal: 2160 } } });
    } catch (e) {
      toast('Kamera nicht verfügbar (' + e.name + '). Bitte „Foto-App verwenden“ nutzen.', 5000);
      return;
    }
    const v = $('#camVideo'); v.srcObject = camStream; $('#camView').classList.remove('hidden');
    try { await v.play(); } catch (e) { /* ok */ }
    layoutFrame();
  }
  function closeCamera() {
    if (camStream) camStream.getTracks().forEach((t) => t.stop());
    camStream = null; $('#camVideo').srcObject = null; $('#camView').classList.add('hidden');
  }
  $$('.live-cam').forEach((b) => b.addEventListener('click', () => openCamera(b.closest('.side').dataset.side)));
  $('#camCancel').addEventListener('click', closeCamera);
  $('#camRotate').addEventListener('click', () => { camPortrait = !camPortrait; layoutFrame(); });
  window.addEventListener('resize', () => { if (camStream) layoutFrame(); });
  $('#camShot').addEventListener('click', () => {
    const v = $('#camVideo'); const vw = v.videoWidth; const vh = v.videoHeight; if (!vw) return;
    // Rahmen (Bildschirm) in Video-Koordinaten umrechnen (object-fit: cover)
    const vr = v.getBoundingClientRect(); const fr = $('#camFrame').getBoundingClientRect();
    const scale = Math.max(vr.width / vw, vr.height / vh);
    const offX = (vr.width - vw * scale) / 2; const offY = (vr.height - vh * scale) / 2;
    const pad = 0.04;
    let x = (fr.left - vr.left - offX) / scale; let y = (fr.top - vr.top - offY) / scale;
    let w = fr.width / scale; let h = fr.height / scale;
    x -= w * pad; y -= h * pad; w *= 1 + 2 * pad; h *= 1 + 2 * pad;
    x = Math.max(0, x); y = Math.max(0, y); w = Math.min(vw - x, w); h = Math.min(vh - y, h);
    const full = document.createElement('canvas'); full.width = vw; full.height = vh; full.getContext('2d').drawImage(v, 0, 0);
    const crop = document.createElement('canvas'); crop.width = Math.round(w); crop.height = Math.round(h);
    crop.getContext('2d').drawImage(full, x, y, w, h, 0, 0, crop.width, crop.height);
    closeCamera();
    const card = autoCrop(crop) || crop;
    state.sides[camSide] = { src: full, cur: camPortrait ? rotateCanvas(card, -1) : card, crop: null, cropping: false };
    renderSide(camSide); updateOcrBtn();
  });

  /* ---------------- Updates ---------------- */
  $('#versionInfo').textContent = 'Version ' + APP_VERSION;
  function showUpdateBar() { $('#updateBar').classList.remove('hidden'); }
  $('#btnReload').addEventListener('click', () => location.reload());
  async function checkUpdate(manual) {
    if (!('serviceWorker' in navigator)) return;
    try {
      const reg = await navigator.serviceWorker.getRegistration(); if (!reg) return;
      await reg.update();
      if (reg.installing || reg.waiting) { if (manual) toast('Update wird geladen …'); }
      else if (manual) toast('Die App ist aktuell (Version ' + APP_VERSION + ').');
    } catch (e) { if (manual) toast('Update-Prüfung nicht möglich (offline?).'); }
  }
  if ('serviceWorker' in navigator) {
    let hadController = !!navigator.serviceWorker.controller;
    navigator.serviceWorker.addEventListener('controllerchange', () => { if (hadController) showUpdateBar(); hadController = true; });
    setTimeout(() => checkUpdate(false), 4000);
  }

  /* ---------------- Start ---------------- */
  if ('serviceWorker' in navigator && location.protocol !== 'file:') {
    navigator.serviceWorker.register('sw.js').catch((e) => console.warn('Service Worker:', e));
  }
  /* ---------------- Sperre / Passwort ---------------- */
  let setupMode = false;
  async function showLock() {
    try { setupMode = !(await DB.isSetUp()); } catch (e) { toast('Datenbank nicht verfügbar: ' + e.message + '\n(Privater Modus?)', 8000); return; }
    $('#lockTitle').textContent = setupMode ? 'Passwort festlegen' : 'App entsperren';
    $('#lockText').textContent = setupMode
      ? 'Ihre Kontakte werden mit diesem Passwort verschlüsselt gespeichert (AES-256). Ohne Passwort sind die Daten nicht lesbar – auch nicht in iCloud- oder Geräte-Backups. Wichtig: Wer das Passwort vergisst, verliert die Daten. Mindestens 8 Zeichen.'
      : 'Ihre Kontakte sind verschlüsselt. Bitte Passwort eingeben.';
    $('#pw2Row').classList.toggle('hidden', !setupMode);
    $('#pw1').autocomplete = setupMode ? 'new-password' : 'current-password';
    $('#lockBtn').textContent = setupMode ? 'Passwort festlegen' : 'Entsperren';
    $('#btnForgot').classList.toggle('hidden', setupMode);
    $('#lockErr').classList.add('hidden');
    if (!DB.cryptoAvailable) { $('#lockErr').textContent = 'Verschlüsselung nicht verfügbar. Die App muss über HTTPS geöffnet werden.'; $('#lockErr').classList.remove('hidden'); $('#lockBtn').disabled = true; }
    show('lock');
    setTimeout(() => $('#pw1').focus(), 50);
  }
  $('#lockForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const pw = $('#pw1').value; const err = $('#lockErr'); err.classList.add('hidden');
    const fail = (m) => { err.textContent = m; err.classList.remove('hidden'); };
    if (setupMode) {
      if (pw.length < 8) return fail('Das Passwort muss mindestens 8 Zeichen haben.');
      if (pw !== $('#pw2').value) return fail('Die Passwörter stimmen nicht überein.');
    }
    busy(true, setupMode ? 'Verschlüsselung wird eingerichtet …' : 'Entsperren …');
    try {
      if (setupMode) await DB.setup(pw); else await DB.unlock(pw);
      $('#pw1').value = ''; $('#pw2').value = '';
      await loadContacts(); show('list'); requestPersist(); applyHashText();
    } catch (ex) { fail(ex.message); $('#pw1').select(); }
    busy(false);
  });
  $('#btnForgot').addEventListener('click', async () => {
    if (!confirm('Ohne Passwort können die verschlüsselten Daten nicht wiederhergestellt werden. Alle Kontakte, Fotos und Anhänge löschen und mit neuem Passwort beginnen?')) return;
    if (prompt('Zur Bestätigung bitte LÖSCHEN eingeben:') !== 'LÖSCHEN') return;
    await DB.clearAll(true); location.reload();
  });
  function lockNow() { DB.lock(); location.reload(); } // Neuladen entfernt alle entschlüsselten Daten aus dem Speicher

  // Automatische Sperre nach 5 Minuten im Hintergrund
  let hiddenAt = 0;
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) hiddenAt = Date.now();
    else if (hiddenAt && Date.now() - hiddenAt > 5 * 60 * 1000 && DB.unlocked) lockNow();
  });

  /** Kleiner Passwort-Dialog. Liefert die Werte oder null. */
  function askPassword(o) {
    return new Promise((resolve) => {
      const dlg = $('#pwDlg'); const form = $('#pwDlgForm');
      $('#pwDlgTitle').textContent = o.title; $('#pwDlgText').textContent = o.text || '';
      $('#pwDlgFields').innerHTML = o.fields.map((f) => '<label>' + esc(f.label) + '<input type="password" data-k="' + f.id + '" autocomplete="' + (f.ac || 'off') + '"></label>').join('');
      $('#pwDlgErr').classList.add('hidden'); dlg.classList.remove('hidden');
      setTimeout(() => { const i = $('input', dlg); if (i) i.focus(); }, 50);
      const done = (v) => { dlg.classList.add('hidden'); form.onsubmit = null; $('#pwDlgCancel').onclick = null; $('#pwDlgFields').innerHTML = ''; resolve(v); };
      $('#pwDlgCancel').onclick = () => done(null);
      form.onsubmit = async (e) => {
        e.preventDefault();
        const v = {}; $$('input', dlg).forEach((i) => { v[i.dataset.k] = i.value; });
        const showErr = (m) => { $('#pwDlgErr').textContent = m; $('#pwDlgErr').classList.remove('hidden'); };
        const err = o.validate ? o.validate(v) : null; if (err) return showErr(err);
        if (o.check) { const e2 = await o.check(v); if (e2) return showErr(e2); }
        done(v);
      };
    });
  }

  showLock();

  // für Tests
  window.__vk = { state, preprocess, ocrCanvas, getWorker };
})();
