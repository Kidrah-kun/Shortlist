let database;

function openCache() {
  if (!database) database = new Promise((resolve, reject) => {
    const request = indexedDB.open("shortlist-discovery", 1);
    request.addEventListener("upgradeneeded", () => request.result.createObjectStore("results"));
    request.addEventListener("success", () => resolve(request.result));
    request.addEventListener("error", () => reject(request.error));
  }).catch(error => {
    database = undefined;
    throw error;
  });
  return database;
}

export async function readSearchCache() {
  const db = await openCache();
  return new Promise((resolve, reject) => {
    const store = db.transaction("results").objectStore("results");
    const search = store.get("search");
    const preview = store.get("preview");
    store.transaction.addEventListener("complete", () => resolve({ search: search.result, preview: preview.result }));
    store.transaction.addEventListener("abort", () => reject(store.transaction.error));
  });
}

export async function writeSearchCache(kind, snapshot) {
  const db = await openCache();
  return new Promise((resolve, reject) => {
    const transaction = db.transaction("results", "readwrite");
    const store = transaction.objectStore("results");
    const existing = store.get(kind);
    let updated = false;
    existing.addEventListener("success", () => {
      if (!existing.result || snapshot.startedAt >= existing.result.startedAt) {
        store.put(snapshot, kind);
        updated = true;
      }
    });
    transaction.addEventListener("complete", () => resolve(updated));
    transaction.addEventListener("abort", () => reject(transaction.error));
  });
}
