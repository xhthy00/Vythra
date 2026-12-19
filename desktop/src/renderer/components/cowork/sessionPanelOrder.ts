import { useEffect, useState } from 'react';

export const SESSION_PANEL_ORDER_STORAGE_KEY = 'vythra:sessionPanel:order';
const ORDER_CHANGED_EVENT = 'vythra:sessionPanelOrderChanged';

export function readSessionPanelOrder(): string[] {
  try {
    const ids = JSON.parse(localStorage.getItem(SESSION_PANEL_ORDER_STORAGE_KEY) || '[]');
    if (Array.isArray(ids)) return ids.filter(id => typeof id === 'string' && id !== 'environment');
  } catch {
    /* Storage is optional. */
  }
  return [];
}

export function saveSessionPanelOrder(order: string[]) {
  try {
    localStorage.setItem(SESSION_PANEL_ORDER_STORAGE_KEY, JSON.stringify(order));
  } catch {
    /* The current view is still usable if storage is unavailable. */
  }
  window.dispatchEvent(new Event(ORDER_CHANGED_EVENT));
}

/** Keep the panel's section order and the toggle's activity island in sync. */
export function useSessionPanelOrder(): string[] {
  const [order, setOrder] = useState(readSessionPanelOrder);
  useEffect(() => {
    const sync = () => setOrder(readSessionPanelOrder());
    window.addEventListener(ORDER_CHANGED_EVENT, sync);
    window.addEventListener('storage', sync);
    return () => {
      window.removeEventListener(ORDER_CHANGED_EVENT, sync);
      window.removeEventListener('storage', sync);
    };
  }, []);
  return order;
}
