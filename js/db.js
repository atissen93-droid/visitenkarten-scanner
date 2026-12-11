/* Lokale Datenhaltung in IndexedDB (verlässt das Gerät nie). */
(function (global) {
  'use strict';
  const DB_NAME = 'visitenkarten-scanner';
  const DB_VERSION = 1;
  let dbp = null;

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

  function uid() {
    if (global.crypto && crypto.randomUUID) return crypto.randomUUID();
    return 'id-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 10);
  }

  const DB = {
    uid,
    async allContacts() {
      return tx(['contacts'], 'readonly', (t) => req2p(t.objectStore('contacts').getAll()));
    },
    async getContact(id) {
      return tx(['contacts'], 'readonly', (t) => req2p(t.objectStore('contacts').get(id)));
    },
    async saveContact(c) {
      c.updatedAt = new Date().toISOString();
      if (!c.createdAt) c.createdAt = c.updatedAt;
      return tx(['contacts'], 'readwrite', (t) => { t.objectStore('contacts').put(c); return c; });
    },
    async deleteContact(id) {
      const atts = await DB.attachmentsFor(id);
      return tx(['contacts', 'attachments'], 'readwrite', (t) => {
        t.objectStore('contacts').delete(id);
        atts.forEach((a) => t.objectStore('attachments').delete(a.id));
      });
    },
    async attachmentsFor(contactId) {
      return tx(['attachments'], 'readonly', (t) => req2p(t.objectStore('attachments').index('contactId').getAll(contactId)));
    },
    async allAttachments() {
      return tx(['attachments'], 'readonly', (t) => req2p(t.objectStore('attachments').getAll()));
    },
    /** Speichert eine Datei. Daten werden als ArrayBuffer abgelegt (robuster in Safari als Blob). */
    async saveAttachment(a) {
      if (a.blob) { a.data = await a.blob.arrayBuffer(); a.type = a.type || a.blob.type; a.size = a.blob.size; delete a.blob; }
      a.id = a.id || uid();
      a.createdAt = a.createdAt || new Date().toISOString();
      return tx(['attachments'], 'readwrite', (t) => { t.objectStore('attachments').put(a); return a; });
    },
    async deleteAttachment(id) {
      return tx(['attachments'], 'readwrite', (t) => { t.objectStore('attachments').delete(id); });
    },
    blobOf(a) { return new Blob([a.data], { type: a.type || 'application/octet-stream' }); },
    async clearAll() {
      await tx(['contacts', 'attachments'], 'readwrite', (t) => { t.objectStore('contacts').clear(); t.objectStore('attachments').clear(); });
    }
  };
  global.VKDB = DB;
})(window);
