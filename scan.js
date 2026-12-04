'use strict';
/* ---------- Recadrage d'une photo puis conversion en PDF ---------- */

// PDF d'une page contenant l'image JPEG, ajustée au format A4
function jpegToPdf(jpeg, w, h) {
  const [pw, ph] = w > h ? [842, 595] : [595, 842];
  const k = Math.min(pw / w, ph / h), iw = w * k, ih = h * k;
  const draw = `q ${iw.toFixed(2)} 0 0 ${ih.toFixed(2)} ${((pw - iw) / 2).toFixed(2)} ${((ph - ih) / 2).toFixed(2)} cm /I Do Q`;
  const parts = [], offsets = [];
  let size = 0;
  const add = x => { const b = typeof x === 'string' ? new TextEncoder().encode(x) : x; parts.push(b); size += b.length; };
  const obj = (...body) => { offsets.push(size); add(`${offsets.length} 0 obj\n`); body.forEach(add); add('\nendobj\n'); };
  add('%PDF-1.4\n');
  obj('<< /Type /Catalog /Pages 2 0 R >>');
  obj('<< /Type /Pages /Kids [3 0 R] /Count 1 >>');
  obj(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pw} ${ph}] /Resources << /XObject << /I 4 0 R >> >> /Contents 5 0 R >>`);
  obj(`<< /Type /XObject /Subtype /Image /Width ${w} /Height ${h} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpeg.length} >>\nstream\n`, jpeg, '\nendstream');
  obj(`<< /Length ${draw.length} >>\nstream\n${draw}\nendstream`);
  const xref = size;
  add(`xref\n0 ${offsets.length + 1}\n0000000000 65535 f \n`);
  offsets.forEach(o => add(String(o).padStart(10, '0') + ' 00000 n \n'));
  add(`trailer\n<< /Size ${offsets.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
  return new Blob(parts, { type: 'application/pdf' });
}

// Affiche l'écran de recadrage ; renvoie le PDF, ou null si annulé
async function scanToPdf(file) {
  const url = URL.createObjectURL(file), img = new Image();
  img.src = url;
  try { await img.decode(); } finally { URL.revokeObjectURL(url); }

  const k = Math.min(1, 2200 / Math.max(img.width, img.height));
  let source = document.createElement('canvas');
  source.width = Math.round(img.width * k); source.height = Math.round(img.height * k);
  const sctx = source.getContext('2d');
  sctx.fillStyle = '#fff'; sctx.fillRect(0, 0, source.width, source.height);
  sctx.drawImage(img, 0, 0, source.width, source.height);

  const dlg = document.querySelector('#crop'), view = document.createElement('canvas');
  const ctx = view.getContext('2d');
  let scale, box, w, h; // box : bords du cadre, en pixels de l'écran
  const P = 14; // marge pour que les poignées restent entières

  function draw() {
    ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.clearRect(0, 0, view.width, view.height);
    ctx.setTransform(1, 0, 0, 1, P, P); ctx.drawImage(source, 0, 0, w, h);
    const { l, t, r, b } = box;
    ctx.fillStyle = '#0009';
    ctx.fillRect(0, 0, w, t); ctx.fillRect(0, b, w, h - b);
    ctx.fillRect(0, t, l, b - t); ctx.fillRect(r, t, w - r, b - t);
    ctx.strokeStyle = '#ffc857'; ctx.lineWidth = 2; ctx.strokeRect(l, t, r - l, b - t);
    ctx.fillStyle = '#ffc857';
    for (const [x, y] of [[l, t], [r, t], [l, b], [r, b]]) { ctx.beginPath(); ctx.arc(x, y, 11, 0, 7); ctx.fill(); }
  }
  function reset() {
    const maxW = Math.min(440, innerWidth * 0.94 - 40) - 2 * P, maxH = innerHeight * 0.6;
    scale = Math.min(maxW / source.width, maxH / source.height);
    w = Math.round(source.width * scale); h = Math.round(source.height * scale);
    view.width = w + 2 * P; view.height = h + 2 * P;
    box = { l: 0, t: 0, r: w, b: h };
    draw();
  }
  function rotate() {
    const c = document.createElement('canvas');
    c.width = source.height; c.height = source.width;
    const x = c.getContext('2d');
    x.translate(c.width, 0); x.rotate(Math.PI / 2); x.drawImage(source, 0, 0);
    source = c; reset();
  }

  let drag = null;
  const point = e => {
    const r = view.getBoundingClientRect();
    return [(e.clientX - r.left) * view.width / r.width - P, (e.clientY - r.top) * view.height / r.height - P];
  };
  view.onpointerdown = e => {
    const [x, y] = point(e);
    // On déplace le coin le plus proche
    drag = [Math.abs(x - box.l) < Math.abs(x - box.r) ? 'l' : 'r', Math.abs(y - box.t) < Math.abs(y - box.b) ? 't' : 'b'];
    view.setPointerCapture(e.pointerId);
  };
  view.onpointermove = e => {
    if (!drag) return;
    const [x, y] = point(e), clamp = (v, min, max) => Math.max(min, Math.min(max, v)), min = 30;
    const [h, v] = drag;
    box[h] = h === 'l' ? clamp(x, 0, box.r - min) : clamp(x, box.l + min, w);
    box[v] = v === 't' ? clamp(y, 0, box.b - min) : clamp(y, box.t + min, h);
    draw();
  };
  view.onpointerup = view.onpointercancel = () => { drag = null; };

  return new Promise(done => {
    let result = null;
    const validate = async () => {
      const x = Math.round(box.l / scale), y = Math.round(box.t / scale);
      const out = document.createElement('canvas');
      out.width = Math.min(source.width - x, Math.round((box.r - box.l) / scale));
      out.height = Math.min(source.height - y, Math.round((box.b - box.t) / scale));
      out.getContext('2d').drawImage(source, x, y, out.width, out.height, 0, 0, out.width, out.height);
      const blob = await new Promise(ok => out.toBlob(ok, 'image/jpeg', 0.85));
      result = jpegToPdf(new Uint8Array(await blob.arrayBuffer()), out.width, out.height);
      dlg.close();
    };
    const btn = (text, onclick, className = '') => Object.assign(document.createElement('button'), { type: 'button', textContent: text, onclick, className });
    const row = document.createElement('div'); row.className = 'row';
    row.append(btn('Valider', validate, 'primary'), btn('Tourner', rotate), btn('Annuler', () => dlg.close()));
    const help = Object.assign(document.createElement('p'), { textContent: 'Faites glisser les coins pour recadrer.' });
    dlg.replaceChildren(help, view, row);
    dlg.addEventListener('close', () => done(result), { once: true });
    reset(); dlg.showModal();
  });
}
