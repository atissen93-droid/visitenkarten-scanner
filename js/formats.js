/* Import/Export: vCard, CSV, ZIP – alles lokal. */
(function (global) {
  'use strict';

  const FIELDS = ['prefix', 'firstName', 'lastName', 'company', 'department', 'title', 'phoneWork', 'phoneMobile', 'fax',
    'phoneOther', 'email', 'website', 'street', 'zip', 'city', 'country', 'event', 'notes'];

  const LABELS = {
    prefix: 'Titel/Anrede', firstName: 'Vorname', lastName: 'Nachname', company: 'Firma', department: 'Abteilung',
    title: 'Position', phoneWork: 'Telefon', phoneMobile: 'Mobil', fax: 'Fax', phoneOther: 'Telefon 2', email: 'E-Mail',
    website: 'Website', street: 'Straße', zip: 'PLZ', city: 'Ort', country: 'Land', event: 'Kennengelernt bei', notes: 'Notizen'
  };

  function displayName(c) {
    const n = [c.prefix, c.firstName, c.lastName].filter(Boolean).join(' ').trim();
    return n || c.company || c.email || 'Ohne Namen';
  }

  /* ---------------- vCard ---------------- */
  function vEsc(s) { return String(s || '').replace(/\\/g, '\\\\').replace(/\n/g, '\\n').replace(/\r/g, '').replace(/;/g, '\\;').replace(/,/g, '\\,'); }

  function fold(line) {
    // Zeilen auf max. 75 Byte falten (UTF-8-sicher)
    const enc = new TextEncoder();
    if (enc.encode(line).length <= 75) return line;
    const out = []; let cur = ''; let curLen = 0; let limit = 75;
    for (const ch of line) {
      const l = enc.encode(ch).length;
      if (curLen + l > limit) { out.push(cur); cur = ''; curLen = 0; limit = 74; }
      cur += ch; curLen += l;
    }
    if (cur) out.push(cur);
    return out.join('\r\n ');
  }

  function toVCard(c, opts) {
    opts = opts || {};
    const L = ['BEGIN:VCARD', 'VERSION:3.0'];
    L.push('N:' + [vEsc(c.lastName), vEsc(c.firstName), '', vEsc(c.prefix), ''].join(';'));
    L.push('FN:' + vEsc(displayName(c)));
    if (c.company || c.department) L.push('ORG:' + vEsc(c.company) + (c.department ? ';' + vEsc(c.department) : ''));
    if (c.title) L.push('TITLE:' + vEsc(c.title));
    if (c.phoneWork) L.push('TEL;TYPE=WORK,VOICE:' + vEsc(c.phoneWork));
    if (c.phoneMobile) L.push('TEL;TYPE=CELL,VOICE:' + vEsc(c.phoneMobile));
    if (c.fax) L.push('TEL;TYPE=WORK,FAX:' + vEsc(c.fax));
    if (c.phoneOther) L.push('TEL;TYPE=VOICE:' + vEsc(c.phoneOther));
    if (c.email) L.push('EMAIL;TYPE=INTERNET,WORK:' + vEsc(c.email));
    if (c.website) L.push('URL:' + vEsc(/^https?:/i.test(c.website) ? c.website : 'https://' + c.website));
    if (c.street || c.city || c.zip || c.country) L.push('ADR;TYPE=WORK:;;' + [vEsc(c.street), vEsc(c.city), '', vEsc(c.zip), vEsc(c.country)].join(';'));
    const note = [c.event ? 'Kennengelernt bei: ' + c.event : '', c.notes || ''].filter(Boolean).join('\n');
    if (note) L.push('NOTE:' + vEsc(note));
    if (opts.photoBase64) L.push('PHOTO;ENCODING=b;TYPE=JPEG:' + opts.photoBase64);
    L.push('REV:' + (c.updatedAt || new Date().toISOString()));
    L.push('END:VCARD');
    return L.map(fold).join('\r\n') + '\r\n';
  }

  function qpDecode(s, charset) {
    const bytes = [];
    s = s.replace(/=\r?\n/g, '');
    for (let i = 0; i < s.length; i++) {
      if (s[i] === '=' && /^[0-9A-F]{2}$/i.test(s.substr(i + 1, 2))) { bytes.push(parseInt(s.substr(i + 1, 2), 16)); i += 2; }
      else bytes.push(s.charCodeAt(i) & 0xff);
    }
    try { return new TextDecoder(charset || 'utf-8').decode(new Uint8Array(bytes)); } catch (e) { return new TextDecoder('utf-8').decode(new Uint8Array(bytes)); }
  }
  function vUnesc(s) { return String(s || '').replace(/\\n/gi, '\n').replace(/\\([,;:\\])/g, '$1'); }
  function splitUnescaped(s, sep) {
    const out = []; let cur = '';
    for (let i = 0; i < s.length; i++) {
      if (s[i] === '\\' && i + 1 < s.length) { cur += s[i] + s[i + 1]; i++; continue; }
      if (s[i] === sep) { out.push(cur); cur = ''; } else cur += s[i];
    }
    out.push(cur); return out;
  }

  /** Liefert [{contact, photo: {base64,type}|null}] */
  function parseVCards(text) {
    // QP-Softbreaks und Faltung auflösen
    text = text.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
    const raw = text.split('\n'); const lines = [];
    raw.forEach((l) => {
      if (/^[ \t]/.test(l) && lines.length) lines[lines.length - 1] += l.slice(1);
      else if (lines.length && /QUOTED-PRINTABLE/i.test(lines[lines.length - 1]) && /=$/.test(lines[lines.length - 1])) lines[lines.length - 1] = lines[lines.length - 1].slice(0, -1) + l;
      else lines.push(l);
    });
    const result = []; let c = null; let photo = null;
    lines.forEach((line) => {
      if (/^BEGIN:VCARD/i.test(line)) { c = emptyContact(); photo = null; return; }
      if (/^END:VCARD/i.test(line)) { if (c) result.push({ contact: c, photo }); c = null; return; }
      if (!c) return;
      const idx = line.indexOf(':'); if (idx < 0) return;
      let head = line.slice(0, idx); let val = line.slice(idx + 1);
      head = head.replace(/^item\d+\./i, '');
      const parts = head.split(';'); const name = parts[0].toUpperCase();
      const params = parts.slice(1).join(';').toUpperCase();
      const cs = (params.match(/CHARSET=([^;:]+)/) || [])[1];
      if (/QUOTED-PRINTABLE/.test(params)) val = qpDecode(val, cs);
      const types = params;
      switch (name) {
        case 'N': {
          const p = splitUnescaped(val, ';').map(vUnesc);
          c.lastName = p[0] || ''; c.firstName = [p[1], p[2]].filter(Boolean).join(' '); c.prefix = p[3] || ''; break;
        }
        case 'FN': c._fn = vUnesc(val); break;
        case 'ORG': { const p = splitUnescaped(val, ';').map(vUnesc); c.company = p[0] || ''; c.department = p.slice(1).filter(Boolean).join(', '); break; }
        case 'TITLE': c.title = vUnesc(val); break;
        case 'ROLE': if (!c.title) c.title = vUnesc(val); break;
        case 'TEL': {
          const v = vUnesc(val).replace(/^tel:/i, '');
          if (/FAX/.test(types)) setFirst(c, ['fax', 'phoneOther'], v);
          else if (/CELL|MOBILE|IPHONE/.test(types)) setFirst(c, ['phoneMobile', 'phoneOther'], v);
          else setFirst(c, ['phoneWork', 'phoneOther'], v);
          break;
        }
        case 'EMAIL': { const v = vUnesc(val).replace(/^mailto:/i, ''); if (!c.email) c.email = v; else c.notes = addN(c.notes, 'Weitere E-Mail: ' + v); break; }
        case 'URL': if (!c.website) c.website = vUnesc(val); break;
        case 'ADR': {
          if (c.street || c.city) break;
          const p = splitUnescaped(val, ';').map(vUnesc);
          c.street = [p[0], p[1], p[2]].filter(Boolean).join(', ').replace(/\n/g, ', ');
          c.city = p[3] || ''; c.zip = p[5] || ''; c.country = p[6] || ''; break;
        }
        case 'NOTE': c.notes = addN(c.notes, vUnesc(val)); break;
        case 'PHOTO': {
          if (/^data:/i.test(val)) { const m = val.match(/^data:([^;]+);base64,(.*)$/i); if (m) photo = { type: m[1], base64: m[2] }; }
          else if (/ENCODING=B|BASE64/.test(params)) { const t = (params.match(/TYPE=([A-Z]+)/) || [])[1] || 'JPEG'; photo = { type: 'image/' + t.toLowerCase(), base64: val.replace(/\s/g, '') }; }
          break;
        }
        default: break;
      }
    });
    result.forEach(({ contact }) => {
      if (!contact.firstName && !contact.lastName && contact._fn) {
        const ws = contact._fn.split(' '); contact.lastName = ws.length > 1 ? ws.pop() : ''; contact.firstName = ws.join(' ');
        if (!contact.lastName && !contact.company) { contact.lastName = contact.firstName; contact.firstName = ''; }
      }
      delete contact._fn;
      const m = (contact.notes || '').match(/^Kennengelernt bei: (.*)$/m);
      if (m) { contact.event = m[1]; contact.notes = contact.notes.replace(m[0], '').trim(); }
    });
    return result;
  }
  function setFirst(c, keys, v) { for (const k of keys) { if (!c[k]) { c[k] = v; return; } } c.notes = addN(c.notes, 'Weitere Nummer: ' + v); }
  function addN(a, b) { return a ? a + '\n' + b : b; }
  function emptyContact() { const c = {}; FIELDS.forEach((f) => { c[f] = ''; }); return c; }

  /* ---------------- CSV ---------------- */
  const OUTLOOK_HEADERS = {
    prefix: 'Title', firstName: 'First Name', lastName: 'Last Name', company: 'Company', department: 'Department', title: 'Job Title',
    street: 'Business Street', city: 'Business City', zip: 'Business Postal Code', country: 'Business Country/Region',
    fax: 'Business Fax', phoneWork: 'Business Phone', phoneOther: 'Business Phone 2', phoneMobile: 'Mobile Phone',
    email: 'E-mail Address', website: 'Web Page', notes: 'Notes', event: 'Categories'
  };

  function csvCell(v, sep) {
    const s = String(v == null ? '' : v);
    // Schutz vor Formel-Injektion in Excel
    const safe = /^[=+\-@\t\r]/.test(s) && !/^\+?\d[\d\s\-\/()]*$/.test(s) ? "'" + s : s;
    return '"' + safe.replace(/"/g, '""') + '"';
  }

  function toCSV(contacts, variant) {
    if (variant === 'outlook') {
      const keys = Object.keys(OUTLOOK_HEADERS);
      const rows = [keys.map((k) => csvCell(OUTLOOK_HEADERS[k])).join(',')];
      contacts.forEach((c) => rows.push(keys.map((k) => csvCell(c[k])).join(',')));
      return '\ufeff' + rows.join('\r\n') + '\r\n';
    }
    const keys = FIELDS.concat(['createdAt']);
    const head = keys.map((k) => csvCell(k === 'createdAt' ? 'Erfasst am' : LABELS[k], ';')).join(';');
    const rows = [head];
    contacts.forEach((c) => rows.push(keys.map((k) => csvCell(k === 'createdAt' ? (c.createdAt || '').slice(0, 10) : c[k], ';')).join(';')));
    return '\ufeff' + rows.join('\r\n') + '\r\n';
  }

  function parseCSVText(text) {
    text = text.replace(/^\ufeff/, '');
    const first = text.split(/\r?\n/)[0] || '';
    const counts = { ';': (first.match(/;/g) || []).length, ',': (first.match(/,/g) || []).length, '\t': (first.match(/\t/g) || []).length };
    const sep = Object.keys(counts).sort((a, b) => counts[b] - counts[a])[0];
    const rows = []; let row = []; let cell = ''; let q = false;
    for (let i = 0; i < text.length; i++) {
      const ch = text[i];
      if (q) {
        if (ch === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else q = false; }
        else cell += ch;
      } else if (ch === '"') q = true;
      else if (ch === sep) { row.push(cell); cell = ''; }
      else if (ch === '\n' || ch === '\r') { if (ch === '\r' && text[i + 1] === '\n') i++; row.push(cell); rows.push(row); row = []; cell = ''; }
      else cell += ch;
    }
    if (cell || row.length) { row.push(cell); rows.push(row); }
    return rows.filter((r) => r.some((x) => x.trim() !== ''));
  }

  // Spaltennamen-Synonyme (Deutsch, Outlook EN/DE, Google, Apple-Exporte)
  const SYN = {
    prefix: ['titel/anrede', 'anrede', 'titel', 'title', 'prefix', 'name prefix', 'akademischer titel'],
    firstName: ['vorname', 'first name', 'given name', 'firstname', 'vorname(n)'],
    middle: ['weitere vornamen', 'middle name', 'additional name', 'zweiter vorname'],
    lastName: ['nachname', 'last name', 'family name', 'lastname', 'surname', 'name'],
    fullName: ['vollständiger name', 'full name', 'display name', 'anzeigename', 'kontakt', 'contact'],
    company: ['firma', 'company', 'organization 1 - name', 'organization name', 'organisation', 'organization', 'unternehmen', 'firmenname'],
    department: ['abteilung', 'department', 'organization 1 - department', 'organization department'],
    title: ['position', 'job title', 'organization 1 - title', 'organization title', 'funktion', 'berufsbezeichnung', 'jobtitel', 'rolle'],
    phoneWork: ['telefon', 'telefon geschäftlich', 'business phone', 'telefon (geschäftlich)', 'work phone', 'phone', 'telefonnummer', 'tel'],
    phoneMobile: ['mobil', 'mobiltelefon', 'mobile phone', 'handy', 'mobile', 'mobilnummer'],
    fax: ['fax', 'fax geschäftlich', 'business fax', 'fax (geschäftlich)', 'telefax'],
    phoneOther: ['telefon 2', 'business phone 2', 'telefon geschäftlich 2', 'weitere telefonnummer', 'other phone', 'home phone', 'telefon (privat)'],
    email: ['e-mail', 'e-mail address', 'email', 'e-mail-adresse', 'e-mail 1 - value', 'email address', 'mail', 'e-mail 1'],
    website: ['website', 'web page', 'webseite', 'homepage', 'internet', 'url', 'website 1 - value', 'webpage'],
    street: ['straße', 'strasse', 'business street', 'straße geschäftlich', 'address 1 - street', 'street', 'adresse', 'anschrift'],
    zip: ['plz', 'business postal code', 'postleitzahl geschäftlich', 'postleitzahl', 'address 1 - postal code', 'zip', 'postal code', 'zip code'],
    city: ['ort', 'stadt', 'business city', 'ort geschäftlich', 'address 1 - city', 'city'],
    country: ['land', 'business country/region', 'land/region geschäftlich', 'address 1 - country', 'country', 'country/region', 'land/region'],
    event: ['kennengelernt bei', 'event', 'messe', 'categories', 'kategorien', 'veranstaltung'],
    notes: ['notizen', 'notes', 'notiz', 'bemerkung', 'bemerkungen', 'kommentar', 'note']
  };

  /** Liefert {contacts, mapping} */
  function parseCSV(text) {
    const rows = parseCSVText(text);
    if (rows.length < 2) return { contacts: [], mapping: {} };
    const head = rows[0].map((h) => h.trim().toLowerCase().replace(/^"|"$/g, ''));
    const map = {}; const used = new Set();
    // exakte Treffer zuerst
    Object.keys(SYN).forEach((k) => {
      for (const syn of SYN[k]) { const i = head.indexOf(syn); if (i >= 0 && !used.has(i)) { map[k] = i; used.add(i); break; } }
    });
    // Einzelne Spalte "Name" ohne Vorname-Spalte = vollständiger Name
    if (map.lastName != null && head[map.lastName] === 'name' && map.firstName == null && map.fullName == null) { map.fullName = map.lastName; delete map.lastName; }
    // Google: "Phone 1 - Type"/"Phone 1 - Value" bzw. "Label"
    const phonePairs = [];
    head.forEach((h, i) => {
      const m = h.match(/^phone (\d+) - (value)$/);
      if (m) { const ti = head.findIndex((x) => x === 'phone ' + m[1] + ' - type' || x === 'phone ' + m[1] + ' - label'); phonePairs.push({ vi: i, ti }); }
    });
    const emailExtra = head.map((h, i) => (/^e-mail [2-9] - value$/.test(h) ? i : -1)).filter((i) => i >= 0);

    const contacts = rows.slice(1).map((r) => {
      const c = emptyContact();
      const g = (k) => (map[k] != null ? (r[map[k]] || '').trim() : '');
      FIELDS.forEach((k) => { const v = g(k); if (v) c[k] = v.replace(/^'(?=[=+\-@])/, ''); });
      if (g('middle')) c.firstName = [c.firstName, g('middle')].filter(Boolean).join(' ');
      if (!c.firstName && !c.lastName && g('fullName')) {
        const ws = g('fullName').split(' '); c.lastName = ws.length > 1 ? ws.pop() : ws[0]; c.firstName = ws.length ? ws.join(' ') : '';
      }
      phonePairs.forEach(({ vi, ti }) => {
        const vals = (r[vi] || '').split(':::').map((s) => s.trim()).filter(Boolean);
        const type = ti >= 0 ? (r[ti] || '').toLowerCase() : '';
        vals.forEach((v) => {
          if (/mobil|cell/.test(type)) setFirst(c, ['phoneMobile', 'phoneOther'], v);
          else if (/fax/.test(type)) setFirst(c, ['fax', 'phoneOther'], v);
          else setFirst(c, ['phoneWork', 'phoneOther'], v);
        });
      });
      if (c.email && c.email.includes(':::')) { const [a, ...b] = c.email.split(':::').map((s) => s.trim()); c.email = a; c.notes = addN(c.notes, 'Weitere E-Mail: ' + b.join(', ')); }
      emailExtra.forEach((i) => { if (r[i]) c.notes = addN(c.notes, 'Weitere E-Mail: ' + r[i]); });
      return c;
    }).filter((c) => FIELDS.some((k) => c[k]));
    const mapping = {}; Object.keys(map).forEach((k) => { mapping[k] = rows[0][map[k]]; });
    return { contacts, mapping };
  }

  /** Dekodiert Dateitext: UTF-8, Fallback Windows-1252 (Excel-Export). */
  async function readText(file) {
    const buf = await file.arrayBuffer();
    const b = new Uint8Array(buf);
    if (b[0] === 0xff && b[1] === 0xfe) return new TextDecoder('utf-16le').decode(buf);
    if (b[0] === 0xfe && b[1] === 0xff) return new TextDecoder('utf-16be').decode(buf);
    const utf = new TextDecoder('utf-8').decode(buf);
    if (utf.includes('\ufffd')) { try { return new TextDecoder('windows-1252').decode(buf); } catch (e) { /* ignore */ } }
    return utf;
  }

  /* ---------------- ZIP (unkomprimiert, ohne externe Bibliothek) ---------------- */
  const CRC_TABLE = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
  function crc32(u8) { let c = 0xffffffff; for (let i = 0; i < u8.length; i++) c = CRC_TABLE[(c ^ u8[i]) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; }

  /** files: [{name, data: Uint8Array|string}] → Blob */
  function makeZip(files) {
    const enc = new TextEncoder(); const chunks = []; const central = []; let offset = 0;
    const now = new Date();
    const dosTime = (now.getHours() << 11) | (now.getMinutes() << 5) | (now.getSeconds() >> 1);
    const dosDate = ((now.getFullYear() - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate();
    files.forEach((f) => {
      const data = typeof f.data === 'string' ? enc.encode(f.data) : new Uint8Array(f.data);
      const name = enc.encode(f.name); const crc = crc32(data);
      const lh = new DataView(new ArrayBuffer(30));
      lh.setUint32(0, 0x04034b50, true); lh.setUint16(4, 20, true); lh.setUint16(6, 0x0800, true); lh.setUint16(8, 0, true);
      lh.setUint16(10, dosTime, true); lh.setUint16(12, dosDate, true); lh.setUint32(14, crc, true);
      lh.setUint32(18, data.length, true); lh.setUint32(22, data.length, true); lh.setUint16(26, name.length, true); lh.setUint16(28, 0, true);
      chunks.push(new Uint8Array(lh.buffer), name, data);
      const ch = new DataView(new ArrayBuffer(46));
      ch.setUint32(0, 0x02014b50, true); ch.setUint16(4, 20, true); ch.setUint16(6, 20, true); ch.setUint16(8, 0x0800, true);
      ch.setUint16(10, 0, true); ch.setUint16(12, dosTime, true); ch.setUint16(14, dosDate, true); ch.setUint32(16, crc, true);
      ch.setUint32(20, data.length, true); ch.setUint32(24, data.length, true); ch.setUint16(28, name.length, true);
      ch.setUint16(30, 0, true); ch.setUint16(32, 0, true); ch.setUint16(34, 0, true); ch.setUint16(36, 0, true);
      ch.setUint32(38, 0, true); ch.setUint32(42, offset, true);
      central.push(new Uint8Array(ch.buffer), name);
      offset += 30 + name.length + data.length;
    });
    const cdSize = central.reduce((s, c) => s + c.length, 0);
    const end = new DataView(new ArrayBuffer(22));
    end.setUint32(0, 0x06054b50, true); end.setUint16(8, files.length, true); end.setUint16(10, files.length, true);
    end.setUint32(12, cdSize, true); end.setUint32(16, offset, true);
    return new Blob([...chunks, ...central, new Uint8Array(end.buffer)], { type: 'application/zip' });
  }

  function safeName(s) { return String(s || 'datei').replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_').replace(/\s+/g, ' ').trim().slice(0, 80) || 'datei'; }

  function b64FromBuffer(buf) {
    const u8 = new Uint8Array(buf); let s = ''; const CH = 0x8000;
    for (let i = 0; i < u8.length; i += CH) s += String.fromCharCode.apply(null, u8.subarray(i, i + CH));
    return btoa(s);
  }
  function bufferFromB64(b64) { const s = atob(b64); const u8 = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) u8[i] = s.charCodeAt(i); return u8.buffer; }

  global.VKFormats = { FIELDS, LABELS, displayName, toVCard, parseVCards, toCSV, parseCSV, readText, makeZip, safeName, b64FromBuffer, bufferFromB64, emptyContact };
})(window);
