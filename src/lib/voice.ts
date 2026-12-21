/** IndexedDB storage for journal voice notes. Metadata lives in the main HabitDb. */

const DB_NAME = "grovv-voice";
const STORE = "voices";
const VERSION = 1;

let dbPromise: Promise<IDBDatabase> | null = null;

function openDb(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;
  if (typeof window === "undefined" || !("indexedDB" in window)) {
    return Promise.reject(new Error("IndexedDB not available"));
  }
  dbPromise = new Promise<IDBDatabase>((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE);
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error("IndexedDB open failed"));
  });
  return dbPromise;
}

async function withStore<T>(
  mode: IDBTransactionMode,
  fn: (store: IDBObjectStore) => IDBRequest<T>,
): Promise<T> {
  const db = await openDb();
  return new Promise<T>((resolve, reject) => {
    const tx = db.transaction(STORE, mode);
    const req = fn(tx.objectStore(STORE));
    req.onsuccess = () => resolve(req.result as T);
    req.onerror = () => reject(req.error);
    tx.onerror = () => reject(tx.error);
  });
}

export async function putVoiceBlob(id: string, blob: Blob): Promise<void> {
  await withStore("readwrite", (store) => store.put(blob, id) as IDBRequest<IDBValidKey>);
}

export async function getVoiceBlob(id: string): Promise<Blob | null> {
  try {
    const value = await withStore("readonly", (store) => store.get(id) as IDBRequest<Blob>);
    return value ?? null;
  } catch {
    return null;
  }
}

export async function deleteVoiceBlob(id: string): Promise<void> {
  try {
    await withStore("readwrite", (store) => store.delete(id) as IDBRequest<undefined>);
  } catch {
    /* ignore */
  }
}

export async function clearVoiceBlobs(): Promise<void> {
  try {
    await withStore("readwrite", (store) => store.clear() as IDBRequest<undefined>);
  } catch {
    /* ignore */
  }
}

export async function getVoiceObjectUrl(id: string, storagePath?: string): Promise<string | null> {
  let blob = await getVoiceBlob(id);
  if (!blob && storagePath) {
    blob = await downloadVoiceBlob(storagePath);
    if (blob) await putVoiceBlob(id, blob);
  }
  if (!blob) return null;
  return URL.createObjectURL(blob);
}

async function downloadVoiceBlob(storagePath: string): Promise<Blob | null> {
  try {
    const { getSupabase, initSupabase, VOICES_BUCKET } = await import("@/lib/supabase");
    const sb = (await initSupabase()) ?? getSupabase();
    if (!sb) return null;
    const signed = await sb.storage.from(VOICES_BUCKET).createSignedUrl(storagePath, 60 * 10);
    if (signed.error || !signed.data?.signedUrl) return null;
    const res = await fetch(signed.data.signedUrl);
    if (!res.ok) return null;
    return await res.blob();
  } catch {
    return null;
  }
}

export async function uploadVoiceBlob(id: string, blob: Blob): Promise<string | null> {
  try {
    const { getSupabase, initSupabase, VOICES_BUCKET } = await import("@/lib/supabase");
    const sb = (await initSupabase()) ?? getSupabase();
    if (!sb) return null;
    const { data } = await sb.auth.getSession();
    const user = data.session?.user;
    if (!user) return null;
    const ext = blob.type.includes("mp4") ? "m4a" : blob.type.includes("ogg") ? "ogg" : "webm";
    const path = `${user.id}/${id}.${ext}`;
    const upload = await sb.storage.from(VOICES_BUCKET).upload(path, blob, {
      contentType: blob.type || "audio/webm",
      upsert: true,
    });
    if (upload.error) return null;
    return path;
  } catch {
    return null;
  }
}

export async function deleteRemoteVoice(storagePath: string): Promise<void> {
  try {
    const { getSupabase, initSupabase, VOICES_BUCKET } = await import("@/lib/supabase");
    const sb = (await initSupabase()) ?? getSupabase();
    if (!sb) return;
    await sb.storage.from(VOICES_BUCKET).remove([storagePath]);
  } catch {
    /* ignore */
  }
}

export function pickRecorderMime(): string {
  if (typeof MediaRecorder === "undefined") return "";
  const candidates = ["audio/webm;codecs=opus", "audio/webm", "audio/mp4", "audio/ogg"];
  return candidates.find((type) => MediaRecorder.isTypeSupported(type)) ?? "";
}

export function formatVoiceDuration(ms: number): string {
  const total = Math.max(0, Math.round(ms / 1000));
  const m = Math.floor(total / 60);
  const s = String(total % 60).padStart(2, "0");
  return `${m}:${s}`;
}
