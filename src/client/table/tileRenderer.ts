import { Container, Graphics, Sprite } from 'pixi.js';
import { tileKindOf, type Seat, type TileId, type TileKind } from '../../engine';
import { getBackTileTexture, getFaceTileTexture } from './tileArt';

export type TileGlowMap = Map<TileKind, Array<(visible: boolean) => void>>;

export interface TileStyleDims {
  w: number;
  h: number;
  depth: number;
}

/**
 * Standing or upright flat tile (used primarily for Seat 0's interactive hand).
 */
export function createFaceTile(
  tileId: TileId,
  dims: TileStyleDims,
  options?: {
    selected?: boolean;
    highlighted?: boolean;
    tenpaiHint?: boolean;
    standing?: boolean;
  },
): Container {
  const { w, h, depth } = dims;
  const kind = tileKindOf(tileId);
  const container = new Container();

  const base = new Graphics();

  if (options?.standing) {
    const capH = Math.max(6, Math.round(depth * 1.15));
    // Rich ground contact shadow
    base.roundRect(1, h - 1, w + 2, 10, 6).fill({ color: 0x030b10, alpha: 0.52 });
    // Glossy 3D emerald top cap bevel
    base.roundRect(0.5, -capH, w - 1, capH + 6, 5)
      .fill(0x2e945d)
      .stroke({ width: 1, color: 0x185233 });
    base.roundRect(3, -capH + 1.5, w - 6, 2.2, 2).fill({ color: 0x86efac, alpha: 0.45 });
    // Ivory body casing
    base.roundRect(0, -1, w, h + 3.5, 6).fill(0xdcd4c0);
  } else {
    base.roundRect(2, 3.5, w, h + depth, 6).fill({ color: 0x040d12, alpha: 0.46 });
    base.roundRect(0, depth, w, h, 6).fill(0x216b43);
    base.roundRect(0, 1.5, w, h + Math.max(2, depth * 0.48), 6).fill(0xdad2bf);
  }

  container.addChild(base);

  const face = new Sprite(getFaceTileTexture(kind));
  face.width = w;
  face.height = h;
  container.addChild(face);

  if (options?.selected) {
    const glow = new Graphics();
    glow.roundRect(-3, -3, w + 6, h + 6, 8).stroke({
      width: 2.8,
      color: 0xfde047,
      alpha: 0.98,
    });
    container.addChild(glow);
  } else if (options?.highlighted) {
    const glow = new Graphics();
    glow.roundRect(-2, -2, w + 4, h + 4, 7).stroke({
      width: 2.4,
      color: 0x5be0e5,
      alpha: 0.92,
    });
    container.addChild(glow);
  }

  if (options?.tenpaiHint) {
    const dot = new Graphics();
    dot.circle(w / 2, options?.standing ? -11 : -6, 4.5).fill(0x5be0e5).stroke({
      width: 1.4,
      color: 0x071820,
    });
    container.addChild(dot);
  }

  return container;
}

/**
 * Flat 3D face-up tile oriented for any of the 4 seats (0=bottom, 1=right -90°, 2=top 180°, 3=left +90°),
 * while keeping 3D thickness and drop shadow consistently pointing downward in screen space!
 */
export function createOrientedFlatTile(
  tileId: TileId | null,
  uprightW: number,
  uprightH: number,
  depth: number,
  seatOrientation: Seat,
  options?: { highlighted?: boolean; glows?: TileGlowMap },
): { container: Container; boxW: number; boxH: number } {
  const isSideways = seatOrientation === 1 || seatOrientation === 3;
  const boxW = isSideways ? uprightH : uprightW;
  const boxH = isSideways ? uprightW : uprightH;

  const container = new Container();
  const base = new Graphics();

  // Consistent screen-space 3D drop shadow + emerald base + ivory bevel
  base.roundRect(2, 3, boxW, boxH + depth, 5).fill({ color: 0x040d12, alpha: 0.46 });
  base.roundRect(0, depth, boxW, boxH, 5).fill(0x216b43);
  base.roundRect(0, 1.5, boxW, boxH + Math.max(2, depth * 0.48), 5).fill(0xdad2bf);
  container.addChild(base);

  const tex =
    tileId === null ? getBackTileTexture() : getFaceTileTexture(tileKindOf(tileId));
  const sprite = new Sprite(tex);
  sprite.anchor.set(0.5);
  sprite.width = uprightW;
  sprite.height = uprightH;
  sprite.position.set(boxW / 2, boxH / 2);

  if (seatOrientation === 2) {
    sprite.rotation = Math.PI;
  } else if (seatOrientation === 1) {
    sprite.rotation = -Math.PI / 2;
  } else if (seatOrientation === 3) {
    sprite.rotation = Math.PI / 2;
  }
  container.addChild(sprite);

  // Create a tint only on first hover. Keep the tile and pointer capture intact.
  if (options?.glows && tileId !== null) {
    const kind = tileKindOf(tileId);
    const entries = options.glows.get(kind) ?? [];
    let tint: Graphics | undefined;
    entries.push((visible) => {
      if (visible && !tint) {
        tint = new Graphics();
        tint.roundRect(0, 0, boxW, boxH, 5)
          .fill({ color: 0x38bdf8, alpha: 0.28 })
          .stroke({ width: 2.2, color: 0x38bdf8, alpha: 0.95 });
        container.addChildAt(tint, 2);
      }
      if (tint) tint.visible = visible;
    });
    options.glows.set(kind, entries);
  }

  if (options?.highlighted) {
    const glow = new Graphics();
    glow.roundRect(-2, -2, boxW + 4, boxH + 4, 6).stroke({
      width: 2.4,
      color: 0xfde047,
      alpha: 0.96,
    });
    container.addChild(glow);
  }

  return { container, boxW, boxH };
}

/**
 * 3D Top opponent standing concealed tile (seen from behind: tall emerald block + top bevel + shadow).
 */
export function createTopStandingBackTile(w: number, h: number): Container {
  const container = new Container();
  const g = new Graphics();

  // Forward table shadow
  g.roundRect(1, h - 1, w + 1, 6, 3).fill({ color: 0x040e14, alpha: 0.44 });
  // Ivory bottom sliver
  g.roundRect(0, 2, w, h, 4).fill(0xdad2bf);
  // Rich emerald standing back
  g.roundRect(0, 0, w, h - 1.5, 4)
    .fill(0x287d4f)
    .stroke({ width: 0.9, color: 0x164a2e });
  // Top cap highlight
  g.roundRect(1.5, 1, w - 3, 4.5, 2).fill({ color: 0x6ee7b7, alpha: 0.36 });

  container.addChild(g);
  return container;
}

/**
 * 3D Side opponent standing concealed tile (Seat 3 left / Seat 1 right):
 * shows emerald outer back + emerald top ridge + warm white ivory inner face edge!
 */
export function createSideStandingTile(
  w: number,
  h: number,
  side: 'left' | 'right',
): Container {
  const container = new Container();
  const g = new Graphics();
  const ivoryEdge = Math.max(4, Math.round(w * 0.22));

  // Table contact shadow
  g.roundRect(1, 3, w + 1, h + 4, 4).fill({ color: 0x040d12, alpha: 0.42 });

  if (side === 'left') {
    // Ivory inner face on the right side facing table center
    g.roundRect(0, 2, w, h + 2, 4).fill(0xefe9da);
    // Emerald back body on the outer left
    g.roundRect(0, 0, w - ivoryEdge, h + 2, 4)
      .fill(0x2b8655)
      .stroke({ width: 0.9, color: 0x164a2e });
    // Top specular highlight
    g.roundRect(2, 1.2, w - ivoryEdge - 4, 3, 1.5).fill({ color: 0x86efac, alpha: 0.35 });
  } else {
    // Ivory inner face on the left side facing table center
    g.roundRect(0, 2, w, h + 2, 4).fill(0xefe9da);
    // Emerald back body on the outer right
    g.roundRect(ivoryEdge, 0, w - ivoryEdge, h + 2, 4)
      .fill(0x2b8655)
      .stroke({ width: 0.9, color: 0x164a2e });
    g.roundRect(ivoryEdge + 2, 1.2, w - ivoryEdge - 4, 3, 1.5).fill({
      color: 0x86efac,
      alpha: 0.35,
    });
  }

  container.addChild(g);
  return container;
}

export function createTileBack(dims: TileStyleDims): Container {
  const { w, h, depth } = dims;
  const container = new Container();

  const base = new Graphics();
  base.roundRect(1.5, 2.5, w, h + depth, 5).fill({ color: 0x040d12, alpha: 0.38 });
  base.roundRect(0, depth, w, h, 5).fill(0xdcd4c0);
  container.addChild(base);

  const back = new Sprite(getBackTileTexture());
  back.width = w;
  back.height = h;
  container.addChild(back);

  return container;
}

/**
 * Single 2-tier 3D Mahjong wall brick (牌墩) with crisp upper & lower ivory layers.
 */
export function createWallBrick(w: number, h: number): Container {
  const container = new Container();
  const g = new Graphics();
  const tierGap = Math.max(3.2, Math.round(h * 0.19));

  // Soft table shadow
  g.roundRect(1, 3.5, w + 1.5, h + tierGap * 2 + 2.5, 3).fill({
    color: 0x030c10,
    alpha: 0.42,
  });

  // Lower tier: ivory + jade seam
  g.roundRect(0, tierGap * 2, w, h, 3).fill(0xd8d0bc);
  g.roundRect(0, tierGap * 1.4, w, h, 3).fill(0x1f6640);

  // Upper tier: crisp ivory body + glossy jade-green top
  g.roundRect(0, tierGap * 0.72, w, h, 3).fill(0xf0eadb);
  g.roundRect(0, 0, w, h, 3)
    .fill(0x329862)
    .stroke({ width: 0.85, color: 0x16472c });
  g.roundRect(2, 1.2, Math.max(3, w - 4), 2.2, 1.2).fill({
    color: 0x86efac,
    alpha: 0.34,
  });

  container.addChild(g);
  return container;
}

export function createHorizontalWallBar(count: number, brickW: number, brickH: number): Container {
  const container = new Container();
  const stepX = brickW - 0.6;
  for (let i = 0; i < count; i++) {
    const brick = createWallBrick(brickW, brickH);
    brick.position.set(i * stepX, 0);
    container.addChild(brick);
  }
  return container;
}
