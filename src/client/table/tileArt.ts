import { Texture } from 'pixi.js';
import { isFlower, rankOf, suitOf, tileLabel, type TileKind } from '../../engine';

const TEX_W = 120;
const TEX_H = 164;

const faceTextureCache = new Map<TileKind, Texture>();
const faceDataUrlCache = new Map<TileKind, string>();
let backTextureCache: Texture | null = null;

const SUIT_NUMERALS = ['一', '二', '三', '四', '五', '六', '七', '八', '九'] as const;
const HONOR_CHARS = ['東', '南', '西', '北', '中', '發', '白'] as const;

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
): void {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

function drawPinCircle(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  r: number,
  color: string,
): void {
  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.fillStyle = color;
  ctx.fill();

  ctx.beginPath();
  ctx.arc(cx, cy, r * 0.72, 0, Math.PI * 2);
  ctx.strokeStyle = '#FDFBF5';
  ctx.lineWidth = Math.max(1.6, r * 0.14);
  ctx.stroke();

  // Inner petals / star ticks
  ctx.strokeStyle = '#FDFBF5';
  ctx.lineWidth = Math.max(1.2, r * 0.1);
  for (let i = 0; i < 6; i++) {
    const ang = (i * Math.PI) / 3;
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(ang) * r * 0.25, cy + Math.sin(ang) * r * 0.25);
    ctx.lineTo(cx + Math.cos(ang) * r * 0.56, cy + Math.sin(ang) * r * 0.56);
    ctx.stroke();
  }

  ctx.beginPath();
  ctx.arc(cx, cy, r * 0.22, 0, Math.PI * 2);
  ctx.fillStyle = '#FDFBF5';
  ctx.fill();
  ctx.restore();
}

function drawOnePin(ctx: CanvasRenderingContext2D): void {
  const cx = TEX_W / 2;
  const cy = TEX_H / 2;
  // Outer indigo ring
  ctx.beginPath();
  ctx.arc(cx, cy, 42, 0, Math.PI * 2);
  ctx.fillStyle = '#1B4E8A';
  ctx.fill();

  // 8 flower petals in ring
  for (let i = 0; i < 8; i++) {
    const ang = (i * Math.PI) / 4;
    ctx.beginPath();
    ctx.arc(cx + Math.cos(ang) * 28, cy + Math.sin(ang) * 28, 7.5, 0, Math.PI * 2);
    ctx.fillStyle = i % 2 === 0 ? '#FDFBF5' : '#58B685';
    ctx.fill();
  }

  // Crimson center ring & core
  ctx.beginPath();
  ctx.arc(cx, cy, 19, 0, Math.PI * 2);
  ctx.fillStyle = '#C8322B';
  ctx.fill();

  ctx.beginPath();
  ctx.arc(cx, cy, 10, 0, Math.PI * 2);
  ctx.fillStyle = '#FDFBF5';
  ctx.fill();

  ctx.beginPath();
  ctx.arc(cx, cy, 5.5, 0, Math.PI * 2);
  ctx.fillStyle = '#C8322B';
  ctx.fill();
}

function drawPinSuit(ctx: CanvasRenderingContext2D, rank: number): void {
  if (rank === 1) {
    drawOnePin(ctx);
    return;
  }
  const blue = '#1B4E8A';
  const red = '#C8322B';
  const green = '#1C7C4E';

  const L = 36;
  const R = 84;
  const C = 60;
  const T = 36;
  const M = 82;
  const B = 128;

  if (rank === 2) {
    drawPinCircle(ctx, C, 52, 22, green);
    drawPinCircle(ctx, C, 112, 22, blue);
  } else if (rank === 3) {
    drawPinCircle(ctx, 34, 42, 17, blue);
    drawPinCircle(ctx, C, 82, 17, red);
    drawPinCircle(ctx, 86, 122, 17, green);
  } else if (rank === 4) {
    drawPinCircle(ctx, L, 52, 19, blue);
    drawPinCircle(ctx, R, 52, 19, green);
    drawPinCircle(ctx, L, 112, 19, green);
    drawPinCircle(ctx, R, 112, 19, blue);
  } else if (rank === 5) {
    drawPinCircle(ctx, L, 44, 16, blue);
    drawPinCircle(ctx, R, 44, 16, green);
    drawPinCircle(ctx, C, M, 16, red);
    drawPinCircle(ctx, L, 120, 16, green);
    drawPinCircle(ctx, R, 120, 16, blue);
  } else if (rank === 6) {
    drawPinCircle(ctx, L, 42, 15, green);
    drawPinCircle(ctx, R, 42, 15, green);
    drawPinCircle(ctx, L, 90, 15, red);
    drawPinCircle(ctx, R, 90, 15, red);
    drawPinCircle(ctx, L, 126, 15, red);
    drawPinCircle(ctx, R, 126, 15, red);
  } else if (rank === 7) {
    drawPinCircle(ctx, 32, 36, 13, green);
    drawPinCircle(ctx, C, 46, 13, green);
    drawPinCircle(ctx, 88, 56, 13, green);
    drawPinCircle(ctx, L, 94, 14, red);
    drawPinCircle(ctx, R, 94, 14, red);
    drawPinCircle(ctx, L, 128, 14, red);
    drawPinCircle(ctx, R, 128, 14, red);
  } else if (rank === 8) {
    for (const y of [32, 65, 99, 132]) {
      drawPinCircle(ctx, L, y, 13.5, blue);
      drawPinCircle(ctx, R, y, 13.5, blue);
    }
  } else if (rank === 9) {
    const ys = [36, 82, 128];
    const cols = [green, red, blue];
    ys.forEach((y, ri) => {
      for (const x of [30, 60, 90]) {
        drawPinCircle(ctx, x, y, 13.5, cols[ri]);
      }
    });
  }
}

function drawBambooStick(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  h: number,
  color: string,
): void {
  const w = 11;
  ctx.save();
  ctx.fillStyle = color;
  drawRoundedRect(ctx, cx - w / 2, cy - h / 2, w, h, 4);
  ctx.fill();

  // Bamboo node caps & center joint
  ctx.fillStyle = '#FDFBF5';
  ctx.fillRect(cx - w * 0.22, cy - h / 2 + 4, w * 0.44, h - 8);
  ctx.fillStyle = color;
  ctx.fillRect(cx - w * 0.65, cy - 2, w * 1.3, 4);
  ctx.fillRect(cx - w * 0.62, cy - h / 2, w * 1.24, 4);
  ctx.fillRect(cx - w * 0.62, cy + h / 2 - 4, w * 1.24, 4);
  ctx.restore();
}

function drawOneBamboo(ctx: CanvasRenderingContext2D): void {
  // Stylized emerald & crimson sparrow
  ctx.save();
  // Tail & green branch
  ctx.strokeStyle = '#1C7C4E';
  ctx.lineWidth = 5;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(28, 128);
  ctx.quadraticCurveTo(60, 114, 94, 126);
  ctx.stroke();

  // Body
  ctx.fillStyle = '#1C7C4E';
  ctx.beginPath();
  ctx.ellipse(62, 86, 22, 28, -0.25, 0, Math.PI * 2);
  ctx.fill();

  // Crimson breast & wing highlight
  ctx.fillStyle = '#C8322B';
  ctx.beginPath();
  ctx.ellipse(50, 92, 12, 16, -0.1, 0, Math.PI * 2);
  ctx.fill();

  // Head
  ctx.fillStyle = '#1B4E8A';
  ctx.beginPath();
  ctx.arc(54, 48, 15, 0, Math.PI * 2);
  ctx.fill();

  // Eye & Beak
  ctx.fillStyle = '#FDFBF5';
  ctx.beginPath();
  ctx.arc(50, 45, 4, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#111827';
  ctx.beginPath();
  ctx.arc(49, 45, 2, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = '#D97706';
  ctx.beginPath();
  ctx.moveTo(39, 46);
  ctx.lineTo(28, 52);
  ctx.lineTo(40, 54);
  ctx.closePath();
  ctx.fill();

  // Tail feathers
  ctx.fillStyle = '#1C7C4E';
  ctx.beginPath();
  ctx.moveTo(74, 102);
  ctx.lineTo(94, 120);
  ctx.lineTo(80, 124);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

function drawBambooSuit(ctx: CanvasRenderingContext2D, rank: number): void {
  if (rank === 1) {
    drawOneBamboo(ctx);
    return;
  }
  const green = '#1C7C4E';
  const red = '#C8322B';
  const blue = '#1B4E8A';

  if (rank === 2) {
    drawBambooStick(ctx, 60, 52, 48, green);
    drawBambooStick(ctx, 60, 112, 48, green);
  } else if (rank === 3) {
    drawBambooStick(ctx, 60, 50, 44, green);
    drawBambooStick(ctx, 38, 110, 44, green);
    drawBambooStick(ctx, 82, 110, 44, green);
  } else if (rank === 4) {
    drawBambooStick(ctx, 40, 52, 46, green);
    drawBambooStick(ctx, 80, 52, 46, green);
    drawBambooStick(ctx, 40, 112, 46, green);
    drawBambooStick(ctx, 80, 112, 46, green);
  } else if (rank === 5) {
    drawBambooStick(ctx, 32, 52, 44, green);
    drawBambooStick(ctx, 88, 52, 44, green);
    drawBambooStick(ctx, 60, 82, 44, red);
    drawBambooStick(ctx, 32, 112, 44, green);
    drawBambooStick(ctx, 88, 112, 44, green);
  } else if (rank === 6) {
    for (const x of [34, 60, 86]) {
      drawBambooStick(ctx, x, 52, 44, green);
      drawBambooStick(ctx, x, 112, 44, green);
    }
  } else if (rank === 7) {
    drawBambooStick(ctx, 60, 36, 36, red);
    for (const x of [34, 60, 86]) {
      drawBambooStick(ctx, x, 82, 36, green);
      drawBambooStick(ctx, x, 128, 36, green);
    }
  } else if (rank === 8) {
    // 2x4 symmetric M/W pattern
    drawBambooStick(ctx, 32, 48, 42, green);
    drawBambooStick(ctx, 88, 48, 42, green);
    ctx.save();
    ctx.translate(48, 54);
    ctx.rotate(-0.42);
    drawBambooStick(ctx, 0, 0, 36, green);
    ctx.restore();
    ctx.save();
    ctx.translate(72, 54);
    ctx.rotate(0.42);
    drawBambooStick(ctx, 0, 0, 36, green);
    ctx.restore();

    drawBambooStick(ctx, 32, 116, 42, green);
    drawBambooStick(ctx, 88, 116, 42, green);
    ctx.save();
    ctx.translate(48, 110);
    ctx.rotate(0.42);
    drawBambooStick(ctx, 0, 0, 36, green);
    ctx.restore();
    ctx.save();
    ctx.translate(72, 110);
    ctx.rotate(-0.42);
    drawBambooStick(ctx, 0, 0, 36, green);
    ctx.restore();
  } else if (rank === 9) {
    for (const [y, col] of [
      [36, red],
      [82, blue],
      [128, green],
    ] as const) {
      for (const x of [34, 60, 86]) {
        drawBambooStick(ctx, x, y, 36, col);
      }
    }
  }
}

function drawWanSuit(ctx: CanvasRenderingContext2D, rank: number): void {
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#1A2230';
  ctx.font = '800 54px "Noto Serif TC", "PMingLiU", "DFKai-SB", serif';
  ctx.fillText(SUIT_NUMERALS[rank - 1], TEX_W / 2, 50);

  ctx.fillStyle = '#B92228';
  ctx.font = '800 54px "Noto Serif TC", "PMingLiU", "DFKai-SB", serif';
  ctx.fillText('萬', TEX_W / 2, 114);
}

function drawHonorTile(ctx: CanvasRenderingContext2D, kind: TileKind): void {
  if (kind === 33) {
    // 白板 ornate double rectangular frame
    ctx.save();
    ctx.strokeStyle = '#1E4D84';
    ctx.lineWidth = 6;
    drawRoundedRect(ctx, 22, 24, TEX_W - 44, TEX_H - 48, 10);
    ctx.stroke();

    ctx.lineWidth = 2.5;
    drawRoundedRect(ctx, 31, 33, TEX_W - 62, TEX_H - 66, 6);
    ctx.stroke();
    ctx.restore();
    return;
  }

  const char = HONOR_CHARS[kind - 27];
  const color = kind === 31 ? '#C62428' : kind === 32 ? '#197A44' : '#1A2230';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = color;
  ctx.font = '900 72px "Noto Serif TC", "PMingLiU", "DFKai-SB", serif';
  ctx.fillText(char, TEX_W / 2, TEX_H / 2 + 2);
}

function drawFlowerTile(ctx: CanvasRenderingContext2D, kind: TileKind): void {
  const isSeason = kind <= 37;
  const accent = isSeason ? '#B45309' : '#9D174D';
  const blossom = isSeason ? '#F59E0B' : '#EC4899';

  ctx.save();
  // Top-right label
  ctx.fillStyle = accent;
  ctx.font = '800 32px "Noto Serif TC", "Noto Sans TC", serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(tileLabel(kind), 88, 34);

  // Decorative blossom emblem
  const cx = 56;
  const cy = 98;
  for (let i = 0; i < 5; i++) {
    const a = (i * Math.PI * 2) / 5 - Math.PI / 2;
    ctx.beginPath();
    ctx.ellipse(
      cx + Math.cos(a) * 18,
      cy + Math.sin(a) * 18,
      11,
      14,
      a,
      0,
      Math.PI * 2,
    );
    ctx.fillStyle = blossom;
    ctx.globalAlpha = 0.85;
    ctx.fill();
  }
  ctx.globalAlpha = 1;
  ctx.beginPath();
  ctx.arc(cx, cy, 8, 0, Math.PI * 2);
  ctx.fillStyle = '#FDE047';
  ctx.fill();

  // Stem & leaf
  ctx.strokeStyle = '#1C7C4E';
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.moveTo(cx, cy + 16);
  ctx.quadraticCurveTo(cx + 8, cy + 36, cx - 2, cy + 48);
  ctx.stroke();
  ctx.restore();
}

function renderFaceTileCanvas(kind: TileKind): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = TEX_W;
  canvas.height = TEX_H;
  const ctx = canvas.getContext('2d')!;

  // Glossy ivory tile face with subtle inner bevel
  const grad = ctx.createLinearGradient(0, 0, 0, TEX_H);
  grad.addColorStop(0, '#FFFDF9');
  grad.addColorStop(0.65, '#F6F0E3');
  grad.addColorStop(1, '#E4DBC6');

  drawRoundedRect(ctx, 2, 2, TEX_W - 4, TEX_H - 4, 15);
  ctx.fillStyle = grad;
  ctx.fill();

  ctx.strokeStyle = '#C7BC9F';
  ctx.lineWidth = 2.6;
  ctx.stroke();

  drawRoundedRect(ctx, 5, 5, TEX_W - 10, TEX_H - 10, 12);
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.78)';
  ctx.lineWidth = 1.6;
  ctx.stroke();

  // Subtle top specular gloss
  drawRoundedRect(ctx, 10, 7, TEX_W - 20, 22, 9);
  ctx.fillStyle = 'rgba(255, 255, 255, 0.56)';
  ctx.fill();

  const suit = suitOf(kind);
  if (suit === 'wan') {
    drawWanSuit(ctx, rankOf(kind)!);
  } else if (suit === 'tong') {
    drawPinSuit(ctx, rankOf(kind)!);
  } else if (suit === 'tiao') {
    drawBambooSuit(ctx, rankOf(kind)!);
  } else if (isFlower(kind)) {
    drawFlowerTile(ctx, kind);
  } else {
    drawHonorTile(ctx, kind);
  }

  return canvas;
}

export function getFaceTileTexture(kind: TileKind): Texture {
  const cached = faceTextureCache.get(kind);
  if (cached) return cached;

  const canvas = renderFaceTileCanvas(kind);
  const tex = Texture.from(canvas, true);
  faceTextureCache.set(kind, tex);
  return tex;
}

export function getTileDataUrl(kind: TileKind): string {
  const cached = faceDataUrlCache.get(kind);
  if (cached) return cached;
  if (typeof document === 'undefined') return '';

  const canvas = renderFaceTileCanvas(kind);
  const url = canvas.toDataURL('image/png');
  faceDataUrlCache.set(kind, url);
  return url;
}

export function getBackTileTexture(): Texture {
  if (backTextureCache) return backTextureCache;

  const canvas = document.createElement('canvas');
  canvas.width = TEX_W;
  canvas.height = TEX_H;
  const ctx = canvas.getContext('2d')!;

  const grad = ctx.createLinearGradient(0, 0, 0, TEX_H);
  grad.addColorStop(0, '#369E68');
  grad.addColorStop(1, '#1E633F');

  drawRoundedRect(ctx, 2, 2, TEX_W - 4, TEX_H - 4, 14);
  ctx.fillStyle = grad;
  ctx.fill();

  ctx.strokeStyle = '#14472C';
  ctx.lineWidth = 3;
  ctx.stroke();

  drawRoundedRect(ctx, 12, 12, TEX_W - 24, TEX_H - 24, 8);
  ctx.strokeStyle = 'rgba(134, 239, 172, 0.35)';
  ctx.lineWidth = 2;
  ctx.stroke();

  backTextureCache = Texture.from(canvas, true);
  return backTextureCache;
}

export function releaseTileTextures(): void {
  for (const texture of faceTextureCache.values()) texture.destroy(true);
  faceTextureCache.clear();
  backTextureCache?.destroy(true);
  backTextureCache = null;
}
