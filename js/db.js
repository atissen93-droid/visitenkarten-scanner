/* Lokale, verschlüsselte Datenhaltung in IndexedDB (verlässt das Gerät nie).
 *
 * Verschlüsselung:
 *  - Zufälliger 256-Bit-Datenschlüssel (DEK), mit dem alle Kontakte und Anhänge per AES-256-GCM verschlüsselt werden.
 *  - Der DEK wird mit einem Schlüssel aus dem App-Passwort (PBKDF2-SHA-256, 600.000 Iterationen) verschlüsselt abgelegt.
 *  - Ohne Passwort sind die gespeicherten Daten (auch in Geräte-Backups) nicht lesbar.
 */
(function (global) {
  'use strict';
  const DB_NAME = 'visitenkarten-scanner';
  const DB_VERSION = 2;
  const ITER = 600000;
  const subtle = global.crypto && global.crypto.subtle;
  const enc = new TextEncoder(); const dec = new TextDecoder();
  let dbp = null;
  let DEK = null; // CryptoKey, nur im Arbeitsspeicher solange entsperrt

  function open() {
    if (dbp) return dbp;
    dbp = new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains('contacts')) db.createObjectStore('contacts', { keyPath: 'id' });
        if (!db.objectStoreNames.contains('attachments')) {
          const s = db.createObjectStore('attachments', { keyPath: 'id' });
          s.createIndex('contactId', 'contactId', { unique: false });
        }
        if (!db.objectStoreNames.contains('meta')) db.createObjectStore('meta', { keyPath: 'key' });
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    return dbp;
  }

  function tx(stores, mode, fn) {
    return open().then((db) => new Promise((resolve, reject) => {
      const t = db.transaction(stores, mode);
      let result;
      Promise.resolve(fn(t)).then((r) => { result = r; });
      t.oncomplete = () => resolve(result);
      t.onerror = () => reject(t.error);
      t.onabort = () => reject(t.error || new Error('Transaktion abgebrochen'));
    }));
  }
  function req2p(r) { return new Promise((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); }); }
  const getAll = (store) => tx([store], 'readonly', (t) => req2p(t.objectStore(store).getAll()));

  function uid() {
    if (global.crypto && crypto.randomUUID) return crypto.randomUUID();
    const b = crypto.getRandomValues(new Uint8Array(16)); return Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
  }
  const rnd = (n) => crypto.getRandomValues(new Uint8Array(n));

  /* ---------- Krypto-Bausteine ---------- */
  async function deriveKEK(password, salt, iterations) {
    const base = await subtle.importKey('raw', enc.encode(password.normalize('NFC')), 'PBKDF2', false, ['deriveKey']);
    return subtle.deriveKey({ name: 'PBKDF2', salt, iterations, hash: 'SHA-256' }, base, { name: 'AES-GCM', length: 256 }, false, ['wrapKey', 'unwrapKey']);
  }
  async function wrapDEK(dek, password) {
    const salt = rnd(16); const iv = rnd(12);
    const kek = await deriveKEK(password, salt, ITER);
    const wrapped = await subtle.wrapKey('raw', dek, kek, { name: 'AES-GCM', iv });
    return { salt, iv, iterations: ITER, wrapped: new Uint8Array(wrapped) };
  }
  async function unwrapDEK(info, password, extractable) {
    const kek = await deriveKEK(password, info.salt, info.iterations);
    try {
      return await subtle.unwrapKey('raw', info.wrapped, kek, { name: 'AES-GCM', iv: info.iv }, { name: 'AES-GCM', length: 256 }, !!extractable, ['encrypt', 'decrypt']);
    } catch (e) { throw new Error('Falsches Passwort.'); }
  }
  async function encBytes(key, bytes) { const iv = rnd(12); const ct = await subtle.encrypt({ name: 'AES-GCM', iv }, key, bytes); return { iv, ct: new Uint8Array(ct) }; }
  async function decBytes(key, o) { return new Uint8Array(await subtle.decrypt({ name: 'AES-GCM', iv: o.iv }, key, o.ct)); }
  async function encJSON(key, obj) { return encBytes(key, enc.encode(JSON.stringify(obj))); }
  async function decJSON(key, o) { return JSON.parse(dec.decode(await decBytes(key, o))); }
  function need() { if (!DEK) throw new Error('App ist gesperrt.'); }

  // Fortlaufende Sicherheitsprüfung: Daten bei fehlender WebCrypto-Unterstützung nicht unverschlüsselt ablegen
  if (!subtle) console.error('WebCrypto nicht verfügbar – App benötigt HTTPS.');

  const DB = {
    uid,
    get unlocked() { return !!DEK; },
    cryptoAvailable: !!subtle,

    /* ---------- Schlüsselverwaltung ---------- */
    async keyInfo() { return tx(['meta'], 'readonly', (t) => req2p(t.objectStore('meta').get('key'))); },
    async isSetUp() { return !!(await DB.keyInfo()); },
    /** Erstmalige Einrichtung. Vorhandene unverschlüsselte Daten (ältere Version) werden dabei verschlüsselt. */
    async setup(password) {
      if (await DB.isSetUp()) throw new Error('Bereits eingerichtet.');
      const dekX = await subtle.generateKey({ name: 'AES-GCM', length: 256 }, true, ['encrypt', 'decrypt']);
      const info = await wrapDEK(dekX, password);
      const raw = await subtle.exportKey('raw', dekX);
      DEK = await subtle.importKey('raw', raw, { name: 'AES-GCM' }, false, ['encrypt', 'decrypt']);
      await tx(['meta'], 'readwrite', (t) => { t.objectStore('meta').put(Object.assign({ key: 'key', createdAt: new Date().toISOString() }, info)); });
      await DB.migratePlain();
    },
    async unlock(password) {
      const info = await DB.keyInfo(); if (!info) throw new Error('Nicht eingerichtet.');
      DEK = await unwrapDEK(info, password, false);
      await DB.migratePlain();
    },
    lock() { DEK = null; },
    async changePassword(oldPw, newPw) {
      const info = await DB.keyInfo();
      const dekX = await unwrapDEK(info, oldPw, true);
      const ni = await wrapDEK(dekX, newPw);
      await tx(['meta'], 'readwrite', (t) => { t.objectStore('meta').put(Object.assign({}, info, ni, { key: 'key', changedAt: new Date().toISOString() })); });
    },
    async migratePlain() {
      need();
      const cs = (await getAll('contacts')).filter((r) => !r.ct);
      for (const c of cs) await DB.saveContact(c, true);
      const as = (await getAll('attachments')).filter((r) => !r.ct);
      for (const a of as) await DB.saveAttachment(a);
    },

    /* ---------- Kontakte ---------- */
    async allContacts() {
      need();
      const rows = await getAll('contacts'); const out = [];
      for (const r of rows) { try { out.push(r.ct ? await decJSON(DEK, r) : r); } catch (e) { console.error('Entschlüsselung fehlgeschlagen', r.id); } }
      return out;
    },
    async getContact(id) {
      need();
      const r = await tx(['contacts'], 'readonly', (t) => req2p(t.objectStore('contacts').get(id)));
      return r ? (r.ct ? decJSON(DEK, r) : r) : null;
    },
    async saveContact(c, keepDates) {
      need();
      if (!keepDates) { c.updatedAt = new Date().toISOString(); if (!c.createdAt) c.createdAt = c.updatedAt; }
      const e = await encJSON(DEK, c);
      await tx(['contacts'], 'readwrite', (t) => { t.objectStore('contacts').put({ id: c.id, iv: e.iv, ct: e.ct }); });
      return c;
    },
    async deleteContact(id) {
      const atts = await tx(['attachments'], 'readonly', (t) => req2p(t.objectStore('attachments').index('contactId').getAllKeys(id)));
      return tx(['contacts', 'attachments'], 'readwrite', (t) => {
        t.objectStore('contacts').delete(id);
        atts.forEach((k) => t.objectStore('attachments').delete(k));
      });
    },

    /* ---------- Anhänge ---------- */
    async _decAtt(r) {
      if (!r.ct) return r;
      const meta = await decJSON(DEK, { iv: r.iv, ct: r.ct });
      meta.data = (await decBytes(DEK, { iv: r.div, ct: r.dct })).buffer;
      return meta;
    },
    async attachmentsFor(contactId) {
      need();
      const rows = await tx(['attachments'], 'readonly', (t) => req2p(t.objectStore('attachments').index('contactId').getAll(contactId)));
      const out = []; for (const r of rows) out.push(await DB._decAtt(r)); return out;
    },
    async allAttachments() {
      need(); const out = []; for (const r of await getAll('attachments')) out.push(await DB._decAtt(r)); return out;
    },
    async saveAttachment(a) {
      need();
      if (a.blob) { a.data = await a.blob.arrayBuffer(); a.type = a.type || a.blob.type; a.size = a.blob.size; delete a.blob; }
      a.id = a.id || uid();
      a.createdAt = a.createdAt || new Date().toISOString();
      const meta = Object.assign({}, a); delete meta.data;
      const m = await encJSON(DEK, meta); const d = await encBytes(DEK, new Uint8Array(a.data));
      await tx(['attachments'], 'readwrite', (t) => { t.objectStore('attachments').put({ id: a.id, contactId: a.contactId, iv: m.iv, ct: m.ct, div: d.iv, dct: d.ct }); });
      return a;
    },
    async deleteAttachment(id) { return tx(['attachments'], 'readwrite', (t) => { t.objectStore('attachments').delete(id); }); },
    blobOf(a) { return new Blob([a.data], { type: a.type || 'application/octet-stream' }); },

    /** Löscht alle Kontakte und Anhänge. Mit full=true auch Schlüssel/Passwort (Neustart). */
    async clearAll(full) {
      await tx(['contacts', 'attachments', 'meta'], 'readwrite', (t) => {
        t.objectStore('contacts').clear(); t.objectStore('attachments').clear(); if (full) t.objectStore('meta').clear();
      });
      if (full) DEK = null;
    },

    /* ---------- Verschlüsselte Sicherungsdatei ---------- */
    async encryptBackup(payload, password) {
      const dekX = await subtle.generateKey({ name: 'AES-GCM', length: 256 }, true, ['encrypt', 'decrypt']);
      const info = await wrapDEK(dekX, password);
      const e = await encJSON(dekX, payload);
      const b64 = global.VKFormats.b64FromBuffer;
      return { app: 'visitenkarten-scanner', version: 2, encrypted: true, kdf: 'PBKDF2-SHA256', cipher: 'AES-256-GCM',
        iterations: info.iterations, salt: b64(info.salt), wiv: b64(info.iv), wrapped: b64(info.wrapped), iv: b64(e.iv), ct: b64(e.ct) };
    },
    async decryptBackup(file, password) {
      const u8 = (s) => new Uint8Array(global.VKFormats.bufferFromB64(s));
      const dek = await unwrapDEK({ salt: u8(file.salt), iv: u8(file.wiv), wrapped: u8(file.wrapped), iterations: file.iterations }, password, false);
      return decJSON(dek, { iv: u8(file.iv), ct: u8(file.ct) });
    }
  };
  global.VKDB = DB;
})(window);
