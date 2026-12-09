// Store the workspace in one atomic transaction across separate IndexedDB stores.
// Writes are serialized so an older snapshot cannot overwrite a newer one.
const DB = 'pulse_chat_db_v1';
const STORES = ['member_profile', 'channels_msgs', 'boards_tasks', 'digests_prefs', 'offline_sync_queue'];
let dbPromise;
let pending = Promise.resolve();

function database() {
  if (!dbPromise) {
    const opening = new Promise((resolve, reject) => {
      const request = indexedDB.open(DB, 1);
      request.onupgradeneeded = () => {
        for (const name of STORES) {
          if (!request.result.objectStoreNames.contains(name)) {
            request.result.createObjectStore(name, { keyPath: 'id' });
          }
        }
      };
      request.onsuccess = () => {
        const db = request.result;
        db.onversionchange = () => {
          db.close();
          if (dbPromise === opening) dbPromise = undefined;
        };
        resolve(db);
      };
      request.onerror = () => reject(request.error || new Error('Unable to open workspace database'));
      request.onblocked = () => reject(new Error('Workspace database upgrade is blocked by another tab'));
    });
    dbPromise = opening;
    // A failed open must not poison every later read/write for this page session.
    opening.catch(() => {
      if (dbPromise === opening) dbPromise = undefined;
    });
  }
  return dbPromise;
}

export async function loadWorkspace() {
  const db = await database();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(['member_profile', 'channels_msgs', 'boards_tasks'], 'readonly');
    const profile = tx.objectStore('member_profile').get('current');
    const chat = tx.objectStore('channels_msgs').get('workspace');
    const board = tx.objectStore('boards_tasks').get('workspace');
    tx.oncomplete = () => resolve(chat.result ? {
      channels: chat.result.channels,
      messages: chat.result.messages,
      tasks: board.result?.tasks || [],
      savedMessageIds: chat.result.savedMessageIds || [],
      theme: profile.result?.theme || 'dark'
    } : null);
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error || new Error('Workspace read aborted'));
  });
}

export function saveWorkspace(snapshot) {
  // Copy now: callers may mutate their data before the queued write starts.
  const data = structuredClone(snapshot);
  const write = async () => {
    const db = await database();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(['member_profile', 'channels_msgs', 'boards_tasks'], 'readwrite');
      tx.objectStore('member_profile').put({ id: 'current', theme: data.theme });
      tx.objectStore('channels_msgs').put({
        id: 'workspace',
        channels: data.channels,
        messages: data.messages,
        savedMessageIds: data.savedMessageIds || []
      });
      tx.objectStore('boards_tasks').put({ id: 'workspace', tasks: data.tasks });
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error || new Error('Workspace save aborted'));
    });
  };
  const result = pending.then(write, write);
  pending = result.catch(() => {});
  return result;
}
