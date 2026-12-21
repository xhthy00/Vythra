// Electron 43 may crash on Windows when MediaStreamTrackGenerator retains
// imported shared textures across frames. Draw the borrowed VideoFrame before
// FrameRx releases its lease. No pixel readback or base64 IPC is required.
export function createMediaPresenter(element, failure, submitted) {
  const canvas = element.ownerDocument.createElement('canvas');
  Object.assign(canvas.style, {
    width: '100%',
    height: '100%',
    display: 'block',
    pointerEvents: 'none',
  });
  const ctx = canvas.getContext('2d', { alpha: false });
  if (!ctx) throw new Error('App Cast requires Canvas 2D');
  element.prepend(canvas);
  return {
    present({ image, metadata }) {
      if (canvas.width !== image.displayWidth) canvas.width = image.displayWidth;
      if (canvas.height !== image.displayHeight) canvas.height = image.displayHeight;
      ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
      submitted(metadata.generation);
    },
    resume() {},
    setContent() {},
    dispose() {
      canvas.remove();
      canvas.width = canvas.height = 0;
    },
  };
}
