// Local, offline notebook storage in IndexedDB.
// notebooks: { id, title, template, pageIds[], created, updated, cover }
// pages:     { id, notebookId, template, strokes[], chat[], thumb }

let dbp = null;
function db() {
  return dbp ||= new Promise((resolve, reject) => {
    const r = indexedDB.open('inkwell', 1);
    r.onupgradeneeded = () => {
      const d = r.result;
      d.createObjectStore('notebooks', { keyPath: 'id' });
      d.createObjectStore('pages', { keyPath: 'id' });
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
  return { id: p.id, notebookId: p.notebookId, template: p.template, strokes: p.strokes, chat: p.chat || [], thumb: p.thumb || '' };
}

export const store = {
  async listNotebooks() {
    const all = await run('notebooks', 'readonly', s => s.getAll());
    return all.sort((a, b) => b.updated - a.updated);
  },
  getNotebook: id => run('notebooks', 'readonly', s => s.get(id)),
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
