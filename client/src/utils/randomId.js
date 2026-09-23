export function randomId() {
  if (globalThis.crypto?.randomUUID) return globalThis.crypto.randomUUID();
  return `visual-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}
