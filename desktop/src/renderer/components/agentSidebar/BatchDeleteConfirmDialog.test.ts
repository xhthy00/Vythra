// @vitest-environment happy-dom
import { act, type ComponentProps, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import { i18nService } from '../../services/i18n';
import BatchDeleteConfirmDialog from './BatchDeleteConfirmDialog';

type DialogProps = ComponentProps<typeof BatchDeleteConfirmDialog>;

const onDelete = vi.fn<() => Promise<void>>();
const onClose = vi.fn();
const onCancel = vi.fn();
const onSubmit = vi.fn();
let container: HTMLDivElement;
let root: Root;

async function renderDialog(overrides: Partial<DialogProps> = {}) {
  const props: DialogProps = {
    count: 3,
    onDelete,
    onClose,
    onCancel,
    onSubmit,
    ...overrides,
  };
  await act(async () => {
    root.render(createElement(BatchDeleteConfirmDialog, props));
  });
  return props;
}

const button = (labelKey: string) => {
  const label = i18nService.t(labelKey);
  const match = Array.from(document.querySelectorAll<HTMLButtonElement>('button')).find(
    candidate => (
      candidate.textContent?.trim() === label || candidate.getAttribute('aria-label') === label
    ),
  );
  if (!match) throw new Error(`Button missing: ${labelKey}`);
  return match;
};
const checkbox = () => document.querySelector<HTMLInputElement>('input[type="checkbox"]')!;
const click = async (element: HTMLElement) => {
  await act(async () => {
    element.click();
  });
};
const deferred = () => {
  let resolve!: () => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<void>((done, fail) => {
    resolve = done;
    reject = fail;
  });
  return { promise, resolve, reject };
};

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.clearAllMocks();
  onDelete.mockResolvedValue(undefined);
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  document.body.replaceChildren();
  vi.unstubAllGlobals();
});

test('shows the selected count and only enables permanent deletion after acknowledgement', async () => {
  const request = deferred();
  onDelete.mockReturnValueOnce(request.promise);
  await renderDialog();

  expect(document.body.textContent).toContain('3');
  expect(document.body.textContent).toContain(i18nService.t('batchDeleteWarning'));
  const confirm = button('batchDeleteConfirmAction');
  expect(confirm.disabled).toBe(true);
  expect(checkbox().checked).toBe(false);

  await click(confirm);
  expect(onDelete).not.toHaveBeenCalled();

  await click(checkbox());
  expect(checkbox().checked).toBe(true);
  expect(button('batchDeleteConfirmAction').disabled).toBe(false);

  await click(button('batchDeleteConfirmAction'));
  expect(onDelete).toHaveBeenCalledOnce();
  expect(onSubmit).toHaveBeenCalledOnce();
  expect(button('deletingTask').disabled).toBe(true);
  expect(checkbox().disabled).toBe(true);

  await act(async () => {
    request.resolve();
    await request.promise;
  });
  expect(onClose).toHaveBeenCalledOnce();
});

test('keeps the acknowledgement state on failure and allows a retry', async () => {
  const first = deferred();
  onDelete.mockReturnValueOnce(first.promise);
  await renderDialog({ count: 2 });
  await click(checkbox());
  await click(button('batchDeleteConfirmAction'));

  await act(async () => {
    first.reject(new Error('The batch deletion did not complete.'));
    await first.promise.catch(() => undefined);
  });
  expect(document.querySelector('[role="alert"]')?.textContent).toBe(
    'The batch deletion did not complete.',
  );
  expect(checkbox().checked).toBe(true);
  expect(button('batchDeleteConfirmAction').disabled).toBe(false);

  const retry = deferred();
  onDelete.mockReturnValueOnce(retry.promise);
  await click(button('batchDeleteConfirmAction'));
  expect(onDelete).toHaveBeenCalledTimes(2);
  await act(async () => {
    retry.resolve();
    await retry.promise;
  });
  expect(onClose).toHaveBeenCalledOnce();
});

test('cancel and the close button both dismiss without deleting', async () => {
  await renderDialog();
  await click(button('close'));
  expect(onCancel).toHaveBeenCalledOnce();
  expect(onClose).toHaveBeenCalledOnce();
  await click(button('cancel'));
  expect(onCancel).toHaveBeenCalledTimes(2);
  expect(onClose).toHaveBeenCalledTimes(2);
  expect(onDelete).not.toHaveBeenCalled();
});
