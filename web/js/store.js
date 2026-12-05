// Local, offline notebook storage in IndexedDB.
// notebooks: { id, title, template, pageIds[], created, updated, cover }
// pages:     { id, notebookId, template, strokes[], chat[], thumb }

let dbp = null, dbName = 'inkwell';
// Each signed-in learner on a shared device has their own database, so nobody sees anyone else's notebooks.
export function useDatabase(name) {
  if (name === dbName) return;
  if (dbp) dbp.then(d => d.close()).catch(() => {});
  dbp = null; dbName = name;
}
function db() {
  return dbp ||= new Promise((resolve, reject) => {
    const r = indexedDB.open(dbName, 3);
    r.onupgradeneeded = e => {
      const d = r.result;
      if (e.oldVersion < 1) {
        d.createObjectStore('notebooks', { keyPath: 'id' });
        d.createObjectStore('pages', { keyPath: 'id' });
      }
      if (e.oldVersion < 2) d.createObjectStore('log', { keyPath: 'id' }); // learning history for the dashboard
      if (e.oldVersion < 3) d.createObjectStore('diagrams', { keyPath: 'key' }); // textbook diagrams cached on this device
    };
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
}

async function run(storeName, mode, fn) {
  const d = await db();
  return new Promise((resolve, reject) => {
    const t = d.transaction(storeName, mode);
    const req = fn(t.objectStore(storeName));
    t.oncomplete = () => resolve(req && 'result' in req ? req.result : undefined);
    t.onerror = () => reject(t.error);
    t.onabort = () => reject(t.error || new Error('Storage transaction aborted'));
  });
}

function pageRecord(p) {
  return { id: p.id, notebookId: p.notebookId, template: p.template, strokes: p.strokes, chat: p.chat || [], thumb: p.thumb || '', ...(p.glows?.length ? { glows: p.glows.slice(-24) } : {}), ...(p.diagrams?.length ? { diagrams: p.diagrams.slice(-6) } : {}) };
}

export const store = {
  async listNotebooks() {
    const all = await run('notebooks', 'readonly', s => s.getAll());
    return all.sort((a, b) => b.updated - a.updated);
  },
  getNotebook: id => run('notebooks', 'readonly', s => s.get(id)),
  getDiagram: key => run('diagrams', 'readonly', s => s.get(key)).then(r => r?.d || null),
  putDiagram: (key, d) => run('diagrams', 'readwrite', s => { s.put({ key, d, at: Date.now() }); }),
  addLog: entry => run('log', 'readwrite', s => { s.put(entry); }),
  listLog: () => run('log', 'readonly', s => s.getAll()),
  clearLog: () => run('log', 'readwrite', s => { s.clear(); }),
  putNotebook: nb => run('notebooks', 'readwrite', s => { s.put(nb); }),
  getPage: id => run('pages', 'readonly', s => s.get(id)),
  putPage: p => run('pages', 'readwrite', s => { s.put(pageRecord(p)); }),
  deletePage: id => run('pages', 'readwrite', s => { s.delete(id); }),
  async deleteNotebook(nb) {
    const d = await db();
    await new Promise((resolve, reject) => {
      const t = d.transaction(['notebooks', 'pages'], 'readwrite');
      for (const pid of nb.pageIds) t.objectStore('pages').delete(pid);
      t.objectStore('notebooks').delete(nb.id);
      t.oncomplete = resolve; t.onerror = () => reject(t.error);
    });
  },
};
