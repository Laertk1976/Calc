const DATABASE_NAME = 'calc-local-daily-backup';
const STORE_NAME = 'handles';
const DIRECTORY_KEY = 'backup-directory';

function openDatabase() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DATABASE_NAME, 1);
    request.onupgradeneeded = () => request.result.createObjectStore(STORE_NAME);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error('Could not open browser backup storage.'));
  });
}

export async function getWebBackupDirectory() {
  const db = await openDatabase();
  try {
    return await new Promise((resolve, reject) => {
      const request = db.transaction(STORE_NAME, 'readonly').objectStore(STORE_NAME).get(DIRECTORY_KEY);
      request.onsuccess = () => resolve(request.result || null);
      request.onerror = () => reject(request.error || new Error('Could not read the selected backup folder.'));
    });
  } finally { db.close(); }
}

export async function setWebBackupDirectory(directory) {
  const db = await openDatabase();
  try {
    await new Promise((resolve, reject) => {
      const request = db.transaction(STORE_NAME, 'readwrite').objectStore(STORE_NAME).put(directory, DIRECTORY_KEY);
      request.onsuccess = () => resolve();
      request.onerror = () => reject(request.error || new Error('Could not remember the selected backup folder.'));
    });
  } finally { db.close(); }
}

export async function removeWebBackupDirectory() {
  const db = await openDatabase();
  try {
    await new Promise((resolve, reject) => {
      const request = db.transaction(STORE_NAME, 'readwrite').objectStore(STORE_NAME).delete(DIRECTORY_KEY);
      request.onsuccess = () => resolve();
      request.onerror = () => reject(request.error || new Error('Could not clear the selected backup folder.'));
    });
  } finally { db.close(); }
}
