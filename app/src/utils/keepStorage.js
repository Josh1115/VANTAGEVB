// Ask the browser to keep this device's saved matches even when space runs low.
// Without this it may clear them, including ones that haven't synced yet. The
// browser can say no, so this never blocks anything. true = protected.
export async function keepStorage(storage = globalThis.navigator?.storage) {
  try {
    if (!storage?.persist) return false;
    if (await storage.persisted?.()) return true;
    return await storage.persist();
  } catch {
    return false;
  }
}
