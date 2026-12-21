import { pathToFileURL } from 'node:url';
import { join } from 'node:path';

export const name = 'vythra-app-cast';
export async function apply(ctx) {
  const root = process.env.VYTHRA_CAST_RUNTIME;
  if (!root || !process.send || process.platform !== 'win32') return;
  const host = await import(pathToFileURL(join(root, 'lib/vythra-texture-host.mjs')).href);
  host.apply(ctx);
  ctx.provide('desktopFrameReceiver', {
    path: join(
      root.replace(/([\\/])app\.asar(?=[\\/])/, '$1app.asar.unpacked'),
      'lib/native/win32-x64/frame-forwarding.node',
    ),
  });
}
