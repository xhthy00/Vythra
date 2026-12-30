// Vythra's Möbius animation. Each atlas cell stores opacity in its alpha channel.
// Both treatments sample the same 137 frames on a stationary grid.
const COLS = 12;
const WIDTH = 192;
const HEIGHT = 108;
const FRAMES = 137;
const OPACITY = 0.65;
const FONT_SIZE = 7;
const PHRASES = [
  'await workspace.open()',
  'Vythra.run(task)',
  'const plan = agent.plan()',
  'session.start()',
  'await tools.invoke()',
  'return result',
  'for (const step of plan)',
  'draft.review()',
  'useAgent()',
  'memory.recall()',
  'await verify()',
  'export default Vythra',
];

export type HomeMotionFill = 'dots' | 'code';

function renderLettering(width: number, ratio: number, color: string) {
  const canvas = document.createElement('canvas');
  canvas.width = Math.ceil(width * ratio);
  canvas.height = Math.ceil(((width * HEIGHT) / WIDTH) * ratio);
  const ink = canvas.getContext('2d');
  if (!ink) return null;
  ink.scale(ratio, ratio);
  ink.fillStyle = color;
  ink.font = `500 ${FONT_SIZE}px Consolas, monospace`;
  ink.textBaseline = 'middle';
  // Fixed placement prevents the characters jumping on resize or theme change.
  let seed = 42;
  const random = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  for (let y = FONT_SIZE; y < canvas.height / ratio; y += FONT_SIZE * 1.2) {
    for (let x = -random() * FONT_SIZE * 10; x < width;) {
      const word = PHRASES[Math.floor(random() * PHRASES.length)];
      ink.globalAlpha = 0.65 + 0.35 * random();
      ink.fillText(word, x, y);
      x += ink.measureText(word).width + FONT_SIZE * (0.35 + random() * 0.65);
    }
  }
  return canvas;
}

export function createHomeMotionRenderer(canvas: HTMLCanvasElement, atlas: HTMLImageElement) {
  const ctx = canvas.getContext('2d');
  if (
    !ctx ||
    atlas.naturalWidth !== COLS * WIDTH ||
    atlas.naturalHeight !== Math.ceil(FRAMES / COLS) * HEIGHT
  ) {
    return null;
  }
  const tile = document.createElement('canvas');
  tile.width = WIDTH;
  tile.height = HEIGHT;
  const mask = tile.getContext('2d', { willReadFrequently: true });
  if (!mask) return null;
  const headline = canvas.parentElement?.querySelector<HTMLElement>('[data-skin-home-copy]');
  let lettering: HTMLCanvasElement | null = null;
  let letteringColor = '';

  return {
    clear() {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
    },
    paint(progress: number, fill: HomeMotionFill) {
      const width = canvas.clientWidth;
      const height = canvas.clientHeight;
      const ratio = Math.min(window.devicePixelRatio || 1, 2);
      if (
        canvas.width !== Math.round(width * ratio) ||
        canvas.height !== Math.round(height * ratio)
      ) {
        canvas.width = Math.round(width * ratio);
        canvas.height = Math.round(height * ratio);
        lettering = null;
      }
      ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
      ctx.clearRect(0, 0, width, height);
      if (!width || !height) return;

      const frame = Math.floor(progress * FRAMES);
      const sx = (frame % COLS) * WIDTH;
      const sy = Math.floor(frame / COLS) * HEIGHT;
      // The V reaches 42 cells above and 12 below the scene centre. On shorter
      // home layouts the composer sits higher than in the reference frame.
      const center = Math.min(
        height * 0.43,
        headline ? headline.offsetTop + headline.offsetHeight / 2 : Infinity,
      );
      const scene = Math.min(
        Math.min(Math.max(width * 0.94, 720), height * 1.6, 1120) * 1.12,
        (center * WIDTH) / 44,
        width * 2,
      );
      if (scene <= 0) return;
      const cell = scene / WIDTH;
      const left = (width - scene) / 2;
      const top = center - (cell * HEIGHT) / 2;
      const fade = Math.min(1, progress * 15, (1 - progress) * 10);
      const style = getComputedStyle(canvas);

      if (fill === 'code') {
        const color = style.getPropertyValue('--lobster-foreground').trim() || style.color;
        if (
          !lettering ||
          lettering.width !== Math.ceil(scene * ratio) ||
          letteringColor !== color
        ) {
          lettering = renderLettering(scene, ratio, color);
          letteringColor = color;
        }
        if (!lettering) return;
        ctx.globalAlpha = OPACITY * 1.5 * fade;
        ctx.drawImage(lettering, left, top, scene, cell * HEIGHT);
        ctx.globalAlpha = 1;
        ctx.globalCompositeOperation = 'destination-in';
        ctx.drawImage(atlas, sx, sy, WIDTH, HEIGHT, left, top, scene, cell * HEIGHT);
        ctx.globalCompositeOperation = 'source-over';
        return;
      }

      // Read just the current frame, not the entire decoded sheet.
      mask.clearRect(0, 0, WIDTH, HEIGHT);
      mask.drawImage(atlas, sx, sy, WIDTH, HEIGHT, 0, 0, WIDTH, HEIGHT);
      const pixels = mask.getImageData(0, 0, WIDTH, HEIGHT).data;
      ctx.fillStyle = style.color;
      for (let i = 0; i < WIDTH * HEIGHT; i++) {
        const a = pixels[i * 4 + 3] / 255;
        if (a < 0.015) continue;
        ctx.globalAlpha = a * OPACITY * 0.8 * fade;
        ctx.beginPath();
        ctx.arc(
          left + ((i % WIDTH) + 0.5) * cell,
          top + (Math.floor(i / WIDTH) + 0.5) * cell,
          cell * (0.226 + 0.212 * a),
          0,
          2 * Math.PI,
        );
        ctx.fill();
      }
      ctx.globalAlpha = 1;
    },
  };
}
