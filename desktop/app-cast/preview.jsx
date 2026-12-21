import { contextBridge, ipcRenderer as ipc } from 'electron';
import { Fragment } from 'react';
import { createRoot } from 'react-dom/client';
import { createSharedTextureClientExport } from './upstream/shared-texture/preload.ts';
import { adaptFrameForwardingBridge } from 'frames/wire.ts';
import { FrameRx } from 'frames/rx.ts';
import { frameAttacher } from 'cast/display.ts';
import { FloatLayer } from 'cast/FloatLayer.tsx';
import { CastFloats } from 'cast/floats.ts';
import { zh, en } from 'cast/locales.ts';
import { Pointer } from 'animations/Pointer.tsx';

const textures = createSharedTextureClientExport(ipc);
let view;
let session;
function stop() {
  view?.close();
  view = undefined;
}
function mount(epoch) {
  const el = document.createElement('div');
  el.id = 'vythra-app-cast';
  const shadow = el.attachShadow({ mode: 'closed' });
  const styles = document.createElement('style');
  styles.textContent =
    castCss +
    `
    :host { --dsw-radius-panel:14px; --dsw-alias-trajectory-accent:#39baff; --dsw-alias-bg-layer-2:#181a20;
      --dsw-alias-border-l2:#ffffff30; --dsw-alias-label-primary:white;
      --dsw-alias-label-secondary:#eee; --dsw-alias-label-tertiary:#ccc;
      --dsw-alias-button-floating-fill:#1a1b20; --dsw-elevation-prominent:0 8px 28px #0004,0 0 0 1px #8885;
      --dsw-elevation-panel:0 2px 6px #0003; --ds-transition-duration-fast:120ms;
      --ds-transition-duration-slow:250ms; --ds-ease-in-out:ease-in-out; }
    * {box-sizing:border-box; -webkit-app-region:no-drag}
    button {cursor:pointer; border:0; padding:0}
  `;
  const container = document.createElement('div');
  shadow.append(styles, container);
  document.body.append(el);
  const root = createRoot(container);
  const bridge = adaptFrameForwardingBridge(textures, {
    viewport: async (rx, viewport) => ({
      ok: true,
      value: await ipc.invoke('cast:viewport', epoch, rx, viewport),
    }),
  });
  const attach = frameAttacher({ connect: rx => new FrameRx(rx, bridge) }, console.warn);
  const floats = new CastFloats(() => ({ top: 48, width: innerWidth, height: innerHeight }));
  let states = [];
  const render = () => {
    const locale = (document.documentElement.lang || navigator.language).startsWith('zh') ? zh : en;
    root.render(
      <FloatLayer
        useDocumentPortal={() => Fragment}
        useWindows={select => select(states)}
        useFloats={select => select(floats.state.getSnapshot())}
        renderSlot={(_, props, { entryKey }) =>
          entryKey === 'cua-pointer' ? <Pointer {...props} /> : null
        }
        t={(key, args) => locale[key].replace('{name}', args?.name || '')}
        raise={id => floats.raise(id)}
        move={(...args) => floats.move(...args)}
        resize={(...args) => floats.resize(...args)}
        dismiss={({ id }) => ipc.send('cast:action', epoch, 'dismiss', id)}
        retry={({ id }) => ipc.send('cast:action', epoch, 'retry', id)}
        reducedMotion={() => matchMedia('(prefers-reduced-motion: reduce)').matches}
        attach={attach}
        openPermissions={() => {}}
      />,
    );
  };
  const unsubscribe = floats.state.subscribe(render);
  const resize = () => floats.refresh();
  window.addEventListener('resize', resize);
  return {
    epoch,
    bridge,
    sync(items) {
      states = items;
      floats.sync(items);
      render();
    },
    close() {
      window.removeEventListener('resize', resize);
      unsubscribe();
      // The host cancels every channel with the viewer. Settle receivers before
      // React unmounts so they do not send an obsolete, invisible viewport.
      bridge.apply({ kind: 'snapshot', channels: [] });
      root.unmount();
      bridge.dispose();
      el.remove();
    },
  };
}
ipc.on('cast:update', (_, epoch, kind, value) => {
  if (kind === 'begin') {
    stop();
    if (session && value === session) view = mount(epoch);
    return;
  }
  if (!view || view.epoch !== epoch) return;
  if (kind === 'end') stop();
  else if (kind === 'frames') view.bridge.apply(value);
  else if (kind === 'windows') view.sync(value);
});
contextBridge.exposeInMainWorld('vythraCast', {
  watch(id) {
    if (id === session) return;
    session = id;
    stop();
    ipc.send('cast:watch', id);
  },
});
