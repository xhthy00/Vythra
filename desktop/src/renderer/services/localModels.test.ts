import { expect, test, vi } from 'vitest';
import { authService } from './auth';
import { store } from '../store';

test('Vythra does not request or expose a public plan catalog on refresh', async () => {
  const getPricingCatalog = vi.fn().mockResolvedValue({ success: true });
  vi.stubGlobal('window', { electron: { auth: { getPricingCatalog } } });
  try {
    expect(await authService.refreshServerModels()).toBe(false);
    expect(getPricingCatalog).not.toHaveBeenCalled();
    expect(store.getState().model.availableModels.some(model => model.isServerModel)).toBe(false);
  } finally {
    vi.unstubAllGlobals();
  }
});
