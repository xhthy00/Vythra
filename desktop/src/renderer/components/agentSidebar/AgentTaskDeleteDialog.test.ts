// @vitest-environment happy-dom
import { act, type ComponentProps, createElement, useState } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import { i18nService } from '../../services/i18n';
import { store } from '../../store';
import { setLoggedIn, setLoggedOut } from '../../store/slices/authSlice';
import AgentTaskDeleteDialog from './AgentTaskDeleteDialog';

type DialogProps = ComponentProps<typeof AgentTaskDeleteDialog>;

const onDelete = vi.fn<() => Promise<void>>();
const onSubmit = vi.fn();
const onCancel = vi.fn();
const onClose = vi.fn();
let container: HTMLDivElement;
let root: Root;

function DialogHarness(props: DialogProps) {
  const [open, setOpen] = useState(true);
  if (!open) return null;
  return createElement(AgentTaskDeleteDialog, {
    ...props,
    onClose: () => {
      props.onClose();
      setOpen(false);
    },
  });
}

async function renderDialog(overrides: Partial<DialogProps> = {}) {
  const props: DialogProps = {
    taskTitle: '测试占位无需执行',
    onDelete,
    onClose,
    onSubmit,
    onCancel,
    ...overrides,
  };
  await act(async () => {
    root.render(createElement(DialogHarness, props));
  });
  return props;
}

const buttons = () => Array.from(document.querySelectorAll<HTMLButtonElement>('button'));
const button = (labelKey: string) => {
  const label = i18nService.t(labelKey);
  const match = buttons().find(
    candidate =>
      candidate.textContent?.trim() === label || candidate.getAttribute('aria-label') === label,
  );
  if (!match) throw new Error(`Button missing: ${labelKey}`);
  return match;
};
const alert = () => document.querySelector<HTMLElement>('[role="alert"]')?.textContent;
const dialog = () => document.querySelector<HTMLElement>('[role="dialog"]');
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
const signIn = (owner = 'delete-owner') =>
  store.dispatch(
    setLoggedIn({
      user: { yid: owner, nickname: 'Test', avatarUrl: null },
      quota: null,
      ownerAccountKey: owner,
    }),
  );

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.clearAllMocks();
  onDelete.mockResolvedValue(undefined);
  signIn();
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  document.body.replaceChildren();
  vi.unstubAllGlobals();
});

test('names the task and consequence, then blocks duplicate dismissal while the deletion is pending', async () => {
  const request = deferred();
  onDelete.mockReturnValueOnce(request.promise);
  await renderDialog();

  expect(dialog()?.getAttribute('aria-modal')).toBe('true');
  expect(document.body.textContent).toContain('测试占位无需执行');
  expect(document.body.textContent).toContain(i18nService.t('deleteTaskTargetImpact'));

  await click(button('deleteTaskConfirmAction'));
  expect(onDelete).toHaveBeenCalledOnce();
  expect(onSubmit).toHaveBeenCalledOnce();
  expect(button('deletingTask').disabled).toBe(true);
  expect(button('cancel').disabled).toBe(true);

  await click(button('deletingTask'));
  await click(button('cancel'));
  await act(async () => {
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  });
  const overlay = document.querySelector<HTMLElement>('[data-app-modal]')!;
  await act(async () => {
    overlay.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
    overlay.dispatchEvent(new MouseEvent('click', { bubbles: true }));
  });
  expect(onDelete).toHaveBeenCalledOnce();
  expect(onClose).not.toHaveBeenCalled();
  expect(onCancel).not.toHaveBeenCalled();

  await act(async () => {
    request.resolve();
    await request.promise;
  });
  expect(onClose).toHaveBeenCalledOnce();
  expect(dialog()).toBeNull();
});

test('keeps the dialog open with the concrete failure and allows retry', async () => {
  const request = deferred();
  onDelete.mockReturnValueOnce(request.promise);
  await renderDialog();

  await click(button('deleteTaskConfirmAction'));
  await act(async () => {
    request.reject(new Error('The task has not been confirmed stopped.'));
    await request.promise.catch(() => undefined);
  });

  expect(onClose).not.toHaveBeenCalled();
  expect(alert()).toBe('The task has not been confirmed stopped.');
  expect(button('deleteTaskConfirmAction').disabled).toBe(false);
  expect(button('cancel').disabled).toBe(false);

  const retry = deferred();
  onDelete.mockReturnValueOnce(retry.promise);
  await click(button('deleteTaskConfirmAction'));
  expect(alert()).toBeUndefined();
  expect(onDelete).toHaveBeenCalledTimes(2);
  await act(async () => {
    retry.resolve();
    await retry.promise;
  });
  expect(onClose).toHaveBeenCalledOnce();
});

test('uses a localized fallback for an unstructured rejection and permits dismissal after failure', async () => {
  onDelete.mockRejectedValueOnce(undefined);
  await renderDialog();

  await click(button('deleteTaskConfirmAction'));
  expect(alert()).toBe(i18nService.t('deleteTaskFailed'));
  await click(button('cancel'));
  expect(onCancel).toHaveBeenCalledOnce();
  expect(onClose).toHaveBeenCalledOnce();
  expect(dialog()).toBeNull();
});

test('focuses cancel first, uses the close button, and restores focus after closing', async () => {
  const trigger = document.createElement('button');
  document.body.appendChild(trigger);
  trigger.focus();
  await renderDialog();

  expect(document.activeElement).toBe(button('cancel'));
  await click(button('close'));
  expect(onCancel).toHaveBeenCalledOnce();
  expect(onClose).toHaveBeenCalledOnce();
  expect(document.activeElement).toBe(trigger);
  trigger.remove();
});

test('falls back to a localized placeholder when the task has no displayed title', async () => {
  await renderDialog({ taskTitle: '   ' });
  expect(document.body.textContent).toContain(i18nService.t('deleteTaskUntitled'));
});

test.each(['account', 'ABA', 'unmount'] as const)(
  'does not show or dispatch a stale confirmation after %s',
  async mode => {
    const request = deferred();
    onDelete.mockReturnValueOnce(request.promise);
    await renderDialog();
    const oldConfirm = button('deleteTaskConfirmAction');
    await click(oldConfirm);

    if (mode === 'unmount') {
      await act(async () => root.render(null));
    } else if (mode === 'account') {
      await act(async () => {
        signIn('another-owner');
      });
    } else {
      await act(async () => {
        store.dispatch(setLoggedOut());
        signIn();
      });
    }

    const closes = onClose.mock.calls.length;
    expect(closes).toBe(mode === 'unmount' ? 0 : 1);
    if (mode !== 'unmount') expect(dialog()).toBeNull();

    await click(oldConfirm);
    await act(async () => {
      request.reject(new Error('Private old account error'));
      await request.promise.catch(() => undefined);
    });
    expect(alert()).toBeUndefined();
    expect(onDelete).toHaveBeenCalledOnce();
    expect(onClose).toHaveBeenCalledTimes(closes);
  },
);

test('an account change closes the dialog before a confirmation can be dispatched', async () => {
  await renderDialog();
  const staleConfirm = button('deleteTaskConfirmAction');
  await act(async () => {
    signIn('another-owner');
  });
  expect(onClose).toHaveBeenCalledOnce();
  expect(dialog()).toBeNull();
  await click(staleConfirm);
  expect(onDelete).not.toHaveBeenCalled();
});
