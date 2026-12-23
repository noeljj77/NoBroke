/** A small key and value store in IndexedDB, which survives closing the app. */
const NAME = "nobroke";
const STORE = "items";
/** Where a statement he is part-way through is kept, so closing the app does not lose his answers. */
export const HALF_DONE = "statement";

let opening: Promise<IDBDatabase> | null = null;

function open(): Promise<IDBDatabase> {
  opening ??= new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open(NAME, 1);
    request.onupgradeneeded = () => request.result.createObjectStore(STORE);
    request.onsuccess = () => {
      // iOS can close the connection while the app is in the background. Open a new one next time.
      request.result.onclose = () => (opening = null);
      resolve(request.result);
    };
    request.onerror = () => reject(request.error);
  }).catch((error: unknown) => {
    opening = null;
    throw error;
  });
  return opening;
}

async function run<T>(mode: IDBTransactionMode, work: (store: IDBObjectStore) => IDBRequest<T>, again = true): Promise<T> {
  const database = await open();
  try {
    return await new Promise<T>((resolve, reject) => {
      const transaction = database.transaction(STORE, mode);
      const request = work(transaction.objectStore(STORE));
      transaction.oncomplete = () => resolve(request.result);
      transaction.onabort = () => reject(transaction.error);
    });
  } catch (error) {
    if (!again || !(error instanceof DOMException) || error.name !== "InvalidStateError") throw error;
    opening = null;
    return run(mode, work, false);
  }
}

export const device = {
  get: <T,>(key: string) => run<T | undefined>("readonly", (store) => store.get(key)),
  set: (key: string, value: unknown) => run("readwrite", (store) => store.put(value, key)),
  remove: (key: string) => run("readwrite", (store) => store.delete(key)),
  /** Checks and removes in one transaction, so a value saved in between can never be the one removed. */
  removeIf: <T,>(key: string, isSame: (value: T) => boolean) =>
    run("readwrite", (store) => {
      const request = store.get(key) as IDBRequest<T | undefined>;
      request.addEventListener("success", () => {
        if (request.result !== undefined && isSame(request.result)) store.delete(key);
      });
      return request;
    }),
  clear: () => run("readwrite", (store) => store.clear()),
  /** Everything whose key starts with `prefix`, in key order. */
  list: <T,>(prefix: string) => run<T[]>("readonly", (store) => store.getAll(IDBKeyRange.bound(prefix, `${prefix}\uffff`))),
};
