import { Texture } from 'pixi.js';

export interface ProjectedPoint {
  x: number;
  y: number;
  pScale: number;
}

export interface TableProjection {
  cx: number;
  topY: number;
  botY: number;
  topHalfW: number;
  botHalfW: number;
  project: (u: number, v: number) => ProjectedPoint;
}

export function createTableProjection(W: number, H: number): TableProjection {
  const cx = W * 0.5;
  const topY = H * 0.072;
  const botY = H * 0.935;
  const topHalfW = W * 0.305;
  const botHalfW = W * 0.445;

  return {
    cx,
    topY,
    botY,
    topHalfW,
    botHalfW,
    project: (u: number, v: number): ProjectedPoint => {
      const t = Math.max(-0.15, Math.min(1.15, (v + 1) * 0.5));
      const clampedT = Math.max(0, Math.min(1, t));
      const ty = Math.pow(clampedT, 1.14) + (t - clampedT);
      const halfW = topHalfW + (botHalfW - topHalfW) * ty;
      const pScale = 0.68 + 0.32 * ty;
      return {
        x: cx + u * halfW,
        y: topY + ty * (botY - topY),
        pScale,
      };
    },
  };
}

function drawProjectedPoly(
  ctx: CanvasRenderingContext2D,
  proj: TableProjection,
  coords: Array<[number, number]>,
): void {
  ctx.beginPath();
  coords.forEach(([u, v], i) => {
    const pt = proj.project(u, v);
    if (i === 0) ctx.moveTo(pt.x, pt.y);
    else ctx.lineTo(pt.x, pt.y);
  });
  ctx.closePath();
}

export function createTableBackdropTexture(W: number, H: number): Texture {
  const dpr = Math.min(2, typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1);
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(W * dpr));
  canvas.height = Math.max(1, Math.round(H * dpr));
  const ctx = canvas.getContext('2d')!;
  ctx.scale(dpr, dpr);

  const proj = createTableProjection(W, H);
  const { cx, topY, botY, botHalfW } = proj;

  // 1. Deep warm mahogany-walnut room & table surrounding
  const woodGrad = ctx.createRadialGradient(cx, H * 0.48, W * 0.12, cx, H * 0.5, W * 0.78);
  woodGrad.addColorStop(0, '#4E2D1C');
  woodGrad.addColorStop(0.52, '#341C10');
  woodGrad.addColorStop(1, '#180B05');
  ctx.fillStyle = woodGrad;
  ctx.fillRect(0, 0, W, H);

  // Subtle varnished wood plank lines & warm ambient vignette
  ctx.strokeStyle = 'rgba(15, 6, 2, 0.38)';
  ctx.lineWidth = 1.2;
  for (let i = 1; i < 10; i++) {
    const px = (W / 10) * i;
    ctx.beginPath();
    ctx.moveTo(px, 0);
    ctx.lineTo(px, H);
    ctx.stroke();
  }

  // Ornate golden corner filigree flourishes on outer wooden frame
  for (const side of [-1, 1] as const) {
    const x0 = side < 0 ? 16 : W - 16;
    const yBot = H - 14;
    ctx.save();
    ctx.strokeStyle = 'rgba(226, 184, 102, 0.62)';
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.moveTo(x0, yBot);
    ctx.quadraticCurveTo(x0 - side * 56, yBot - 4, x0 - side * 92, yBot - 44);
    ctx.stroke();

    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(x0, yBot - 14);
    ctx.quadraticCurveTo(x0 - side * 34, yBot - 16, x0 - side * 56, yBot - 46);
    ctx.stroke();

    // Small golden pearl dot
    ctx.fillStyle = 'rgba(242, 196, 100, 0.75)';
    ctx.beginPath();
    ctx.arc(x0 - side * 95, yBot - 47, 2.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  // 2. Raised 3D bevelled mahogany wooden rails around the 2.5D trapezoid
  // Outer drop shadow of table rim
  drawProjectedPoly(ctx, proj, [
    [-1.075, -1.05],
    [1.075, -1.05],
    [1.075, 1.05],
    [-1.075, 1.05],
  ]);
  ctx.fillStyle = 'rgba(6, 3, 1, 0.55)';
  ctx.fill();

  drawProjectedPoly(ctx, proj, [
    [-1.06, -1.038],
    [1.06, -1.038],
    [1.06, 1.038],
    [-1.06, 1.038],
  ]);
  const railGrad = ctx.createLinearGradient(0, topY, 0, botY);
  railGrad.addColorStop(0, '#6B3E28');
  railGrad.addColorStop(0.35, '#532E1C');
  railGrad.addColorStop(1, '#381D11');
  ctx.fillStyle = railGrad;
  ctx.fill();
  ctx.strokeStyle = '#9C6644';
  ctx.lineWidth = 2.2;
  ctx.stroke();

  // Golden inlaid brass trim along the wooden rail
  drawProjectedPoly(ctx, proj, [
    [-1.032, -1.018],
    [1.032, -1.018],
    [1.032, 1.018],
    [-1.032, 1.018],
  ]);
  ctx.strokeStyle = 'rgba(226, 184, 102, 0.48)';
  ctx.lineWidth = 1.4;
  ctx.stroke();

  // Deep recessed shadow moat inside the wooden lip
  drawProjectedPoly(ctx, proj, [
    [-1.012, -1.008],
    [1.012, -1.008],
    [1.012, 1.008],
    [-1.012, 1.008],
  ]);
  ctx.fillStyle = '#06141A';
  ctx.fill();

  // 3. Royal Emerald-Indigo Velvet Mat
  drawProjectedPoly(ctx, proj, [
    [-1, -1],
    [1, -1],
    [1, 1],
    [-1, 1],
  ]);
  ctx.save();
  ctx.clip();

  const centerPt = proj.project(0, -0.06);
  const feltGrad = ctx.createRadialGradient(
    centerPt.x,
    centerPt.y,
    18,
    centerPt.x,
    centerPt.y,
    botHalfW * 1.12,
  );
  feltGrad.addColorStop(0, '#27727D');
  feltGrad.addColorStop(0.38, '#1A525F');
  feltGrad.addColorStop(0.75, '#113844');
  feltGrad.addColorStop(1, '#0A2129');
  ctx.fillStyle = feltGrad;
  ctx.fillRect(0, 0, W, H);

  // Inner edge ambient occlusion shadow from the raised wooden rails
  drawProjectedPoly(ctx, proj, [
    [-1, -1],
    [1, -1],
    [1, 1],
    [-1, 1],
  ]);
  ctx.strokeStyle = 'rgba(3, 12, 16, 0.65)';
  ctx.lineWidth = 16;
  ctx.stroke();

  // Fine velvet micro-grain
  ctx.fillStyle = 'rgba(255, 255, 255, 0.022)';
  for (let y = Math.floor(topY); y < botY; y += 5) {
    for (let x = Math.floor(cx - botHalfW); x < cx + botHalfW; x += 5) {
      if (((x * 17 + y * 11) & 7) === 0) {
        ctx.fillRect(x, y, 1.4, 1.4);
      }
    }
  }

  // 4. Perspective-projected Ornate Gold Filigree & Chinese Fretwork (回字紋)
  const strokeFeltRect = (u0: number, v0: number, alpha: number, lineW: number) => {
    drawProjectedPoly(ctx, proj, [
      [-u0, -v0],
      [u0, -v0],
      [u0, v0],
      [-u0, v0],
    ]);
    ctx.strokeStyle = `rgba(226, 184, 102, ${alpha})`;
    ctx.lineWidth = lineW;
    ctx.stroke();
  };

  strokeFeltRect(0.925, 0.915, 0.5, 1.8);
  strokeFeltRect(0.9, 0.89, 0.3, 1);
  strokeFeltRect(0.55, 0.52, 0.24, 1.1);

  // Diagonal subtle corner-to-inner-box guide lines (like concept_table_25d.png!)
  ctx.strokeStyle = 'rgba(226, 184, 102, 0.16)';
  ctx.lineWidth = 1;
  for (const [su, sv] of [
    [-1, -1],
    [1, -1],
    [1, 1],
    [-1, 1],
  ] as const) {
    const outer = proj.project(su * 0.9, sv * 0.89);
    const inner = proj.project(su * 0.55, sv * 0.52);
    ctx.beginPath();
    ctx.moveTo(outer.x, outer.y);
    ctx.lineTo(inner.x, inner.y);
    ctx.stroke();

    // Double stepped corner fretwork
    drawProjectedPoly(ctx, proj, [
      [su * 0.925, sv * 0.915],
      [su * 0.84, sv * 0.915],
      [su * 0.84, sv * 0.83],
      [su * 0.925, sv * 0.83],
    ]);
    ctx.strokeStyle = 'rgba(226, 184, 102, 0.45)';
    ctx.lineWidth = 1.3;
    ctx.stroke();

    drawProjectedPoly(ctx, proj, [
      [su * 0.9, sv * 0.89],
      [su * 0.86, sv * 0.89],
      [su * 0.86, sv * 0.85],
      [su * 0.9, sv * 0.85],
    ]);
    ctx.strokeStyle = 'rgba(226, 184, 102, 0.32)';
    ctx.lineWidth = 1;
    ctx.stroke();
  }

  // Ornate diamond medallions at the 4 cardinal midpoints
  for (const [du, dv] of [
    [0, -0.915],
    [0, 0.915],
    [-0.925, 0],
    [0.925, 0],
  ] as const) {
    const p1 = proj.project(du, dv - 0.036);
    const p2 = proj.project(du + 0.028, dv);
    const p3 = proj.project(du, dv + 0.036);
    const p4 = proj.project(du - 0.028, dv);
    ctx.beginPath();
    ctx.moveTo(p1.x, p1.y);
    ctx.lineTo(p2.x, p2.y);
    ctx.lineTo(p3.x, p3.y);
    ctx.lineTo(p4.x, p4.y);
    ctx.closePath();
    ctx.fillStyle = 'rgba(226, 184, 102, 0.28)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(242, 196, 100, 0.72)';
    ctx.lineWidth = 1.3;
    ctx.stroke();
  }

  ctx.restore();
  return Texture.from(canvas, true);
}

let compassTexCache: Texture | null = null;

export function getCompassTexture(): Texture {
  if (compassTexCache) return compassTexCache;

  const size = 400;
  const c = size / 2;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  // Multi-layered golden-cyan outer bloom
  const bloom = ctx.createRadialGradient(c, c, 76, c, c, 196);
  bloom.addColorStop(0, 'rgba(242, 196, 100, 0.58)');
  bloom.addColorStop(0.45, 'rgba(91, 224, 229, 0.22)');
  bloom.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = bloom;
  ctx.fillRect(0, 0, size, size);

  // 8-point golden astrolabe starburst needles behind outer ring
  for (let i = 0; i < 8; i++) {
    const ang = (i * Math.PI) / 4;
    const isCardinal = i % 2 === 0;
    const tipR = isCardinal ? 172 : 154;
    const baseW = isCardinal ? 9 : 5;
    ctx.save();
    ctx.translate(c, c);
    ctx.rotate(ang);
    ctx.beginPath();
    ctx.moveTo(tipR, 0);
    ctx.lineTo(132, baseW);
    ctx.lineTo(132, -baseW);
    ctx.closePath();
    ctx.fillStyle = isCardinal ? '#FCE38A' : 'rgba(242, 196, 100, 0.65)';
    ctx.fill();
    ctx.restore();
  }

  // Dark obsidian-jade compass base disc
  ctx.beginPath();
  ctx.arc(c, c, 144, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(7, 24, 32, 0.95)';
  ctx.fill();

  // Double brushed metallic gold rim
  const goldRing = ctx.createLinearGradient(0, c - 144, 0, c + 144);
  goldRing.addColorStop(0, '#FFF0B3');
  goldRing.addColorStop(0.5, '#D4942A');
  goldRing.addColorStop(1, '#FCE38A');
  ctx.beginPath();
  ctx.arc(c, c, 143, 0, Math.PI * 2);
  ctx.strokeStyle = goldRing;
  ctx.lineWidth = 5.5;
  ctx.stroke();

  ctx.beginPath();
  ctx.arc(c, c, 134, 0, Math.PI * 2);
  ctx.strokeStyle = 'rgba(242, 196, 100, 0.45)';
  ctx.lineWidth = 1.4;
  ctx.stroke();

  // 36 fine degree ticks
  ctx.strokeStyle = 'rgba(242, 196, 100, 0.65)';
  for (let i = 0; i < 36; i++) {
    const ang = (i * Math.PI * 2) / 36;
    const r0 = i % 9 === 0 ? 98 : i % 3 === 0 ? 120 : 126;
    ctx.lineWidth = i % 9 === 0 ? 2 : 1.2;
    ctx.beginPath();
    ctx.moveTo(c + Math.cos(ang) * r0, c + Math.sin(ang) * r0);
    ctx.lineTo(c + Math.cos(ang) * 133, c + Math.sin(ang) * 133);
    ctx.stroke();
  }

  // Luminous cyan holographic energy core
  const coreGrad = ctx.createRadialGradient(c, c, 6, c, c, 96);
  coreGrad.addColorStop(0, '#D4FCFF');
  coreGrad.addColorStop(0.24, '#46D2E0');
  coreGrad.addColorStop(0.62, '#135769');
  coreGrad.addColorStop(1, '#08232E');
  ctx.beginPath();
  ctx.arc(c, c, 96, 0, Math.PI * 2);
  ctx.fillStyle = coreGrad;
  ctx.fill();
  ctx.strokeStyle = 'rgba(138, 244, 252, 0.9)';
  ctx.lineWidth = 2.6;
  ctx.stroke();

  // Inner astrolabe rings
  ctx.beginPath();
  ctx.arc(c, c, 72, 0, Math.PI * 2);
  ctx.strokeStyle = 'rgba(242, 196, 100, 0.5)';
  ctx.lineWidth = 1.3;
  ctx.stroke();

  ctx.beginPath();
  ctx.arc(c, c, 48, 0, Math.PI * 2);
  ctx.strokeStyle = 'rgba(195, 252, 255, 0.5)';
  ctx.lineWidth = 1.2;
  ctx.stroke();

  compassTexCache = Texture.from(canvas, true);
  return compassTexCache;
}

export function releaseCompassTexture(): void {
  compassTexCache?.destroy(true);
  compassTexCache = null;
}
