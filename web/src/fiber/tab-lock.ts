// Only one tab may run the node. The docs warn that two pages opening the same IndexedDB
// database prefix race on its state: https://www.fiber.world/docs/build/sdk/wasm-node
// A Web Lock is held for as long as the page is open and freed when it closes or crashes.

/** Takes the lock named `name` for the rest of this page's life. False if another tab holds it. */
export function holdTabLock(name: string): Promise<boolean> {
  return new Promise((resolve, reject) => {
    navigator.locks
      .request(name, { ifAvailable: true }, (lock) => {
        resolve(lock !== null);
        // Returning a promise that never settles keeps the lock until the page goes away.
        return lock === null ? undefined : new Promise<never>(() => {});
      })
      .catch(reject);
  });
}
