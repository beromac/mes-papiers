'use strict';
const $ = s => document.querySelector(s);
let db, records = [], current = null;

/* ---------- Stockage local (IndexedDB) ---------- */
const openDB = () => new Promise((ok, ko) => {
  const r = indexedDB.open('mes-papiers', 1);
  r.onupgradeneeded = () => r.result.createObjectStore('records', { keyPath: 'id' });
  r.onsuccess = () => ok(r.result); r.onerror = () => ko(r.error);
});
const write = fn => new Promise((ok, ko) => {
  const t = db.transaction('records', 'readwrite');
  fn(t.objectStore('records'));
  t.oncomplete = ok; t.onerror = t.onabort = () => ko(t.error);
});
const readAll = () => new Promise((ok, ko) => {
  const r = db.transaction('records').objectStore('records').getAll();
  r.onsuccess = () => ok(r.result); r.onerror = () => ko(r.error);
});
async function save(rec) {
  rec.id ||= Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
  rec.updated = Date.now();
  try { await write(s => s.put(rec)); }
  catch (e) { alert('Enregistrement impossible (espace insuffisant ?)'); throw e; }
  await refresh();
}
async function remove(rec) {
  if (!confirm('Supprimer définitivement ?')) return;
  const ids = [rec.id, ...records.filter(r => r.folder === rec.id).map(r => r.id)];
  await write(s => ids.forEach(id => s.delete(id)));
  if (current === rec.id) current = null;
  await refresh();
}
async function refresh() { records = await readAll(); render(); }

/* ---------- Outils d'affichage ---------- */
function el(tag, props = {}, ...kids) {
  const e = Object.assign(document.createElement(tag), props);
  e.append(...kids.filter(Boolean));
  return e;
}
const button = (text, onclick, className = '') => el('button', { type: 'button', textContent: text, onclick, className });
const frDate = d => new Date(d.slice(0, 10) + 'T00:00').toLocaleDateString('fr-FR');
const daysLeft = d => Math.round((new Date(d.slice(0, 10) + 'T00:00') - new Date().setHours(0, 0, 0, 0)) / 864e5);

/* ---------- Formulaires ---------- */
const FORMS = {
  folder: ['Dossier', [['name', 'Nom (ex. Clio de Marie)', 'text', true], ['category', 'Type', ['Voiture', 'Maison', 'Identité', 'Santé', 'Autre']],
    ['plate', 'Immatriculation', 'text'], ['model', 'Marque et modèle', 'text'], ['vin', 'N° de série (VIN)', 'text'], ['photo', 'Photo de la voiture', 'image']]],
  contract: ['Contrat / assurance', [['name', 'Intitulé (ex. Assurance auto)', 'text', true], ['company', 'Compagnie', 'text'], ['number', 'N° de contrat', 'text'],
    ['phone', 'Téléphone assistance', 'tel'], ['website', "Site web de l'assureur (ex. www.monassureur.fr)", 'text'], ['end', "Date d'échéance", 'date'], ['notes', 'Notes', 'area']]],
  deadline: ['Rappel / rendez-vous', [['name', 'Objet', ['Contrôle technique', 'Contre-visite', 'Révision', 'Assurance', 'Rendez-vous garage', 'Autre']],
    ['due', 'Date limite', 'date'], ['appointment', 'Date et heure du rendez-vous', 'datetime-local'], ['place', 'Lieu', 'text'],
    ['before', 'Me prévenir combien de jours avant', 'number'], ['notes', 'Notes', 'area']]],
  doc: ['Document', [['name', 'Nom (ex. Carte grise)', 'text', true], ['file', '', 'file']]]
};

// Adresse web complète (http ou https uniquement), sinon chaîne vide
function webLink(text) {
  try {
    const u = new URL(/^[a-z][a-z0-9+.-]*:/i.test(text) ? text : 'https://' + text);
    return /^https?:$/.test(u.protocol) && u.hostname.includes('.') ? u.href : '';
  } catch { return ''; }
}

function shrink(file) {
  return new Promise((ok, ko) => {
    const url = URL.createObjectURL(file), img = new Image();
    img.onload = () => {
      const k = Math.min(1, 1000 / Math.max(img.width, img.height));
      const c = el('canvas', { width: img.width * k, height: img.height * k });
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      URL.revokeObjectURL(url); ok(c.toDataURL('image/jpeg', 0.82));
    };
    img.onerror = () => ko(new Error('image'));
    img.src = url;
  });
}

function edit(type, rec = {}) {
  const [title, fields] = FORMS[type], dlg = $('#dlg'), inputs = {};
  let picked = null; // document choisi : { file, filename }
  const form = el('form', {}, el('h2', { textContent: title }));
  for (const [key, label, kind, required] of fields) {
    let input;
    if (Array.isArray(kind)) input = el('select', {}, ...kind.map(v => el('option', { textContent: v })));
    else if (kind === 'area') input = el('textarea', { rows: 3 });
    else if (kind === 'image') input = el('input', { type: 'file', accept: 'image/*' });
    else if (kind === 'file') {
      const status = el('div', { className: 'mut', textContent: rec.filename ? 'Fichier actuel : ' + rec.filename : '' });
      const choose = async e => {
        const f = e.target.files[0];
        e.target.value = '';
        if (!f) return;
        if (f.type === 'application/pdf') picked = { file: f, filename: f.name };
        else {
          let pdf;
          try { pdf = await scanToPdf(f); } catch { return alert('Photo illisible : choisissez un JPEG ou un PNG.'); }
          if (!pdf) return;
          const base = inputs.name.value.trim().replace(/[\\/:*?"<>|]/g, '-') || 'document';
          picked = { file: pdf, filename: base + '.pdf' };
        }
        status.textContent = 'Prêt à enregistrer : ' + picked.filename;
      };
      form.append(
        el('label', {}, 'Prendre une photo', el('input', { type: 'file', accept: 'image/*', capture: 'environment', onchange: choose })),
        el('label', {}, 'Ou choisir une image ou un PDF', el('input', { type: 'file', accept: 'image/*,application/pdf', onchange: choose })),
        status);
      continue;
    }
    else input = el('input', { type: kind, required: !!required });
    if (kind === 'number') input.min = 1;
    if (input.type !== 'file') input.value = rec[key] ?? (key === 'before' ? 30 : Array.isArray(kind) ? kind[0] : '');
    inputs[key] = input;
    form.append(el('label', {}, label, input));
  }
  form.append(el('div', { className: 'row' },
    el('button', { textContent: 'Enregistrer', className: 'primary' }),
    button('Annuler', () => dlg.close())));
  form.onsubmit = async e => {
    e.preventDefault();
    if (type === 'deadline' && !inputs.due.value && !inputs.appointment.value)
      return alert('Indiquez une date limite ou une date de rendez-vous.');
    if (type === 'doc' && !picked && !rec.file) return alert('Ajoutez une photo ou un PDF.');
    const out = { ...rec, type, folder: type === 'folder' ? undefined : rec.folder || current };
    for (const [key, , kind] of fields) {
      const i = inputs[key];
      if (kind === 'file') { if (picked) Object.assign(out, picked); continue; }
      if (kind === 'image') { if (i.files[0]) try { out.photo = await shrink(i.files[0]); } catch { return alert('Photo illisible : choisissez un JPEG ou un PNG.'); } }
      else out[key] = i.value.trim();
    }
    if (out.website) {
      const link = webLink(out.website);
      if (!link) return alert('Adresse de site web non valide.');
      out.website = link;
    }
    await save(out); dlg.close();
  };
  dlg.replaceChildren(form); dlg.showModal();
}

/* ---------- Rappels ---------- */
// Date à surveiller : le rendez-vous à venir, sinon la date limite
function nextDate(r) {
  if (r.type === 'contract') return r.end;
  if (r.appointment && daysLeft(r.appointment) >= 0) return r.appointment;
  return r.due || r.appointment;
}
const dated = () => records.filter(r => !r.done && (r.type === 'deadline' || r.type === 'contract') && nextDate(r));
const isUrgent = r => daysLeft(nextDate(r)) <= Number(r.before || 30);

function downloadFile(blob, name) {
  const a = el('a', { href: URL.createObjectURL(blob), download: name });
  a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 60000);
}

// Fichier agenda : le téléphone ou le PC sonne même si l'appli est fermée
function toCalendar(r) {
  const esc = s => String(s || '').replace(/[\;,]/g, '\\$&').replace(/\r?\n/g, '\\n');
  const utc = d => d.toISOString().replace(/[-:]|\.\d{3}/g, '');
  const day = d => d.replace(/-/g, '');
  const when = nextDate(r), folder = records.find(f => f.id === r.folder);
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Mes Papiers//FR', 'BEGIN:VEVENT',
    `UID:${r.id}@mes-papiers`, `DTSTAMP:${utc(new Date())}`];
  if (when.includes('T')) lines.push(`DTSTART:${utc(new Date(when))}`, `DTEND:${utc(new Date(+new Date(when) + 36e5))}`);
  else {
    const end = new Date(when + 'T00:00Z'); end.setUTCDate(end.getUTCDate() + 1);
    lines.push(`DTSTART;VALUE=DATE:${day(when)}`, `DTEND;VALUE=DATE:${day(end.toISOString().slice(0, 10))}`);
  }
  const title = `${r.name} - ${folder?.name || ''}`;
  lines.push(`SUMMARY:${esc(title)}`, `LOCATION:${esc(r.place)}`);
  for (const trigger of new Set([`-P${Number(r.before || 30)}D`, '-P1D']))
    lines.push('BEGIN:VALARM', `TRIGGER:${trigger}`, 'ACTION:DISPLAY', `DESCRIPTION:${esc(title)}`, 'END:VALARM');
  lines.push('END:VEVENT', 'END:VCALENDAR');
  downloadFile(new Blob([lines.join('\r\n') + '\r\n'], { type: 'text/calendar' }), 'rappel.ics');
}

function card(r, showFolder) {
  const info = [], actions = [];
  let cls = 'card';
  if (showFolder) info.push(records.find(f => f.id === r.folder)?.name);
  if (r.type === 'contract') info.push(r.company, r.number && 'Contrat n° ' + r.number, r.phone && 'Tél. ' + r.phone, r.end && 'Échéance ' + frDate(r.end));
  if (r.type === 'deadline') info.push(r.due && 'Avant le ' + frDate(r.due),
    r.appointment && 'RDV ' + new Date(r.appointment).toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' }), r.place, r.done && 'Terminé');
  if (r.type === 'doc') info.push(r.filename);
  info.push(r.notes);
  if (r.type !== 'doc' && !r.done && nextDate(r)) {
    const n = daysLeft(nextDate(r));
    if (n < 0) { cls += ' late'; info.push(`Dépassé de ${-n} j`); }
    else { if (isUrgent(r)) cls += ' soon'; info.push(n ? `Dans ${n} j` : "Aujourd'hui"); }
    actions.push(button("Ajouter à l'agenda", () => toCalendar(r)));
  }
  const site = r.type === 'contract' && r.website && webLink(r.website);
  if (site) actions.push(button('Aller sur le site', () => window.open(site, '_blank', 'noopener,noreferrer'), 'primary'));
  if (r.type === 'deadline') actions.push(button(r.done ? 'Réactiver' : 'Fait', () => save({ ...r, done: !r.done })));
  if (r.type === 'doc') actions.push(button('Ouvrir', () => viewDoc(r)), button('Télécharger', () => downloadFile(r.file, r.filename)));
  actions.push(button('Modifier', () => edit(r.type, r)), button('Supprimer', () => remove(r), 'danger'));
  return el('div', { className: cls }, el('strong', { textContent: r.name }),
    ...info.filter(Boolean).map(t => el('div', { className: 'mut', textContent: t })),
    el('div', { className: 'row' }, ...actions));
}

function viewDoc(r) {
  // Les images s'affichent dans l'appli ; les PDF sont ouverts par le lecteur de l'appareil
  if (!/^image\/(jpeg|png|webp|gif)$/.test(r.file.type)) return downloadFile(r.file, r.filename);
  const dlg = $('#dlg'), url = URL.createObjectURL(r.file);
  dlg.replaceChildren(el('img', { src: url, className: 'hero full', alt: r.name }), button('Fermer', () => dlg.close()));
  dlg.addEventListener('close', () => URL.revokeObjectURL(url), { once: true });
  dlg.showModal();
}

/* ---------- Écrans ---------- */
function render() {
  const main = $('#main'), folder = records.find(r => r.id === current);
  $('#back').hidden = !folder;
  $('#title').textContent = folder ? folder.name : 'Mes Papiers';
  main.replaceChildren();
  if (!folder) {
    const urgent = dated().filter(isUrgent).sort((a, b) => nextDate(a).localeCompare(nextDate(b)));
    if (urgent.length) main.append(el('h2', { textContent: 'À prévoir' }), ...urgent.map(r => card(r, true)));
    if ('Notification' in window && Notification.permission === 'default')
      main.append(button('Activer les notifications', async () => { await Notification.requestPermission(); render(); notify(); }));
    const folders = records.filter(r => r.type === 'folder').sort((a, b) => a.name.localeCompare(b.name));
    main.append(el('h2', { textContent: 'Mes dossiers' }), button('+ Nouveau dossier', () => edit('folder'), 'primary'),
      el('div', { className: 'grid' }, ...folders.map(f => el('button', { className: 'folder', onclick: () => { current = f.id; history.pushState({}, ''); render(); scrollTo(0, 0); } },
        f.photo ? el('img', { src: f.photo, alt: f.name }) : el('span', { className: 'noimg', textContent: f.category === 'Voiture' ? '🚗' : '📁' }),
        el('div', { className: 't' }, el('strong', { textContent: f.name }), el('div', { className: 'mut', textContent: f.plate || f.category }))))));
    return;
  }
  if (folder.photo) main.append(el('img', { className: 'hero', src: folder.photo, alt: folder.name }));
  main.append(el('div', { className: 'mut', textContent: [folder.category, folder.model, folder.plate, folder.vin && 'VIN ' + folder.vin].filter(Boolean).join(' · ') }),
    el('div', { className: 'row' }, button('Modifier le dossier', () => edit('folder', folder)), button('Supprimer le dossier', () => remove(folder), 'danger')));
  for (const [type, label, add] of [['contract', 'Assurances et contrats', '+ Contrat'], ['deadline', 'Contrôle technique et rendez-vous', '+ Rappel'], ['doc', 'Documents', '+ Document']])
    main.append(el('h2', { textContent: label }), ...records.filter(r => r.folder === current && r.type === type).map(r => card(r)),
      button(add, () => edit(type), 'primary'));
}

async function notify() {
  if (!('Notification' in window) || Notification.permission !== 'granted') return;
  const n = dated().filter(isUrgent).length, today = new Date().toDateString();
  if (!n || localStorage.getItem('notified') === today) return;
  const reg = await navigator.serviceWorker?.ready;
  reg?.showNotification('Mes Papiers', { body: `${n} échéance(s) à prévoir`, icon: 'icon-192.png' });
  localStorage.setItem('notified', today);
}

/* ---------- Sauvegarde et transfert PC <-> Android ---------- */
const toDataURL = blob => new Promise((ok, ko) => { const f = new FileReader(); f.onload = () => ok(f.result); f.onerror = ko; f.readAsDataURL(blob); });
function fromDataURL(s) {
  const [head, b64] = s.split(',');
  return new Blob([Uint8Array.from(atob(b64), c => c.charCodeAt(0))], { type: head.slice(5).split(';')[0] });
}
async function exportData() {
  const out = await Promise.all(records.map(async r => r.file ? { ...r, file: await toDataURL(r.file) } : r));
  downloadFile(new Blob([JSON.stringify({ app: 'mes-papiers', records: out })], { type: 'application/json' }),
    `sauvegarde-mes-papiers-${new Date().toISOString().slice(0, 10)}.json`);
}
async function importData(file) {
  try {
    const data = JSON.parse(await file.text());
    if (data.app !== 'mes-papiers' || !Array.isArray(data.records)) throw new Error('format');
    const known = new Map(records.map(r => [r.id, r.updated]));
    // Fusion : pour une même fiche, la version la plus récente gagne
    const fresh = data.records.filter(r => r.id && !(known.get(r.id) >= r.updated))
      .map(r => r.file ? { ...r, file: fromDataURL(r.file) } : r);
    await write(s => fresh.forEach(r => s.put(r)));
    await refresh(); $('#dlg').close();
    alert(`${fresh.length} élément(s) importé(s).`);
  } catch { alert('Ce fichier de sauvegarde est illisible.'); }
}
$('#menuBtn').onclick = () => {
  const input = el('input', { type: 'file', accept: '.json,application/json', onchange: () => input.files[0] && importData(input.files[0]) });
  $('#dlg').replaceChildren(el('h2', { textContent: 'Sauvegarde' }),
    el('p', { textContent: "Le fichier contient tous vos papiers, sans chiffrement. Gardez-le en lieu sûr et ne le déposez jamais sur GitHub." }),
    button('Exporter une sauvegarde', exportData, 'primary'), el('label', {}, 'Importer une sauvegarde', input),
    button('Fermer', () => $('#dlg').close()));
  $('#dlg').showModal();
};
$('#back').onclick = () => history.back();
addEventListener('popstate', () => { current = null; $('#crop').close(); $('#dlg').close(); render(); });

(async () => {
  db = await openDB();
  navigator.storage?.persist?.();
  await refresh();
  if ('serviceWorker' in navigator) { await navigator.serviceWorker.register('sw.js'); notify(); }
})();
