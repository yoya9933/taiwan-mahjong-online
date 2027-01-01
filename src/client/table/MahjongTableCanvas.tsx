import { useEffect, useRef } from 'react';
import { Application, Container, Graphics, Sprite, Text, Texture, type Ticker } from 'pixi.js';
import { soundEngine } from '../audio/soundEngine';
import { tileKindOf, type PlayerView, type Seat, type TileId, type TileKind } from '../../engine';
import type { LastDiscardInfo, WaitHint } from '../useSinglePlayerGame';
import {
  createTableBackdropTexture,
  createTableProjection,
  getCompassTexture,
  releaseCompassTexture,
} from './tableBackdrop';
import { releaseTileTextures } from './tileArt';
import {
  createFaceTile,
  createHorizontalWallBar,
  createOrientedFlatTile,
  createSideStandingTile,
  createTopStandingBackTile,
  createWallBrick,
  type TileGlowMap,
} from './tileRenderer';

interface MahjongTableCanvasProps {
  view: PlayerView;
  selectedTileId: TileId | null;
  highlightKind?: TileKind | null;
  lastDiscard: LastDiscardInfo | null;
  isDealing?: boolean;
  dealEpoch?: number;
  onDealComplete?: () => void;
  tenpaiHints: Map<TileId, WaitHint[]>;
  onSelectTile: (tileId: TileId) => void;
  onHoverTile?: (tileId: TileId | null) => void;
  onDiscardTile: (tileId: TileId) => void;
}

// Replay and live tables can overlap during React transitions.
let activeTables = 0;
const WIND_CHARS = ['東', '南', '西', '北'] as const;

interface AmbientParticle {
  g: Graphics;
  x: number;
  y: number;
  vx: number;
  vy: number;
  rot: number;
  vrot: number;
}

interface HandDealItem {
  container: Container;
  unsortedX: number;
  sortedX: number;
  baseY: number;
  batchIdx: number;
}

interface HandGlideItem {
  container: Container;
  fromX: number;
  toX: number;
  fromY: number;
  toY: number;
  fromAlpha: number;
  elapsed: number;
  duration: number;
  arcHeight: number;
}

interface DiscardFlightAnim {
  container: Container;
  fromX: number;
  fromY: number;
  toX: number;
  toY: number;
  elapsed: number;
  duration: number;
  ripple: Graphics;
  rippleDuration: number;
  rippleElapsed: number;
  landed: boolean;
}

interface OppDealItem {
  container: Container;
  baseY: number;
  batchIdx: number;
}

interface DealAnimState {
  epoch: number;
  elapsedSec: number;
  maxBatch: number;
  playedBatch: number;
  playedSort: boolean;
  playedFlower: boolean;
  hasAnyFlowers: boolean;
  centerX: number;
  done: boolean;
}

function makeScrambledSlots(length: number, seedNum: number): number[] {
  const arr = Array.from({ length }, (_, i) => i);
  let s = (seedNum * 2654435761 + 1013904223) >>> 0 || 1234567;
  for (let i = length - 1; i > 0; i--) {
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    const j = (s >>> 0) % (i + 1);
    const tmp = arr[i];
    arr[i] = arr[j];
    arr[j] = tmp;
  }
  // Ensure at least several tiles move noticeably during sorting
  if (length > 3 && arr.every((v, idx) => Math.abs(v - idx) <= 1)) {
    arr.reverse();
  }
  return arr;
}

export function MahjongTableCanvas({
  view,
  selectedTileId,
  highlightKind = null,
  lastDiscard,
  isDealing = false,
  dealEpoch = 0,
  onDealComplete,
  tenpaiHints,
  onSelectTile,
  onHoverTile,
  onDiscardTile,
}: MahjongTableCanvasProps) {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const appRef = useRef<Application | null>(null);
  const bgLayerRef = useRef<Container | null>(null);
  const backdropTexRef = useRef<Texture | null>(null);
  const backdropSizeRef = useRef<{ w: number; h: number }>({ w: 0, h: 0 });
  const boardLayerRef = useRef<Container | null>(null);
  const runeRingRef = useRef<Graphics | null>(null);
  const beaconRef = useRef<{ container: Container; baseY: number } | null>(null);

  const dealAnimRef = useRef<DealAnimState | null>(null);
  const handDealItemsRef = useRef<HandDealItem[]>([]);
  const handGlideItemsRef = useRef<HandGlideItem[]>([]);
  const discardFlightRef = useRef<DiscardFlightAnim | null>(null);
  const lastAnimatedDiscardKeyRef = useRef<string | null>(null);
  const prevHandPosRef = useRef<Map<TileId, { x: number; y: number }>>(new Map());
  const prevHandEpochRef = useRef<number>(-1);
  const oppDealItemsRef = useRef<OppDealItem[]>([]);
  const flowerTraysRef = useRef<Container[]>([]);

  const glowsRef = useRef<TileGlowMap>(new Map());
  const highlightedRef = useRef<TileKind | null>(null);
  const updateHighlight = (kind: TileKind | null) => {
    const previous = highlightedRef.current;
    if (previous === kind) return;
    if (previous !== null) glowsRef.current.get(previous)?.forEach((toggle) => toggle(false));
    if (kind !== null) glowsRef.current.get(kind)?.forEach((toggle) => toggle(true));
    highlightedRef.current = kind;
  };

  const latestPropsRef = useRef({
    view,
    selectedTileId,
    highlightKind,
    lastDiscard,
    isDealing,
    dealEpoch,
    onDealComplete,
    tenpaiHints,
    onSelectTile,
    onHoverTile,
    onDiscardTile,
  });

  latestPropsRef.current = {
    view,
    selectedTileId,
    highlightKind,
    lastDiscard,
    isDealing,
    dealEpoch,
    onDealComplete,
    tenpaiHints,
    onSelectTile,
    onHoverTile,
    onDiscardTile,
  };

  const applyDealFrame = (anim: DealAnimState) => {
    const t = anim.elapsedSec;

    // Trigger 4-tile batch audio cues (0.00, 0.20, 0.40, 0.60, 0.80)
    const curBatch = Math.min(anim.maxBatch, Math.floor(t / 0.2));
    if (curBatch > anim.playedBatch && t < 1.02) {
      anim.playedBatch = curBatch;
      soundEngine.playDealBatch(curBatch);
    }

    // Opponents' standing concealed tiles reveal 4 at a time
    for (const opp of oppDealItemsRef.current) {
      const start = opp.batchIdx * 0.2;
      if (t < start) {
        opp.container.visible = false;
      } else {
        opp.container.visible = true;
        const p = Math.min(1, (t - start) / 0.14);
        const ease = 1 - Math.pow(1 - p, 3);
        opp.container.alpha = ease;
        opp.container.y = opp.baseY - (1 - ease) * 14;
      }
    }

    // Seat 0's hand: Stage 1 (Deal 4x4+1) -> Stage 2 (Gather dip) -> Stage 3 (Smooth sort glide!)
    if (t >= 1.04 && !anim.playedSort) {
      anim.playedSort = true;
      soundEngine.playSortSweep();
    }

    for (const item of handDealItemsRef.current) {
      const batchStart = item.batchIdx * 0.2;
      if (t < batchStart) {
        item.container.visible = false;
      } else if (t < 1.04) {
        item.container.visible = true;
        const p = Math.min(1, (t - batchStart) / 0.16);
        const ease = 1 - Math.pow(1 - p, 3);
        item.container.alpha = ease;
        item.container.x = item.unsortedX;
        item.container.y = item.baseY - (1 - ease) * 44;
      } else if (t < 1.24) {
        item.container.visible = true;
        item.container.alpha = 1;
        const dipP = (t - 1.04) / 0.2;
        const dip = Math.sin(dipP * Math.PI);
        item.container.x = item.unsortedX + (anim.centerX - item.unsortedX) * (dip * 0.055);
        item.container.y = item.baseY + dip * 8;
      } else if (t < 1.76) {
        item.container.visible = true;
        item.container.alpha = 1;
        const sortP = Math.min(1, (t - 1.24) / 0.52);
        const ease =
          sortP < 0.5
            ? 4 * sortP * sortP * sortP
            : 1 - Math.pow(-2 * sortP + 2, 3) / 2;
        const travel = Math.abs(item.sortedX - item.unsortedX);
        const hop = Math.min(18, travel * 0.075) * Math.sin(sortP * Math.PI);
        item.container.x = item.unsortedX + (item.sortedX - item.unsortedX) * ease;
        item.container.y = item.baseY - hop;
      } else {
        item.container.visible = true;
        item.container.alpha = 1;
        item.container.x = item.sortedX;
        item.container.y = item.baseY;
      }
    }

    // Flower trays appear cleanly right after sorting completes
    if (t < 1.72) {
      for (const tray of flowerTraysRef.current) {
        tray.visible = false;
      }
    } else {
      if (!anim.playedFlower) {
        anim.playedFlower = true;
        if (anim.hasAnyFlowers) {
          soundEngine.playFlower(0);
        }
      }
      const fp = Math.min(1, (t - 1.72) / 0.18);
      for (const tray of flowerTraysRef.current) {
        tray.visible = true;
        tray.alpha = fp;
      }
    }

    if (t >= 1.92 && !anim.done) {
      anim.done = true;
      latestPropsRef.current.onDealComplete?.();
    }
  };

  const renderBoard = () => {
    const app = appRef.current;
    const bgLayer = bgLayerRef.current;
    const boardLayer = boardLayerRef.current;
    if (!app || !bgLayer || !boardLayer) return;

    const W = app.screen.width;
    const H = app.screen.height;
    if (W <= 0 || H <= 0) return;

    const proj = createTableProjection(W, H);
    const { project } = proj;
    const scale = Math.min(W / 1280, H / 800);

    // 1. Rebuild Canvas2D 2.5D backdrop texture ONLY when viewport dimensions change
    if (
      !backdropTexRef.current ||
      backdropSizeRef.current.w !== W ||
      backdropSizeRef.current.h !== H
    ) {
      bgLayer.removeChildren().forEach((c) => c.destroy({ children: true }));
      if (backdropTexRef.current) {
        backdropTexRef.current.destroy(true);
        backdropTexRef.current = null;
      }
      const backdropTex = createTableBackdropTexture(W, H);
      backdropTexRef.current = backdropTex;
      backdropSizeRef.current = { w: W, h: H };
      const backdropSprite = new Sprite(backdropTex);
      backdropSprite.width = W;
      backdropSprite.height = H;
      bgLayer.addChild(backdropSprite);
    }

    // 2. Rebuild dynamic board
    glowsRef.current.clear();
    highlightedRef.current = null;
    runeRingRef.current = null;
    beaconRef.current = null;
    handDealItemsRef.current = [];
    handGlideItemsRef.current = [];
    discardFlightRef.current = null;
    oppDealItemsRef.current = [];
    flowerTraysRef.current = [];
    boardLayer.removeChildren().forEach((c) => c.destroy({ children: true }));

    const {
      view: curView,
      selectedTileId: curSelected,
      highlightKind: curHighlightKind,
      lastDiscard: curLastDiscard,
      isDealing: curIsDealing,
      dealEpoch: curDealEpoch,
      tenpaiHints: curHints,
    } = latestPropsRef.current;

    if (curIsDealing) {
      if (!dealAnimRef.current || dealAnimRef.current.epoch !== curDealEpoch) {
        const hasAnyFlowers = curView.players.some((p) => p.flowers.length > 0);
        dealAnimRef.current = {
          epoch: curDealEpoch,
          elapsedSec: 0,
          maxBatch: Math.floor((curView.hand.length - 1) / 4),
          playedBatch: -1,
          playedSort: false,
          playedFlower: false,
          hasAnyFlowers,
          centerX: W * 0.5,
          done: false,
        };
      } else {
        dealAnimRef.current.centerX = W * 0.5;
      }
    } else {
      dealAnimRef.current = null;
    }

    // Central glowing elliptical astrolabe compass
    const compPos = project(0, -0.05);
    const compRx = 90 * scale;
    const compRy = 64 * scale;

    const compassContainer = new Container();
    compassContainer.position.set(compPos.x, compPos.y);

    const compSprite = new Sprite(getCompassTexture());
    compSprite.anchor.set(0.5);
    compSprite.width = compRx * 2.75;
    compSprite.height = compRy * 2.75;
    compassContainer.addChild(compSprite);

    const runeContainer = new Container();
    runeContainer.scale.set(1, compRy / compRx);
    const runeG = new Graphics();
    for (let i = 0; i < 12; i++) {
      const a0 = (i * Math.PI * 2) / 12;
      runeG
        .arc(0, 0, compRx * 0.54, a0, a0 + 0.28)
        .stroke({ width: 1.8, color: 0xfde047, alpha: 0.45 });
    }
    runeContainer.addChild(runeG);
    compassContainer.addChild(runeContainer);
    runeRingRef.current = runeG;

    const compassCenterText = new Text({
      text: `${WIND_CHARS[curView.prevailingWind]}風圈\n餘 ${curView.remainingTiles}`,
      style: {
        fontFamily: 'Noto Sans TC, sans-serif',
        fontSize: Math.max(11, Math.round(13.5 * scale)),
        fontWeight: '800',
        fill: 0xf0fdff,
        align: 'center',
        dropShadow: { color: 0x03131a, blur: 4, distance: 1 },
      },
    });
    compassCenterText.anchor.set(0.5);
    compassContainer.addChild(compassCenterText);

    const windCoords: Array<[number, number]> = [
      [0, compRy * 0.79],
      [compRx * 0.81, 0],
      [0, -compRy * 0.79],
      [-compRx * 0.81, 0],
    ];
    const seatTurnAngles = [Math.PI / 2, 0, -Math.PI / 2, Math.PI] as const;

    const mySeat = curView.viewerSeat;
    const toRelSeat = (abs: Seat): Seat => ((abs - mySeat + 4) % 4) as Seat;
    const toAbsSeat = (rel: Seat): Seat => ((mySeat + rel) % 4) as Seat;

    if (curView.phase !== 'round_over' && !curIsDealing) {
      const turnArc = new Graphics();
      const ang = seatTurnAngles[toRelSeat(curView.turn)];
      turnArc
        .arc(0, 0, compRx * 1.04, ang - 0.56, ang + 0.56)
        .stroke({ width: 6, color: 0xfde047, alpha: 0.94 });
      turnArc.scale.set(1, compRy / compRx);
      compassContainer.addChild(turnArc);
    }

    for (let rel = 0; rel < 4; rel++) {
      const absSeat = toAbsSeat(rel as Seat);
      const seatWind = (absSeat - curView.dealer + 4) % 4;
      const isTurn = !curIsDealing && curView.turn === absSeat && curView.phase !== 'round_over';
      const [wx, wy] = windCoords[rel];
      const wTxt = new Text({
        text: WIND_CHARS[seatWind],
        style: {
          fontFamily: 'Noto Serif TC, Noto Sans TC, serif',
          fontSize: Math.max(13, Math.round(16.5 * scale)),
          fontWeight: '900',
          fill: isTurn ? 0xfde047 : 0x99eef2,
          dropShadow: { color: 0x04151c, blur: 4, distance: 1 },
        },
      });
      wTxt.anchor.set(0.5);
      wTxt.position.set(wx, wy);
      compassContainer.addChild(wTxt);
    }
    boardLayer.addChild(compassContainer);

    // 3. Realistic 4-Wall Ring
    const reservedStacks = Math.ceil((curView.config.reservedWallTiles ?? 16) / 2);
    const liveStacks = Math.max(0, Math.ceil(curView.remainingTiles / 2));
    const physicalStacks = Math.min(38, reservedStacks + liveStacks);

    const topStacks = Math.min(12, physicalStacks);
    const rightStacks = Math.min(9, Math.max(0, physicalStacks - 12));
    const leftStacks = Math.min(9, Math.max(0, physicalStacks - 21));
    const botStacks = Math.min(8, Math.max(0, physicalStacks - 30));

    const hBrickW = Math.max(18, Math.round(23.5 * scale));
    const hBrickH = Math.max(14, Math.round(18 * scale));

    if (topStacks > 0) {
      const topAnchor = project(-0.34, -0.71);
      const topBar = createHorizontalWallBar(topStacks, hBrickW * 0.84, hBrickH * 0.84);
      topBar.position.set(topAnchor.x, topAnchor.y - hBrickH * 0.44);
      boardLayer.addChild(topBar);
    }

    const drawAnchoredSlantedWall = (u: number, count: number) => {
      if (count <= 0) return;
      const pTop = project(u, -0.44);
      const pBot = project(u, 0.44);
      const dx = pBot.x - pTop.x;
      const dy = pBot.y - pTop.y;
      const len = Math.hypot(dx, dy) || 1;
      const ux = dx / len;
      const uy = dy / len;

      const sBrickW = Math.max(20, Math.round(26 * scale));
      const sBrickH = Math.max(14, Math.round(18 * scale));
      const step = sBrickH * 0.82;

      for (let i = 0; i < count; i++) {
        const dist = i * step;
        const t = Math.min(1, dist / len);
        const pScale = 0.82 + 0.18 * t;
        const w = sBrickW * pScale;
        const h = sBrickH * pScale;
        const bx = pTop.x + ux * dist;
        const by = pTop.y + uy * dist;
        const brick = createWallBrick(w, h);
        brick.position.set(bx - w / 2, by - h / 2);
        boardLayer.addChild(brick);
      }
    };

    drawAnchoredSlantedWall(-0.73, leftStacks);
    drawAnchoredSlantedWall(0.73, rightStacks);

    if (botStacks > 0) {
      const botStart = project(-0.56, 0.62);
      const botBar = createHorizontalWallBar(botStacks, hBrickW, hBrickH);
      botBar.position.set(botStart.x, botStart.y - hBrickH * 0.5);
      boardLayer.addChild(botBar);
    }

    // 4. 4-Way Oriented Discard Rivers + Animated Golden Beacon on Latest Discard
    const activeTargetSeat =
      curView.phase === 'claim_window' && curView.pendingClaim
        ? curView.pendingClaim.fromSeat
        : curLastDiscard?.seat;

    const uTileW = Math.max(23, Math.round(29 * scale));
    const uTileH = Math.max(31, Math.round(39 * scale));
    const uDepth = Math.max(3, Math.round(4 * scale));

    let latestTileGlobalPos: { x: number; y: number } | null = null;

    const attachDiscardFlight = (
      tileContainer: Container,
      relSeat: Seat,
      absSeat: Seat,
      tileId: TileId,
      discardCount: number,
      toX: number,
      toY: number,
      boxW: number,
      boxH: number,
    ) => {
      if (curIsDealing) return;
      const key = `${curDealEpoch}:${absSeat}:${discardCount}:${tileId}`;
      if (lastAnimatedDiscardKeyRef.current === key) return;
      lastAnimatedDiscardKeyRef.current = key;

      let fromX = toX;
      let fromY = toY;
      if (relSeat === 0) {
        const prev = prevHandPosRef.current.get(tileId);
        if (prev) {
          fromX = prev.x;
          fromY = prev.y;
        } else {
          fromX = W * 0.5 - boxW / 2;
          fromY = H - 78;
        }
      } else if (relSeat === 2) {
        const p = project(0, -0.84);
        fromX = p.x - boxW / 2;
        fromY = p.y - boxH / 2;
      } else if (relSeat === 1) {
        const p = project(0.84, 0);
        fromX = p.x - boxW / 2;
        fromY = p.y - boxH / 2;
      } else {
        const p = project(-0.84, 0);
        fromX = p.x - boxW / 2;
        fromY = p.y - boxH / 2;
      }

      const ripple = new Graphics();
      ripple.position.set(toX + boxW / 2, toY + boxH / 2);
      ripple.visible = false;
      boardLayer.addChild(ripple);

      tileContainer.position.set(fromX, fromY);
      tileContainer.scale.set(1.16);
      discardFlightRef.current = {
        container: tileContainer,
        fromX,
        fromY,
        toX,
        toY,
        elapsed: 0,
        duration: 0.2,
        ripple,
        rippleDuration: 0.28,
        rippleElapsed: 0,
        landed: false,
      };
    };

    // Relative Seat 0 (Bottom)
    {
      const absSeat = toAbsSeat(0);
      const discards = curView.players[absSeat].discards;
      const cols = 6;
      const stepX = uTileW + 2;
      const stepY = uTileH + 3;
      const originX = compPos.x - (cols * stepX) / 2;
      const originY = compPos.y + compRy + 16 * scale;
      const river = new Container();

      discards.forEach((tileId, idx) => {
        const col = idx % cols;
        const row = Math.floor(idx / cols);
        const isLatest = activeTargetSeat === absSeat && idx === discards.length - 1;
        const { container, boxW, boxH } = createOrientedFlatTile(tileId, uTileW, uTileH, uDepth, 0, {
          highlighted: isLatest,
          glows: glowsRef.current,
        });
        const tx = originX + col * stepX;
        const ty = originY + row * stepY;
        container.position.set(tx, ty);
        river.addChild(container);
        if (isLatest) {
          latestTileGlobalPos = { x: tx + boxW / 2, y: ty - 8 };
          attachDiscardFlight(container, 0, absSeat, tileId, discards.length, tx, ty, boxW, boxH);
        }
      });
      boardLayer.addChild(river);
    }

    // Relative Seat 2 (Top)
    {
      const absSeat = toAbsSeat(2);
      const discards = curView.players[absSeat].discards;
      const cols = 6;
      const tW = Math.round(uTileW * 0.9);
      const tH = Math.round(uTileH * 0.9);
      const stepX = tW + 2;
      const stepY = tH + 2.5;
      const rightOriginX = compPos.x + (cols * stepX) / 2 - tW;
      const baseRowY = compPos.y - compRy - tH - 16 * scale;

      const items = discards.map((tileId, idx) => ({
        tileId,
        idx,
        col: idx % cols,
        row: Math.floor(idx / cols),
      }));
      items.sort((a, b) => b.row - a.row);

      const river = new Container();
      for (const item of items) {
        const isLatest = activeTargetSeat === absSeat && item.idx === discards.length - 1;
        const { container, boxW, boxH } = createOrientedFlatTile(
          item.tileId,
          tW,
          tH,
          uDepth,
          2,
          { highlighted: isLatest, glows: glowsRef.current },
        );
        const tx = rightOriginX - item.col * stepX;
        const ty = baseRowY - item.row * stepY;
        container.position.set(tx, ty);
        river.addChild(container);
        if (isLatest) {
          latestTileGlobalPos = { x: tx + boxW / 2, y: ty - 8 };
          attachDiscardFlight(
            container,
            2,
            absSeat,
            item.tileId,
            discards.length,
            tx,
            ty,
            boxW,
            boxH,
          );
        }
      }
      boardLayer.addChild(river);
    }

    // Relative Seat 1 (Right)
    {
      const absSeat = toAbsSeat(1);
      const discards = curView.players[absSeat].discards;
      const rowsPerCol = 6;
      const sW = Math.round(uTileW * 0.94);
      const sH = Math.round(uTileH * 0.94);
      const boxW = sH;
      const boxH = sW;
      const stepX = boxW + 2.5;
      const stepY = boxH + 1.5;
      const originX = compPos.x + compRx + 24 * scale;
      const bottomOriginY = compPos.y + (rowsPerCol * stepY) / 2 - boxH;

      const items = discards.map((tileId, idx) => ({
        tileId,
        idx,
        r: idx % rowsPerCol,
        c: Math.floor(idx / rowsPerCol),
      }));
      items.sort((a, b) => b.r - a.r || a.c - b.c);

      const river = new Container();
      for (const item of items) {
        const isLatest = activeTargetSeat === absSeat && item.idx === discards.length - 1;
        const { container } = createOrientedFlatTile(item.tileId, sW, sH, uDepth, 1, {
          highlighted: isLatest,
          glows: glowsRef.current,
        });
        const tx = originX + item.c * stepX;
        const ty = bottomOriginY - item.r * stepY;
        container.position.set(tx, ty);
        river.addChild(container);
        if (isLatest) {
          latestTileGlobalPos = { x: tx + boxW / 2, y: ty - 8 };
          attachDiscardFlight(
            container,
            1,
            absSeat,
            item.tileId,
            discards.length,
            tx,
            ty,
            boxW,
            boxH,
          );
        }
      }
      boardLayer.addChild(river);
    }

    // Relative Seat 3 (Left)
    {
      const absSeat = toAbsSeat(3);
      const discards = curView.players[absSeat].discards;
      const rowsPerCol = 6;
      const sW = Math.round(uTileW * 0.94);
      const sH = Math.round(uTileH * 0.94);
      const boxW = sH;
      const boxH = sW;
      const stepX = boxW + 2.5;
      const stepY = boxH + 1.5;
      const originX = compPos.x - compRx - 24 * scale - boxW;
      const topOriginY = compPos.y - (rowsPerCol * stepY) / 2;

      const river = new Container();
      discards.forEach((tileId, idx) => {
        const r = idx % rowsPerCol;
        const c = Math.floor(idx / rowsPerCol);
        const isLatest = activeTargetSeat === absSeat && idx === discards.length - 1;
        const { container } = createOrientedFlatTile(tileId, sW, sH, uDepth, 3, {
          highlighted: isLatest,
          glows: glowsRef.current,
        });
        const tx = originX - c * stepX;
        const ty = topOriginY + r * stepY;
        container.position.set(tx, ty);
        river.addChild(container);
        if (isLatest) {
          latestTileGlobalPos = { x: tx + boxW / 2, y: ty - 8 };
          attachDiscardFlight(container, 3, absSeat, tileId, discards.length, tx, ty, boxW, boxH);
        }
      });
      boardLayer.addChild(river);
    }

    // 5. Opponents' 3D Standing Concealed Hands (anchored to stable meld-adjusted slot count)
    {
      const p2 = curView.players[toAbsSeat(2)];
      const topTileW = Math.max(19, Math.round(24 * scale));
      const topTileH = Math.max(27, Math.round(34 * scale));
      const topStep = topTileW - 0.8;
      const topCenter = project(0, -0.89);
      const baseTopSlots = Math.max(1, 16 - p2.melds.length * 3);
      const startX = topCenter.x - (baseTopSlots * topStep) / 2;
      const baseY = topCenter.y - topTileH / 2;
      for (let i = 0; i < p2.handCount; i++) {
        const extraGap = i >= baseTopSlots ? Math.round(topTileW * 0.35) : 0;
        const t =
          curView.phase === 'round_over' && p2.hand
            ? createOrientedFlatTile(p2.hand[i], topTileW, topTileH, 4, 2).container
            : createTopStandingBackTile(topTileW, topTileH);
        t.position.set(startX + i * topStep + extraGap, baseY);
        boardLayer.addChild(t);
        if (curIsDealing) {
          oppDealItemsRef.current.push({
            container: t,
            baseY,
            batchIdx: Math.floor(i / 4),
          });
        }
      }
    }

    for (const relSide of [3, 1] as const) {
      const p = curView.players[toAbsSeat(relSide)];
      const uSide = relSide === 3 ? -0.895 : 0.895;
      const pTop = project(uSide, -0.58);
      const pBot = project(uSide, 0.5);
      const dx = pBot.x - pTop.x;
      const dy = pBot.y - pTop.y;
      const len = Math.hypot(dx, dy) || 1;
      const ux = dx / len;
      const uy = dy / len;

      const sTileW = Math.max(21, Math.round(26 * scale));
      const sTileH = Math.max(14, Math.round(18 * scale));
      const step = sTileH * 0.84;
      const baseSideSlots = Math.max(1, 16 - p.melds.length * 3);
      const startOffset = Math.max(0, (len - baseSideSlots * step) / 2);

      for (let i = 0; i < p.handCount; i++) {
        const extraGap = i >= baseSideSlots ? Math.round(step * 0.45) : 0;
        const dist = startOffset + i * step + extraGap;
        const pScale = 0.8 + 0.2 * (dist / len);
        const w = Math.round(sTileW * pScale);
        const h = Math.round(sTileH * pScale);
        const baseY = pTop.y + uy * dist - h / 2;
        const t =
          curView.phase === 'round_over' && p.hand
            ? createOrientedFlatTile(p.hand[i], h * 1.15, w * 1.15, 3, relSide).container
            : createSideStandingTile(w, h, relSide === 3 ? 'left' : 'right');
        t.position.set(pTop.x + ux * dist - w / 2, baseY);
        boardLayer.addChild(t);
        if (curIsDealing) {
          oppDealItemsRef.current.push({
            container: t,
            baseY,
            batchIdx: Math.floor(i / 4),
          });
        }
      }
    }

    // 6. Enlarged, Upright, Framed Melds & Flowers on Table for Relative Seats 1, 2, 3
    const oppMeldW = Math.max(28, Math.round(35 * scale));
    const oppMeldH = Math.max(39, Math.round(48 * scale));

    for (const relSeat of [1, 2, 3] as Seat[]) {
      const p = curView.players[toAbsSeat(relSeat)];
      if (p.melds.length === 0 && p.flowers.length === 0) continue;

      const tray = new Container();
      const tilesLayer = new Container();
      let xCursor = 6;
      let maxRowW = 0;
      let yCursor = 6;

      // For side seats (1 & 3), wrap multiple melds vertically so they stay big & clear without running off table!
      const wrapPerMeld = relSeat === 1 || relSeat === 3;

      for (const meld of p.melds) {
        if (wrapPerMeld && xCursor > 6) {
          maxRowW = Math.max(maxRowW, xCursor);
          xCursor = 6;
          yCursor += oppMeldH + 8;
        }
        for (const id of meld.tiles) {
          const isClaimed = id !== null && id === meld.claimedTile;
          const { container, boxW } = createOrientedFlatTile(
            id,
            oppMeldW,
            oppMeldH,
            4,
            0,
            { highlighted: isClaimed, glows: glowsRef.current },
          );
          container.position.set(xCursor, yCursor);
          tilesLayer.addChild(container);
          xCursor += boxW + 2;
        }
        xCursor += 8;
      }

      if (p.flowers.length > 0) {
        if (wrapPerMeld && p.melds.length > 0) {
          maxRowW = Math.max(maxRowW, xCursor);
          xCursor = 6;
          yCursor += oppMeldH + 8;
        }
        const flW = Math.round(oppMeldW * 0.86);
        const flH = Math.round(oppMeldH * 0.86);
        for (const fl of p.flowers) {
          const { container, boxW } = createOrientedFlatTile(fl, flW, flH, 3, 0);
          container.position.set(xCursor, yCursor + (oppMeldH - flH) * 0.5);
          tilesLayer.addChild(container);
          xCursor += boxW + 2;
        }
        xCursor += 4;
      }

      const totalW = Math.max(maxRowW, xCursor) + 2;
      const totalH = yCursor + oppMeldH + 8;

      // High-contrast dark jade + gold-trimmed tray plate behind opponent melds
      const plate = new Graphics();
      plate
        .roundRect(0, 0, totalW, totalH, 10)
        .fill({ color: 0x071a22, alpha: 0.76 })
        .stroke({ width: 1.5, color: 0xf2c464, alpha: 0.62 });
      tray.addChild(plate, tilesLayer);

      if (relSeat === 2) {
        const anchor = project(0.84, -0.85);
        tray.position.set(anchor.x - totalW, anchor.y - totalH * 0.35);
      } else if (relSeat === 3) {
        const anchor = project(-0.83, 0.62);
        tray.position.set(anchor.x, anchor.y - totalH + oppMeldH * 0.6);
      } else {
        const anchor = project(0.83, 0.52);
        tray.position.set(anchor.x - totalW, anchor.y - totalH + oppMeldH * 0.6);
      }
      boardLayer.addChild(tray);
      if (curIsDealing) {
        flowerTraysRef.current.push(tray);
      }
    }

    // 7. Bottom Human Player Hand (viewerSeat) + Bottom-Right Melds & Flowers
    const p0 = curView.players[mySeat];
    const hasBottomRightTray = p0.melds.length > 0 || p0.flowers.length > 0;
    const isPortraitMobile = W < 680 && H > W;
    const isShortLandscape = H <= 500 && W > H;

    const rawHand = curView.hand;
    const isHumanDiscardTurn =
      !curIsDealing && curView.phase === 'self_action' && curView.turn === mySeat;
    const isHumanActiveTurn = curView.phase === 'self_action' && curView.turn === mySeat;
    const drawnTileId =
      isHumanActiveTurn &&
      curView.lastDrawnTile !== null &&
      rawHand.includes(curView.lastDrawnTile)
        ? curView.lastDrawnTile
        : null;
    const hand =
      drawnTileId !== null
        ? [...rawHand.filter((id) => id !== drawnTileId), drawnTileId]
        : rawHand;

    let trayWidth = 0;
    let p0MeldH = Math.max(30, Math.round(45 * scale));
    const p0Tray = new Container();
    if (hasBottomRightTray) {
      const p0MeldW = isPortraitMobile
        ? Math.max(22, Math.round(W * 0.064))
        : Math.max(24, Math.round(33 * scale));
      p0MeldH = Math.round(p0MeldW * 1.36);
      for (const meld of p0.melds) {
        for (const id of meld.tiles) {
          const { container, boxW } = createOrientedFlatTile(id, p0MeldW, p0MeldH, 4, 0, {
            glows: glowsRef.current,
          });
          container.position.set(trayWidth, 0);
          p0Tray.addChild(container);
          trayWidth += boxW + 1.5;
        }
        trayWidth += 7;
      }
      for (const fl of p0.flowers) {
        const { container, boxW } = createOrientedFlatTile(fl, p0MeldW, p0MeldH, 4, 0);
        container.position.set(trayWidth, 0);
        p0Tray.addChild(container);
        trayWidth += boxW + 1.5;
      }
      if (!isPortraitMobile) {
        p0Tray.position.set(
          W - Math.max(16, 40 * scale) - trayWidth,
          H - p0MeldH - (isShortLandscape ? 8 : Math.max(16, 22 * scale)),
        );
        boardLayer.addChild(p0Tray);
        if (curIsDealing) {
          flowerTraysRef.current.push(p0Tray);
        }
      }
    }

    // Anchor tile size and left edge to the full (standing + 1 drawn slot) budget so
    // drawing/discarding (16 <-> 17 tiles) NEVER resizes or shifts the standing hand!
    const standingSlots = Math.max(1, 16 - p0.melds.length * 3);
    const fullSlotCount = Math.max(standingSlots + 1, hand.length);
    const handGap = 1.5;

    let handDims: { w: number; h: number; depth: number };
    let handX = 0;
    let handY = 0;
    let drawnGap = 0;
    let portraitTopRowCount = 0;
    let portraitRowGap = 0;

    if (isPortraitMobile) {
      // 2-row thumb-friendly hand layout on narrow portrait phones (zero horizontal overflow!)
      portraitTopRowCount = Math.min(9, Math.ceil(fullSlotCount / 2));
      const maxCols = Math.max(portraitTopRowCount, fullSlotCount - portraitTopRowCount);
      const stableDrawnGap = 10;
      drawnGap = drawnTileId !== null ? stableDrawnGap : 0;
      const rawTileW = Math.min(
        46,
        Math.max(28, Math.floor((W - 22 - stableDrawnGap) / Math.max(1, maxCols)) - 2),
      );
      handDims = {
        w: rawTileW,
        h: Math.round(rawTileW * 1.38),
        depth: Math.max(4, Math.round(rawTileW * 0.14)),
      };
      portraitRowGap = 8;
      const rowTotalW = maxCols * (handDims.w + handGap) + stableDrawnGap;
      handX = Math.max(8, (W - rowTotalW) * 0.5);
      handY = H - handDims.h - 14;

      // Place player's melds/flowers tray cleanly above row 0 on portrait mobile
      if (hasBottomRightTray) {
        const topRowY = handY - handDims.h - portraitRowGap;
        p0Tray.position.set(Math.max(8, W - 12 - trayWidth), topRowY - p0MeldH - 10);
        boardLayer.addChild(p0Tray);
        if (curIsDealing) {
          flowerTraysRef.current.push(p0Tray);
        }
      }
    } else {
      const reservedRight = hasBottomRightTray ? trayWidth + (isShortLandscape ? 18 : 48 * scale) : 24;
      const availableW = Math.max(260, W - 24 - reservedRight);
      const stableDrawnGap = isShortLandscape ? 9 : Math.max(10, Math.round(15 * scale));
      drawnGap = drawnTileId !== null ? stableDrawnGap : 0;
      const rawTileW = Math.min(
        54,
        Math.max(24, Math.floor((availableW - 16 - stableDrawnGap) / fullSlotCount) - 2),
      );
      handDims = {
        w: rawTileW,
        h: Math.round(rawTileW * 1.38),
        depth: Math.max(4, Math.round(rawTileW * 0.14)),
      };
      const stableTotalW = fullSlotCount * (handDims.w + handGap) + stableDrawnGap;
      handX = hasBottomRightTray
        ? Math.max(12, (W - reservedRight - stableTotalW) * 0.5)
        : (W - stableTotalW) * 0.5;
      handY = H - handDims.h - (isShortLandscape ? 8 : Math.max(16, Math.round(20 * scale)));
    }

    // Reset previous hand positions on a brand-new deal round
    if (curIsDealing || prevHandEpochRef.current !== curDealEpoch) {
      prevHandPosRef.current.clear();
      prevHandEpochRef.current = curDealEpoch;
    }
    const nextHandPositions = new Map<TileId, { x: number; y: number }>();

    // Scrambled initial deal positions (keep 17th extra dealer tile in batch 4 if present, or scramble all 16 + extra 17th!)
    const mainCount = drawnTileId !== null ? hand.length - 1 : hand.length;
    const scrambledMain = curIsDealing ? makeScrambledSlots(mainCount, curDealEpoch) : [];

    hand.forEach((tileId, idx) => {
      const isSelected = !curIsDealing && curSelected === tileId;
      const isNewlyDrawn = drawnTileId !== null && idx === hand.length - 1;
      const hasTenpai = isHumanDiscardTurn && curHints.has(tileId);
      const tile = createFaceTile(tileId, handDims, {
        selected: isSelected,
        highlighted: isNewlyDrawn && !isSelected,
        tenpaiHint: hasTenpai,
        standing: true,
      });

      let sortedX: number;
      let tileRestY: number;
      if (isPortraitMobile) {
        const isTopRow = idx < portraitTopRowCount;
        const col = isTopRow ? idx : idx - portraitTopRowCount;
        sortedX = handX + col * (handDims.w + handGap) + (isNewlyDrawn ? drawnGap : 0);
        tileRestY = isTopRow ? handY - handDims.h - portraitRowGap : handY;
      } else {
        sortedX = handX + idx * (handDims.w + handGap) + (isNewlyDrawn ? drawnGap : 0);
        tileRestY = handY;
      }

      const baseY = tileRestY - (isSelected ? (isPortraitMobile ? 14 : 18) : 0);
      tile.position.set(sortedX, baseY);
      nextHandPositions.set(tileId, { x: sortedX, y: tileRestY });

      if (curIsDealing) {
        const unsortedSlot = isNewlyDrawn ? idx : scrambledMain[idx];
        let unsortedX: number;
        if (isPortraitMobile) {
          const uCol =
            unsortedSlot < portraitTopRowCount
              ? unsortedSlot
              : unsortedSlot - portraitTopRowCount;
          unsortedX =
            handX +
            uCol * (handDims.w + handGap) +
            (isNewlyDrawn ? Math.round(drawnGap * 0.5) : 0);
        } else {
          unsortedX =
            handX +
            unsortedSlot * (handDims.w + handGap) +
            (isNewlyDrawn ? Math.round(drawnGap * 0.5) : 0);
        }
        handDealItemsRef.current.push({
          container: tile,
          unsortedX,
          sortedX,
          baseY,
          batchIdx: Math.floor(unsortedSlot / 4),
        });
      } else {
        const prevPos = prevHandPosRef.current.get(tileId);
        if (
          prevPos &&
          (Math.abs(prevPos.x - sortedX) > 2 || Math.abs(prevPos.y - tileRestY) > 2)
        ) {
          const travel = Math.hypot(sortedX - prevPos.x, tileRestY - prevPos.y);
          tile.x = prevPos.x;
          tile.y = prevPos.y;
          handGlideItemsRef.current.push({
            container: tile,
            fromX: prevPos.x,
            toX: sortedX,
            fromY: prevPos.y,
            toY: baseY,
            fromAlpha: 1,
            elapsed: 0,
            duration: travel > handDims.w * 2 ? 0.22 : 0.16,
            arcHeight: travel > handDims.w * 2 ? 10 : 0,
          });
        } else if (!prevPos && isNewlyDrawn && prevHandPosRef.current.size > 0) {
          tile.y = baseY - 24;
          tile.alpha = 0;
          handGlideItemsRef.current.push({
            container: tile,
            fromX: sortedX,
            toX: sortedX,
            fromY: baseY - 24,
            toY: baseY,
            fromAlpha: 0,
            elapsed: 0,
            duration: 0.18,
            arcHeight: 0,
          });
        }
      }

      if (!curIsDealing && isHumanDiscardTurn) {
        tile.eventMode = 'static';
        tile.cursor = 'pointer';

        let dragStartY: number | null = null;
        let didDragDiscard = false;

        tile.on('pointerover', () => {
          latestPropsRef.current.onHoverTile?.(tileId);
          if (latestPropsRef.current.selectedTileId !== tileId) {
            soundEngine.playTileHover();
            tile.y = tileRestY - 9;
          }
        });

        tile.on('pointerout', () => {
          latestPropsRef.current.onHoverTile?.(null);
          dragStartY = null;
          if (latestPropsRef.current.selectedTileId !== tileId) {
            tile.y = tileRestY;
          }
        });

        tile.on('pointerdown', (e) => {
          soundEngine.unlock();
          dragStartY = e.global.y;
          didDragDiscard = false;
        });

        tile.on('pointermove', (e) => {
          if (dragStartY !== null && !didDragDiscard) {
            const dy = dragStartY - e.global.y;
            if (dy > 24) {
              didDragDiscard = true;
              dragStartY = null;
              latestPropsRef.current.onDiscardTile(tileId);
            }
          }
        });

        tile.on('pointertap', () => {
          if (didDragDiscard) return;
          if (latestPropsRef.current.selectedTileId === tileId) {
            latestPropsRef.current.onDiscardTile(tileId);
          } else {
            soundEngine.playTileSelect();
            latestPropsRef.current.onSelectTile(tileId);
          }
        });
      }

      boardLayer.addChild(tile);
    });

    if (!curIsDealing) {
      prevHandPosRef.current = nextHandPositions;
    }

    // 8. Floating animated golden-cyan beacon pointer above the latest discarded tile
    if (latestTileGlobalPos && curView.phase !== 'round_over') {
      const pos: { x: number; y: number } = latestTileGlobalPos;
      const beacon = new Container();
      const bg = new Graphics();
      bg.poly([-7, -14, 7, -14, 0, -2])
        .fill(0xfde047)
        .stroke({ width: 1.5, color: 0x09202a });
      bg.circle(0, -17, 3.2).fill(0x5be0e5);
      beacon.addChild(bg);
      beacon.position.set(pos.x, pos.y);
      boardLayer.addChild(beacon);
      beaconRef.current = { container: beacon, baseY: pos.y };
    }

    updateHighlight(curHighlightKind);
    if (dealAnimRef.current) {
      applyDealFrame(dealAnimRef.current);
    }
  };

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;

    let cancelled = false;
    const app = new Application();
    let detach: (() => void) | undefined;

    const dispose = () => {
      if (cancelled) return;
      cancelled = true;
      detach?.();
      glowsRef.current.clear();
      highlightedRef.current = null;
      handGlideItemsRef.current = [];
      discardFlightRef.current = null;
      lastAnimatedDiscardKeyRef.current = null;
      prevHandPosRef.current.clear();
      bgLayerRef.current = null;
      boardLayerRef.current = null;
      runeRingRef.current = null;
      beaconRef.current = null;
      dealAnimRef.current = null;
      handDealItemsRef.current = [];
      oppDealItemsRef.current = [];
      flowerTraysRef.current = [];
      if (appRef.current === app) {
        appRef.current = null;
        app.destroy(true, { children: true });
        backdropTexRef.current?.destroy(true);
        backdropTexRef.current = null;
        backdropSizeRef.current = { w: 0, h: 0 };
        if (--activeTables === 0) {
          releaseTileTextures();
          releaseCompassTexture();
        }
      }
    };

    (async () => {
      await app.init({
        resizeTo: host,
        antialias: true,
        backgroundAlpha: 0,
        resolution: window.devicePixelRatio || 1,
        autoDensity: true,
      });

      if (cancelled) {
        app.destroy(true, { children: true });
        return;
      }

      activeTables++;
      appRef.current = app;
      host.appendChild(app.canvas);

      const bgLayer = new Container();
      const boardLayer = new Container();
      const sakuraLayer = new Container();
      app.stage.addChild(bgLayer, boardLayer, sakuraLayer);

      bgLayerRef.current = bgLayer;
      boardLayerRef.current = boardLayer;

      const particles: AmbientParticle[] = [];
      for (let i = 0; i < 22; i++) {
        const g = new Graphics();
        if (i % 3 === 0) {
          g.circle(0, 0, 3.6).fill({ color: 0xfde047, alpha: 0.24 });
          g.circle(0, 0, 1.5).fill({ color: 0xfef9c3, alpha: 0.78 });
        } else {
          g.ellipse(0, 0, 5.8, 2.9).fill({ color: 0xfbcfe8, alpha: 0.54 });
        }
        const x = Math.random() * Math.max(800, app.screen.width);
        const y = Math.random() * Math.max(500, app.screen.height);
        g.position.set(x, y);
        sakuraLayer.addChild(g);
        particles.push({
          g,
          x,
          y,
          vx: 0.22 + Math.random() * 0.4,
          vy: 0.26 + Math.random() * 0.4,
          rot: Math.random() * Math.PI * 2,
          vrot: (Math.random() - 0.5) * 0.028,
        });
      }

      let tickTime = 0;
      const animate = (ticker: Ticker) => {
        tickTime += 1;
        const w = app.screen.width;
        const h = app.screen.height;
        for (const p of particles) {
          p.x += p.vx;
          p.y += p.vy;
          p.rot += p.vrot;
          if (p.y > h + 16) {
            p.y = -12;
            p.x = Math.random() * w;
          }
          if (p.x > w + 16) p.x = -12;
          p.g.position.set(p.x, p.y);
          p.g.rotation = p.rot;
        }

        if (runeRingRef.current) {
          runeRingRef.current.rotation += 0.0035;
        }
        if (beaconRef.current) {
          beaconRef.current.container.y =
            beaconRef.current.baseY + Math.sin(tickTime * 0.11) * 4;
        }

        if (dealAnimRef.current && !dealAnimRef.current.done) {
          const dtSec = Math.min(0.05, ticker.deltaMS / 1000);
          dealAnimRef.current.elapsedSec += dtSec;
          applyDealFrame(dealAnimRef.current);
        }

        if (handGlideItemsRef.current.length > 0) {
          const dtSec = Math.min(0.05, ticker.deltaMS / 1000);
          let anyActive = false;
          for (const g of handGlideItemsRef.current) {
            if (g.elapsed >= g.duration) continue;
            g.elapsed = Math.min(g.duration, g.elapsed + dtSec);
            const p = g.elapsed / g.duration;
            const ease = 1 - Math.pow(1 - p, 3);
            g.container.x = g.fromX + (g.toX - g.fromX) * ease;
            g.container.y =
              g.fromY + (g.toY - g.fromY) * ease - g.arcHeight * Math.sin(p * Math.PI);
            g.container.alpha = g.fromAlpha + (1 - g.fromAlpha) * ease;
            if (g.elapsed < g.duration) anyActive = true;
          }
          if (!anyActive) {
            handGlideItemsRef.current = [];
          }
        }

        if (discardFlightRef.current) {
          const dtSec = Math.min(0.05, ticker.deltaMS / 1000);
          const f = discardFlightRef.current;
          if (!f.landed) {
            f.elapsed = Math.min(f.duration, f.elapsed + dtSec);
            const p = f.elapsed / f.duration;
            const ease = 1 - Math.pow(1 - p, 3);
            const arc = 22 * Math.sin(p * Math.PI);
            f.container.x = f.fromX + (f.toX - f.fromX) * ease;
            f.container.y = f.fromY + (f.toY - f.fromY) * ease - arc;
            f.container.scale.set(1.16 - 0.16 * ease);
            if (f.elapsed >= f.duration) {
              f.landed = true;
              f.container.scale.set(1);
              f.ripple.visible = true;
            }
          } else {
            f.rippleElapsed = Math.min(f.rippleDuration, f.rippleElapsed + dtSec);
            const rp = f.rippleElapsed / f.rippleDuration;
            f.ripple.clear();
            f.ripple
              .circle(0, 0, 8 + rp * 26)
              .stroke({ width: 2.4 * (1 - rp), color: 0xfde047, alpha: 0.85 * (1 - rp) });
            if (f.rippleElapsed >= f.rippleDuration) {
              f.ripple.visible = false;
              discardFlightRef.current = null;
            }
          }
        }
      };

      app.ticker.add(animate);
      app.renderer.on('resize', renderBoard);
      detach = () => {
        app.renderer.off('resize', renderBoard);
        app.ticker.remove(animate);
      };
      renderBoard();
    })().catch((error) => {
      if (!cancelled) {
        dispose();
        console.error('牌桌初始化失敗', error);
      }
    });

    return dispose;
  }, []);

  useEffect(() => {
    renderBoard();
  }, [view, selectedTileId, lastDiscard, isDealing, dealEpoch, tenpaiHints]);

  useEffect(() => {
    updateHighlight(highlightKind);
  }, [highlightKind]);

  return <div ref={hostRef} className="table-canvas-host" />;
}
