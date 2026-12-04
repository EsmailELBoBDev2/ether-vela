/**
 * Snapshot plain protocol data before its owner mutates it. The fallback expects
 * acyclic JSON data and omits undefined object properties as the wire format does.
 */
export function cloneJson<T>(value: T): T {
  if (typeof globalThis.structuredClone === 'function') return globalThis.structuredClone(value);
  return value === undefined ? value : JSON.parse(JSON.stringify(value));
}
