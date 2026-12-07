/* =========================================================
   store.js — projetos salvos
   - Com o servidor local (node servidor.js): os projetos ficam em disco, na
     pasta projetos/, e qualquer navegador ou janela do app vê os mesmos.
     O que estava só no navegador é enviado para lá na primeira vez.
   - Sem servidor (index.html aberto direto): ficam só no navegador (IndexedDB).
   projects: { id, title, created, updated, proj, curId, media, count, duration, thumb, view }
   handles:  id -> FileSystemFileHandle do vídeo (sempre por navegador)
   ========================================================= */
(function (global) {
  'use strict';
  let dbp = null;
  function db() {
    if (!dbp) dbp = new Promise((res, rej) => {
      const r = indexedDB.open('lumina', 1);
      r.onupgradeneeded = () => {
        const d = r.result;
        if (!d.objectStoreNames.contains('projects')) d.createObjectStore('projects', { keyPath: 'id' });
        if (!d.objectStoreNames.contains('handles')) d.createObjectStore('handles');
      };
      r.onsuccess = () => res(r.result);
      r.onerror = () => rej(r.error);
    });
    return dbp;
  }
  async function tx(store, mode, fn) {
    const d = await db();
    return new Promise((res, rej) => {
      const t = d.transaction(store, mode);
      const req = fn(t.objectStore(store));
      t.oncomplete = () => res(req ? req.result : undefined);
      t.onerror = () => rej(t.error);
      t.onabort = () => rej(t.error);
    });
  }
  const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);

  const local = {
    list: async () => (await tx('projects', 'readonly', s => s.getAll())) || [],
    get: id => tx('projects', 'readonly', s => s.get(id)),
    put: rec => tx('projects', 'readwrite', s => s.put(rec)),
    del: id => tx('projects', 'readwrite', s => s.delete(id)),
  };

  /* ---------- servidor ---------- */
  const H = { 'x-lumina': '1' };
  let srvp = null;
  const hasServer = () => {
    if (!srvp) srvp = location.protocol.startsWith('http')
      ? fetch('/api/projects', { headers: H, cache: 'no-store' }).then(r => r.ok).catch(() => false)
      : Promise.resolve(false);
    return srvp;
  };
  const remote = {
    list: async () => { const r = await fetch('/api/projects', { headers: H, cache: 'no-store' }); return r.ok ? (await r.json()).filter(Boolean) : []; },
    get: async id => { const r = await fetch('/api/projects/' + encodeURIComponent(id), { headers: H, cache: 'no-store' }); return r.ok ? r.json() : undefined; },
    put: async rec => { const r = await fetch('/api/projects/' + encodeURIComponent(rec.id), { method: 'PUT', headers: Object.assign({ 'Content-Type': 'application/json' }, H), body: JSON.stringify(rec) }); if (!r.ok) throw new Error('Falha ao salvar no disco (' + r.status + ')'); },
    del: id => fetch('/api/projects/' + encodeURIComponent(id), { method: 'DELETE', headers: H }),
  };

  // envia uma vez para o disco o que só existe (ou está mais novo) neste navegador
  let migrated = null;
  function migrate() {
    if (!migrated) migrated = (async () => {
      const [mine, theirs] = await Promise.all([local.list().catch(() => []), remote.list()]);
      const by = new Map(theirs.map(r => [r.id, r]));
      for (const rec of mine) {
        const o = by.get(rec.id);
        try {
          if (!o || (rec.updated || 0) > (o.updated || 0)) await remote.put(rec);
          await local.del(rec.id); // já está no disco: sem cópia velha aqui para "ressuscitar" depois
        } catch (e) { console.warn(e); }
      }
    })().catch(e => console.warn('migração de projetos', e));
    return migrated;
  }

  const sortRecent = l => l.sort((a, b) => (b.updated || 0) - (a.updated || 0));
  const Store = {
    newId,
    list: async () => {
      if (await hasServer()) { await migrate(); return sortRecent(await remote.list()); }
      return sortRecent(await local.list());
    },
    get: async id => {
      if (await hasServer()) { await migrate(); return remote.get(id); }
      return local.get(id);
    },
    put: async rec => {
      if (await hasServer()) return remote.put(rec);
      return local.put(rec);
    },
    del: async id => {
      if (await hasServer()) await remote.del(id);
      await local.del(id).catch(() => { });
      await tx('handles', 'readwrite', s => s.delete(id)).catch(() => { });
    },
    getHandle: id => tx('handles', 'readonly', s => s.get(id)).catch(() => null),
    putHandle: (id, h) => tx('handles', 'readwrite', s => s.put(h, id)).catch(() => { }),
    delHandle: id => tx('handles', 'readwrite', s => s.delete(id)).catch(() => { }),
  };
  global.Store = Store;
})(window);
