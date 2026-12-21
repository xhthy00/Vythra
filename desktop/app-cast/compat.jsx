// Small adapters for the two DSH Web UI packages omitted from the CLI runtime.
export const shallowEqual = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);
export function createSnapshotStore(value) {
  const listeners = new Set();
  return {
    getSnapshot: () => value,
    subscribe(fn) {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    set(next) {
      value = next;
      listeners.forEach(fn => fn());
    },
  };
}
export function IconCloseOutlineRegular({ size }) {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16">
      <path
        d="M4 4L12 12M12 4L4 12"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinecap="round"
      />
    </svg>
  );
}
export function IconLoadingOutlineRegular({ size, className }) {
  return (
    <svg width={size} height={size} className={className} viewBox="0 0 24 24">
      <path d="M22 12a10 10 0 1 1-10-10" fill="none" stroke="currentColor" strokeWidth="2" />
    </svg>
  );
}
