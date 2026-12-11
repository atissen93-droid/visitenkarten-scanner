/* PP-OCRv5 (Erkennung + Texterkennung) mit ONNX Runtime – ohne OpenCV.
 * Läuft im Browser (onnxruntime-web) und in Node (Tests). */
(function (root) {
  'use strict';
  const MEAN = [0.485, 0.456, 0.406]; const STD = [0.229, 0.224, 0.225];

  function create(ort, detModel, recModel, dictText, opts) {
    opts = Object.assign({ maxSide: 1280, thresh: 0.3, boxThresh: 0.5, unclip: 1.6, bgr: true }, opts || {});
    const dict = dictText.replace(/\r/g, '').split('\n').filter((c) => c !== '');
    const chars = ['<blank>'].concat(dict, [' ']);
    let det, rec;
    async function init(sessOpts) {
      det = det || await ort.InferenceSession.create(detModel, sessOpts);
      rec = rec || await ort.InferenceSession.create(recModel, sessOpts);
    }

    /** img: {data: Uint8ClampedArray RGBA, width, height} */
    async function detect(img) {
      const s = Math.min(1, opts.maxSide / Math.max(img.width, img.height));
      const w = Math.max(32, Math.round(img.width * s / 32) * 32);
      const h = Math.max(32, Math.round(img.height * s / 32) * 32);
      const input = new Float32Array(3 * w * h);
      const sx = img.width / w; const sy = img.height / h;
      for (let y = 0; y < h; y++) {
        const yy = Math.min(img.height - 1, Math.floor((y + 0.5) * sy));
        for (let x = 0; x < w; x++) {
          const xx = Math.min(img.width - 1, Math.floor((x + 0.5) * sx));
          const p = (yy * img.width + xx) * 4;
          for (let c = 0; c < 3; c++) {
            const src = opts.bgr ? img.data[p + 2 - c] : img.data[p + c];
            input[c * w * h + y * w + x] = (src / 255 - MEAN[c]) / STD[c];
          }
        }
      }
      const feeds = {}; feeds[det.inputNames[0]] = new ort.Tensor('float32', input, [1, 3, h, w]);
      const out = await det.run(feeds);
      const prob = out[det.outputNames[0]].data; // [1,1,h,w]
      // Binärkarte, zusammenhängende Flächen → Boxen
      const mask = new Uint8Array(w * h);
      for (let i = 0; i < w * h; i++) mask[i] = prob[i] > opts.thresh ? 1 : 0;
      const lab = new Uint8Array(w * h); const boxes = []; const stack = []; const pix = [];
      for (let i = 0; i < w * h; i++) {
        if (!mask[i] || lab[i]) continue;
        pix.length = 0; let sum = 0; stack.push(i); lab[i] = 1;
        while (stack.length) {
          const q = stack.pop(); const qx = q % w; pix.push(q); sum += prob[q];
          if (qx > 0 && mask[q - 1] && !lab[q - 1]) { lab[q - 1] = 1; stack.push(q - 1); }
          if (qx < w - 1 && mask[q + 1] && !lab[q + 1]) { lab[q + 1] = 1; stack.push(q + 1); }
          if (q >= w && mask[q - w] && !lab[q - w]) { lab[q - w] = 1; stack.push(q - w); }
          if (q < w * (h - 1) && mask[q + w] && !lab[q + w]) { lab[q + w] = 1; stack.push(q + w); }
        }
        const n = pix.length;
        if (n < 8 || sum / n < opts.boxThresh) continue;
        // Hauptachse (PCA) → gedrehtes Rechteck, damit schräge Karten sauber gelesen werden
        let mx = 0, my = 0; for (const q of pix) { mx += q % w; my += (q / w) | 0; } mx /= n; my /= n;
        let cxx = 0, cyy = 0, cxy = 0;
        for (const q of pix) { const dx = q % w - mx; const dy = ((q / w) | 0) - my; cxx += dx * dx; cyy += dy * dy; cxy += dx * dy; }
        let th = 0.5 * Math.atan2(2 * cxy, cxx - cyy);
        const tr = cxx + cyy; const det2 = Math.sqrt(Math.max(0, (cxx - cyy) * (cxx - cyy) / 4 + cxy * cxy));
        const l1 = tr / 2 + det2; const l2 = tr / 2 - det2;
        if (l1 < 4 * Math.max(l2, 1e-6) || Math.abs(th) > Math.PI / 4) th = 0; // kurze/quadratische Flächen nicht drehen
        const c = Math.cos(th); const sn = Math.sin(th);
        let u0 = Infinity, u1 = -Infinity, v0 = Infinity, v1 = -Infinity;
        for (const q of pix) { const dx = q % w - mx; const dy = ((q / w) | 0) - my; const u = dx * c + dy * sn; const v = -dx * sn + dy * c; if (u < u0) u0 = u; if (u > u1) u1 = u; if (v < v0) v0 = v; if (v > v1) v1 = v; }
        const L = u1 - u0 + 1; const T = v1 - v0 + 1;
        if (T < 2) continue;
        const d = (L * T) * opts.unclip / (2 * (L + T));
        boxes.push({ cx: mx, cy: my, c, s: sn, u0: u0 - d, u1: u1 + 1 + d, v0: v0 - d, v1: v1 + 1 + d, sx, sy, score: sum / n,
          // achsenparallele Hülle im Originalbild (für Sortierung)
          x0: (mx + Math.min(u0 * c, u1 * c) - d) * sx, y0: (my + v0 - d) * sy, x1: (mx + Math.max(u0 * c, u1 * c) + d) * sx, y1: (my + v1 + d) * sy });
      }
      return boxes;
    }

    async function recognizeBox(img, b) {
      const H = 48; const Lu = b.u1 - b.u0; const Tv = b.v1 - b.v0;
      const W = Math.max(16, Math.min(1600, Math.ceil(H * (Lu * b.sx) / (Tv * b.sy))));
      const input = new Float32Array(3 * H * W);
      for (let y = 0; y < H; y++) {
        const v = b.v0 + (y + 0.5) * Tv / H;
        for (let x = 0; x < W; x++) {
          const u = b.u0 + (x + 0.5) * Lu / W;
          const fx = (b.cx + u * b.c - v * b.s) * b.sx; const fy = (b.cy + u * b.s + v * b.c) * b.sy;
          const x0 = Math.max(0, Math.min(img.width - 1, Math.floor(fx - 0.5))); const y0 = Math.max(0, Math.min(img.height - 1, Math.floor(fy - 0.5)));
          const x1 = Math.min(img.width - 1, x0 + 1); const y1 = Math.min(img.height - 1, y0 + 1);
          const ax = Math.max(0, Math.min(1, fx - 0.5 - x0)); const ay = Math.max(0, Math.min(1, fy - 0.5 - y0));
          for (let ci = 0; ci < 3; ci++) {
            const ch = opts.bgr ? 2 - ci : ci;
            const val = (img.data[(y0 * img.width + x0) * 4 + ch] * (1 - ax) + img.data[(y0 * img.width + x1) * 4 + ch] * ax) * (1 - ay) +
                        (img.data[(y1 * img.width + x0) * 4 + ch] * (1 - ax) + img.data[(y1 * img.width + x1) * 4 + ch] * ax) * ay;
            input[ci * H * W + y * W + x] = (val / 255 - 0.5) / 0.5;
          }
        }
      }
      const feeds = {}; feeds[rec.inputNames[0]] = new ort.Tensor('float32', input, [1, 3, H, W]);
      const out = await rec.run(feeds); const t = out[rec.outputNames[0]];
      const [, T, C] = t.dims; const d = t.data;
      let text = ''; let last = -1; let confSum = 0; let confN = 0;
      for (let i = 0; i < T; i++) {
        let best = 0; let bv = -1;
        for (let c = 0; c < C; c++) { const v = d[i * C + c]; if (v > bv) { bv = v; best = c; } }
        if (best !== 0 && best !== last) { text += chars[best] || ''; confSum += bv; confN++; }
        last = best;
      }
      return { text: text.trim(), conf: confN ? confSum / confN : 0 };
    }

    /** Gesamter Ablauf. Liefert Zeilen mit Text, Höhe, Position, Konfidenz (0–100). */
    async function recognize(img, onProgress) {
      const boxes = await detect(img);
      const merged = boxes;
      const lines = [];
      for (let i = 0; i < merged.length; i++) {
        const b = merged[i];
        const r = await recognizeBox(img, b);
        if (onProgress) onProgress((i + 1) / merged.length);
        if (r.text) lines.push({ text: r.text, conf: Math.round(r.conf * 100), height: (b.v1 - b.v0) * b.sy, y: (b.cy + b.v0) * b.sy, x: b.x0, w: b.x1 - b.x0 });
      }
      // Nebeneinanderliegende Wörter derselben Zeile (gleiche Höhe, kleiner Abstand) verbinden
      lines.sort((a, b) => a.x - b.x);
      const out = [];
      for (const l of lines) {
        const cy = l.y + l.height / 2;
        const m = out.find((o) => {
          const oc = o.y + o.height / 2; const hh = Math.min(o.height, l.height);
          const ratio = Math.max(o.height, l.height) / Math.max(1, hh);
          const gap = l.x - o.xEnd;
          return Math.abs(oc - cy) < hh * 0.4 && ratio < 1.45 && gap > -hh * 0.5 && gap < hh * 1.6;
        });
        if (m) { m.text += ' ' + l.text; m.xEnd = l.x + l.w; m.conf = Math.min(m.conf, l.conf); }
        else out.push(Object.assign({}, l, { xEnd: l.x + l.w }));
      }
      out.sort((a, b) => (Math.abs(a.y - b.y) < Math.min(a.height, b.height) * 0.5 ? a.x - b.x : a.y - b.y));
      return out;
    }
    return { init, detect, recognize };
  }
  root.PPOCR = { create };
  if (typeof module !== 'undefined') module.exports = root.PPOCR;
})(typeof window !== 'undefined' ? window : globalThis);
