import {
  BASELINE_BAND_HEIGHT,
  BASELINE_HALF_SPAN,
  BASELINE_MARGIN_FROM_EDGE,
  BOARD_CENTER,
  BOARD_SIZE,
  CENTER_INNER_RADIUS,
  CENTER_OUTER_RADIUS,
  COIN_RADIUS,
  FRAME_THICKNESS,
  PLAY_MAX,
  PLAY_MIN,
  PLAY_SIZE,
  POCKETS,
  POCKET_RADIUS,
  STRIKER_RADIUS,
} from '@/lib/carrom/constants';
import { computeAimPreview, getPieceRadius } from '@/lib/carrom/physics';
import type { Piece, PieceType, PlayerColor, StrikerPreview } from '@/lib/carrom/types';

export interface DustParticle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
  startedAt: number;
  duration: number;
  alpha: number;
}

export interface RippleEffect {
  x: number;
  y: number;
  startedAt: number;
  duration: number;
  maxRadius: number;
  color: string;
}

export interface PocketDropEffect {
  piece: Piece;
  pocketX: number;
  pocketY: number;
  startedAt: number;
  duration: number;
  angle: number;
}

export interface AimRenderState {
  active: boolean;
  canceling: boolean;
  angle: number;
  power: number;
  dragDist: number;
}

export interface BoardTextures {
  birch: HTMLImageElement | null;
  frame: HTMLImageElement | null;
  pocketNet: HTMLImageElement | null;
  coinWood: HTMLImageElement | null;
}

export interface PieceSpriteCache {
  white: HTMLCanvasElement[];
  black: HTMLCanvasElement[];
  queen: HTMLCanvasElement;
  striker: HTMLCanvasElement;
}

export interface BoardRenderParams {
  pieces: Piece[];
  pieceAngles: Map<string, number>;
  yourColor: PlayerColor;
  turn: PlayerColor;
  isMyTurn: boolean;
  canInteract: boolean;
  isValidStriker: boolean;
  aim: AimRenderState;
  opponentPreview: StrikerPreview | null;
  ripples: RippleEffect[];
  dust: DustParticle[];
  pocketDrops: PocketDropEffect[];
  shakeX: number;
  shakeY: number;
  now: number;
  reducedMotion: boolean;
  coinSprites: PieceSpriteCache | null;
}

const INK_DARK = '#1F2227';
const INK_MUTED = 'rgba(31, 34, 39, 0.72)';
const CRIMSON = '#B23535';
const BRASS = '#C9923E';
const BIRCH_BASE = '#E9DCC6';

function seededRand(seed: number): () => number {
  let s = seed % 2147483647;
  if (s <= 0) s += 2147483646;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

function loadImage(src: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.decoding = 'async';
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

export async function loadBoardTextures(): Promise<BoardTextures> {
  const [birch, frame, pocketNet, coinWood] = await Promise.all([
    loadImage('/textures/birch_surface.jpg'),
    loadImage('/textures/charcoal_frame.jpg'),
    loadImage('/textures/pocket_net.jpg'),
    loadImage('/textures/coin_wood.jpg'),
  ]);
  return { birch, frame, pocketNet, coinWood };
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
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

function pieceSeedIndex(id: string): number {
  let sum = 0;
  for (let i = 0; i < id.length; i++) sum += id.charCodeAt(i) * (i + 3);
  return Math.abs(sum);
}

/**
 * Generates high-resolution rotating disc textures masked with the real
 * hard maple wood grain photo so every coin shows authentic grain turning
 * underneath a separate stationary sunlit specular reflection.
 */
function buildSingleCoinSprite(
  type: PieceType,
  coinWood: HTMLImageElement | null,
  variantIndex: number
): HTMLCanvasElement {
  const r = getPieceRadius(type);
  const scale = 3; // ultra-crisp Retina stamp
  const pad = 3;
  const dim = (r + pad) * 2;
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(dim * scale);
  canvas.height = Math.round(dim * scale);
  const ctx = canvas.getContext('2d');
  if (!ctx) return canvas;

  ctx.scale(scale, scale);
  const cx = dim / 2;
  const cy = dim / 2;

  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.clip();

  // Base pigment fill
  if (type === 'white') {
    ctx.fillStyle = '#EDE4D2';
  } else if (type === 'black') {
    ctx.fillStyle = '#21242A';
  } else if (type === 'queen') {
    ctx.fillStyle = '#AD3232';
  } else {
    ctx.fillStyle = '#EAE2D2';
  }
  ctx.fillRect(cx - r, cy - r, r * 2, r * 2);

  // Layer real fine hardwood grain photograph with unique offset per coin
  if (coinWood) {
    const rand = seededRand(1200 + variantIndex * 97);
    const sx = rand() * (coinWood.width * 0.55);
    const sy = rand() * (coinWood.height * 0.55);
    const sw = coinWood.width * 0.42;
    const sh = coinWood.height * 0.42;

    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(rand() * Math.PI * 2);
    ctx.globalCompositeOperation = type === 'black' ? 'soft-light' : 'multiply';
    ctx.globalAlpha =
      type === 'white'
        ? 0.55
        : type === 'black'
          ? 0.48
          : type === 'queen'
            ? 0.36
            : 0.28;
    ctx.drawImage(coinWood, sx, sy, sw, sh, -r, -r, r * 2, r * 2);
    ctx.restore();
  } else {
    // Subtle procedural fallback grain
    const rand = seededRand(880 + variantIndex * 31);
    ctx.strokeStyle =
      type === 'black' ? 'rgba(255,255,255,0.06)' : 'rgba(110,85,55,0.08)';
    ctx.lineWidth = 0.7;
    for (let i = -r; i <= r; i += 2.2) {
      ctx.beginPath();
      ctx.moveTo(cx - r, cy + i + (rand() - 0.5) * 0.8);
      ctx.lineTo(cx + r, cy + i + (rand() - 0.5) * 0.8);
      ctx.stroke();
    }
  }

  // Authentic lathe-turned recessed rim grooves & chamfer
  if (type === 'white' || type === 'black') {
    const isBlack = type === 'black';
    const outerGroove = isBlack ? 'rgba(255,255,255,0.14)' : 'rgba(108,88,62,0.34)';
    const grooveShadow = isBlack ? 'rgba(0,0,0,0.65)' : 'rgba(255,252,245,0.45)';
    const innerGroove = isBlack ? 'rgba(255,255,255,0.1)' : 'rgba(108,88,62,0.24)';

    // Outer beveled edge darkness
    const edgeGrad = ctx.createRadialGradient(cx, cy, r * 0.72, cx, cy, r);
    edgeGrad.addColorStop(0, 'rgba(0,0,0,0)');
    edgeGrad.addColorStop(1, isBlack ? 'rgba(0,0,0,0.46)' : 'rgba(84,65,42,0.26)');
    ctx.fillStyle = edgeGrad;
    ctx.fillRect(cx - r, cy - r, r * 2, r * 2);

    // Classic twin concentric lathe rings
    ctx.beginPath();
    ctx.arc(cx, cy, r * 0.75, 0, Math.PI * 2);
    ctx.strokeStyle = outerGroove;
    ctx.lineWidth = 1.25;
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(cx, cy, r * 0.7, 0, Math.PI * 2);
    ctx.strokeStyle = grooveShadow;
    ctx.lineWidth = 0.75;
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(cx, cy, r * 0.45, 0, Math.PI * 2);
    ctx.strokeStyle = innerGroove;
    ctx.lineWidth = 1.05;
    ctx.stroke();

    // Subtle rotation cue micro-notch/grain fleck so spinning is genuinely legible
    ctx.beginPath();
    ctx.arc(cx + r * 0.56, cy - r * 0.08, 0.85, 0, Math.PI * 2);
    ctx.fillStyle = isBlack ? 'rgba(255,255,255,0.13)' : 'rgba(100,78,52,0.22)';
    ctx.fill();
  } else if (type === 'queen') {
    const edgeGrad = ctx.createRadialGradient(cx, cy, r * 0.65, cx, cy, r);
    edgeGrad.addColorStop(0, 'rgba(0,0,0,0)');
    edgeGrad.addColorStop(1, 'rgba(52,8,8,0.44)');
    ctx.fillStyle = edgeGrad;
    ctx.fillRect(cx - r, cy - r, r * 2, r * 2);

    // Fine inlaid metallic brass filigree rings
    ctx.beginPath();
    ctx.arc(cx, cy, r * 0.74, 0, Math.PI * 2);
    ctx.strokeStyle = 'rgba(232, 187, 108, 0.9)';
    ctx.lineWidth = 1.45;
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(cx, cy, r * 0.46, 0, Math.PI * 2);
    ctx.strokeStyle = 'rgba(232, 187, 108, 0.55)';
    ctx.lineWidth = 0.95;
    ctx.stroke();

    // Tiny engraved brass star markers (makes spin unmistakable!)
    for (let i = 0; i < 6; i++) {
      const a = (i * Math.PI) / 3;
      ctx.beginPath();
      ctx.arc(
        cx + Math.cos(a) * r * 0.6,
        cy + Math.sin(a) * r * 0.6,
        1.05,
        0,
        Math.PI * 2
      );
      ctx.fillStyle = 'rgba(242, 206, 136, 0.82)';
      ctx.fill();
    }

    ctx.beginPath();
    ctx.arc(cx, cy, r * 0.2, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(240, 202, 128, 0.85)';
    ctx.fill();
  } else {
    // Striker: anodized slate/ivory tournament disc with machined brass precision ring
    const edgeGrad = ctx.createRadialGradient(cx, cy, r * 0.74, cx, cy, r);
    edgeGrad.addColorStop(0, 'rgba(0,0,0,0)');
    edgeGrad.addColorStop(1, 'rgba(65,54,40,0.3)');
    ctx.fillStyle = edgeGrad;
    ctx.fillRect(cx - r, cy - r, r * 2, r * 2);

    // Outer brass inlay band
    ctx.beginPath();
    ctx.arc(cx, cy, r * 0.79, 0, Math.PI * 2);
    ctx.strokeStyle = BRASS;
    ctx.lineWidth = 1.6;
    ctx.stroke();

    // Matte charcoal center medallion
    ctx.beginPath();
    ctx.arc(cx, cy, r * 0.58, 0, Math.PI * 2);
    const coreGrad = ctx.createLinearGradient(cx - r * 0.4, cy - r * 0.4, cx + r * 0.4, cy + r * 0.4);
    coreGrad.addColorStop(0, '#32373F');
    coreGrad.addColorStop(1, '#1A1C21');
    ctx.fillStyle = coreGrad;
    ctx.fill();

    // Delicate compass hash marks around core (visibly spins when fired!)
    ctx.save();
    ctx.translate(cx, cy);
    ctx.strokeStyle = 'rgba(232, 195, 130, 0.62)';
    ctx.lineWidth = 1.1;
    for (let i = 0; i < 8; i++) {
      const a = (i * Math.PI) / 4;
      const len = i % 2 === 0 ? 4.4 : 2.6;
      ctx.beginPath();
      ctx.moveTo(Math.cos(a) * (r * 0.46 - len), Math.sin(a) * (r * 0.46 - len));
      ctx.lineTo(Math.cos(a) * r * 0.46, Math.sin(a) * r * 0.46);
      ctx.stroke();
    }
    ctx.restore();

    // Fine inner brass hairline
    ctx.beginPath();
    ctx.arc(cx, cy, r * 0.58, 0, Math.PI * 2);
    ctx.strokeStyle = 'rgba(224, 180, 102, 0.75)';
    ctx.lineWidth = 1.05;
    ctx.stroke();

    // Tiny center jewel dot
    ctx.beginPath();
    ctx.arc(cx, cy, r * 0.12, 0, Math.PI * 2);
    ctx.fillStyle = '#E8C587';
    ctx.fill();
  }

  ctx.restore();

  // Crisp subtle edge stroke around outer bevel
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.strokeStyle =
    type === 'black'
      ? 'rgba(10, 11, 13, 0.92)'
      : type === 'queen'
        ? 'rgba(64, 12, 12, 0.68)'
        : 'rgba(68, 56, 40, 0.48)';
  ctx.lineWidth = 1.1;
  ctx.stroke();

  return canvas;
}

export function buildPieceSpriteCache(
  coinWood: HTMLImageElement | null
): PieceSpriteCache {
  const white: HTMLCanvasElement[] = [];
  const black: HTMLCanvasElement[] = [];
  for (let i = 0; i < 4; i++) {
    white.push(buildSingleCoinSprite('white', coinWood, i));
    black.push(buildSingleCoinSprite('black', coinWood, 20 + i));
  }
  return {
    white,
    black,
    queen: buildSingleCoinSprite('queen', coinWood, 55),
    striker: buildSingleCoinSprite('striker', coinWood, 99),
  };
}

/**
 * Generates an offscreen static canvas of the photorealistic Nordic birch
 * board framed in mitered charcoal-stained ash wood with woven cord pockets.
 */
export function buildStaticBoardCanvas(
  textures: BoardTextures | null = null
): HTMLCanvasElement {
  const scale = 2; // 2000x2000 razor-sharp offscreen buffer
  const canvas = document.createElement('canvas');
  canvas.width = BOARD_SIZE * scale;
  canvas.height = BOARD_SIZE * scale;
  const ctx = canvas.getContext('2d');
  if (!ctx) return canvas;

  ctx.scale(scale, scale);

  const outerR = 28;

  // 1. Handcrafted mitered charcoal hardwood frame (4 independently rotated rails!)
  ctx.save();
  drawRoundedRect(ctx, 0, 0, BOARD_SIZE, BOARD_SIZE, outerR);
  ctx.clip();

  const rails: Array<{
    poly: Array<[number, number]>;
    rotate: number;
    tint: string;
  }> = [
    // Top rail (horizontal grain, catches morning light)
    {
      poly: [
        [0, 0],
        [BOARD_SIZE, 0],
        [PLAY_MAX, PLAY_MIN],
        [PLAY_MIN, PLAY_MIN],
      ],
      rotate: 0,
      tint: 'rgba(255, 248, 236, 0.055)',
    },
    // Right rail (vertical grain, shaded side)
    {
      poly: [
        [BOARD_SIZE, 0],
        [BOARD_SIZE, BOARD_SIZE],
        [PLAY_MAX, PLAY_MAX],
        [PLAY_MAX, PLAY_MIN],
      ],
      rotate: Math.PI / 2,
      tint: 'rgba(0, 0, 0, 0.16)',
    },
    // Bottom rail (horizontal grain, shaded side)
    {
      poly: [
        [0, BOARD_SIZE],
        [BOARD_SIZE, BOARD_SIZE],
        [PLAY_MAX, PLAY_MAX],
        [PLAY_MIN, PLAY_MAX],
      ],
      rotate: 0,
      tint: 'rgba(0, 0, 0, 0.22)',
    },
    // Left rail (vertical grain, sunlit edge)
    {
      poly: [
        [0, 0],
        [PLAY_MIN, PLAY_MIN],
        [PLAY_MIN, PLAY_MAX],
        [0, BOARD_SIZE],
      ],
      rotate: Math.PI / 2,
      tint: 'rgba(255, 248, 236, 0.03)',
    },
  ];

  for (const rail of rails) {
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(rail.poly[0][0], rail.poly[0][1]);
    for (let i = 1; i < rail.poly.length; i++) {
      ctx.lineTo(rail.poly[i][0], rail.poly[i][1]);
    }
    ctx.closePath();
    ctx.clip();

    if (textures?.frame) {
      ctx.save();
      ctx.translate(BOARD_CENTER, BOARD_CENTER);
      ctx.rotate(rail.rotate);
      ctx.drawImage(
        textures.frame,
        -BOARD_CENTER,
        -BOARD_CENTER,
        BOARD_SIZE,
        BOARD_SIZE
      );
      ctx.restore();
      // Deepen slightly so charcoal contrast stays sumptuous under sunlit birch
      ctx.fillStyle = 'rgba(18, 20, 24, 0.34)';
      ctx.fillRect(0, 0, BOARD_SIZE, BOARD_SIZE);
    } else {
      ctx.fillStyle = '#22252A';
      ctx.fillRect(0, 0, BOARD_SIZE, BOARD_SIZE);
    }

    ctx.fillStyle = rail.tint;
    ctx.fillRect(0, 0, BOARD_SIZE, BOARD_SIZE);
    ctx.restore();
  }

  // Fine outer chamfer rim highlight along entire border
  drawRoundedRect(ctx, 1.5, 1.5, BOARD_SIZE - 3, BOARD_SIZE - 3, outerR - 1);
  ctx.strokeStyle = 'rgba(255, 248, 235, 0.14)';
  ctx.lineWidth = 2.4;
  ctx.stroke();

  drawRoundedRect(ctx, 4.5, 4.5, BOARD_SIZE - 9, BOARD_SIZE - 9, outerR - 3);
  ctx.strokeStyle = 'rgba(0, 0, 0, 0.45)';
  ctx.lineWidth = 1.5;
  ctx.stroke();

  // Authentic mitered 45° corner join seams
  ctx.strokeStyle = 'rgba(0, 0, 0, 0.58)';
  ctx.lineWidth = 1.4;
  const miters: Array<[number, number, number, number]> = [
    [0, 0, PLAY_MIN, PLAY_MIN],
    [BOARD_SIZE, 0, PLAY_MAX, PLAY_MIN],
    [0, BOARD_SIZE, PLAY_MIN, PLAY_MAX],
    [BOARD_SIZE, BOARD_SIZE, PLAY_MAX, PLAY_MAX],
  ];
  for (const [x1, y1, x2, y2] of miters) {
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.stroke();

    // Subtle adjacent highlight showing cut wood bevel
    ctx.beginPath();
    ctx.moveTo(x1 + 1, y1);
    ctx.lineTo(x2 + 1, y2);
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.06)';
    ctx.lineWidth = 0.8;
    ctx.stroke();
    ctx.strokeStyle = 'rgba(0, 0, 0, 0.58)';
    ctx.lineWidth = 1.4;
  }

  // Subtle recessed antique brass joinery corner pins
  const pinOffset = 22;
  const pins = [
    [pinOffset, pinOffset],
    [BOARD_SIZE - pinOffset, pinOffset],
    [pinOffset, BOARD_SIZE - pinOffset],
    [BOARD_SIZE - pinOffset, BOARD_SIZE - pinOffset],
  ];
  for (const [px, py] of pins) {
    ctx.beginPath();
    ctx.arc(px, py, 3.8, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(0, 0, 0, 0.42)';
    ctx.fill();
    const pg = ctx.createRadialGradient(px - 1, py - 1, 0.4, px, py, 3.1);
    pg.addColorStop(0, '#E8C480');
    pg.addColorStop(0.7, '#A97834');
    pg.addColorStop(1, '#63461D');
    ctx.beginPath();
    ctx.arc(px, py, 3.0, 0, Math.PI * 2);
    ctx.fillStyle = pg;
    ctx.fill();
  }

  ctx.restore();

  // Inner dark spacer fillet framing the birch play bed
  drawRoundedRect(
    ctx,
    PLAY_MIN - 4,
    PLAY_MIN - 4,
    PLAY_SIZE + 8,
    PLAY_SIZE + 8,
    13
  );
  ctx.fillStyle = '#181A1D';
  ctx.fill();

  // 2. Real Nordic birch plywood playing surface
  ctx.save();
  drawRoundedRect(ctx, PLAY_MIN, PLAY_MIN, PLAY_SIZE, PLAY_SIZE, 10);
  ctx.clip();

  if (textures?.birch) {
    ctx.drawImage(textures.birch, PLAY_MIN, PLAY_MIN, PLAY_SIZE, PLAY_SIZE);
    // Warm up contrast subtly so pale ivory coins pop crisply against birch
    const toneGrad = ctx.createLinearGradient(PLAY_MIN, PLAY_MIN, PLAY_MIN, PLAY_MAX);
    toneGrad.addColorStop(0, 'rgba(226, 204, 168, 0.14)');
    toneGrad.addColorStop(0.5, 'rgba(218, 193, 152, 0.08)');
    toneGrad.addColorStop(1, 'rgba(202, 174, 134, 0.18)');
    ctx.fillStyle = toneGrad;
    ctx.fillRect(PLAY_MIN, PLAY_MIN, PLAY_SIZE, PLAY_SIZE);
  } else {
    ctx.fillStyle = BIRCH_BASE;
    ctx.fillRect(PLAY_MIN, PLAY_MIN, PLAY_SIZE, PLAY_SIZE);
    const rand = seededRand(4207);
    for (let i = 0; i < 160; i++) {
      const y0 = PLAY_MIN + rand() * PLAY_SIZE;
      ctx.beginPath();
      ctx.moveTo(PLAY_MIN, y0);
      for (let x = PLAY_MIN; x <= PLAY_MAX; x += 28) {
        ctx.lineTo(x, y0 + Math.sin(x * 0.007 + i) * 2.2);
      }
      ctx.strokeStyle = 'rgba(148, 114, 72, 0.045)';
      ctx.lineWidth = 1.2;
      ctx.stroke();
    }
  }

  // Ultra-subtle boric carrom powder satin sheen in high-traffic center & lanes
  const powderGrad = ctx.createRadialGradient(
    BOARD_CENTER,
    BOARD_CENTER,
    20,
    BOARD_CENTER,
    BOARD_CENTER,
    PLAY_SIZE * 0.46
  );
  powderGrad.addColorStop(0, 'rgba(255, 253, 248, 0.2)');
  powderGrad.addColorStop(0.55, 'rgba(255, 253, 248, 0.07)');
  powderGrad.addColorStop(1, 'rgba(255, 253, 248, 0)');
  ctx.fillStyle = powderGrad;
  ctx.fillRect(PLAY_MIN, PLAY_MIN, PLAY_SIZE, PLAY_SIZE);

  // Delicate satin micro-scratches from prior striker breaks
  const scratchRand = seededRand(9012);
  ctx.save();
  ctx.strokeStyle = 'rgba(255, 252, 246, 0.14)';
  ctx.lineWidth = 0.6;
  for (let i = 0; i < 36; i++) {
    const sx = PLAY_MIN + 80 + scratchRand() * (PLAY_SIZE - 160);
    const sy = PLAY_MIN + 80 + scratchRand() * (PLAY_SIZE - 160);
    const len = 18 + scratchRand() * 68;
    const ang = scratchRand() * Math.PI * 2;
    ctx.beginPath();
    ctx.moveTo(sx, sy);
    ctx.lineTo(sx + Math.cos(ang) * len, sy + Math.sin(ang) * len);
    ctx.stroke();
  }
  ctx.restore();

  // 3. Silk-screened tournament ink markings blended subtly into birch wood grain
  ctx.save();
  ctx.globalCompositeOperation = 'multiply';
  ctx.globalAlpha = 0.9;
  drawCenterMandala(ctx);
  drawDiagonalArrows(ctx);
  drawBaselines(ctx);
  ctx.restore();

  // Crisp inner perimeter line
  drawRoundedRect(
    ctx,
    PLAY_MIN + 1.5,
    PLAY_MIN + 1.5,
    PLAY_SIZE - 3,
    PLAY_SIZE - 3,
    9
  );
  ctx.lineWidth = 1.6;
  ctx.strokeStyle = 'rgba(28, 30, 34, 0.34)';
  ctx.stroke();

  // 4. Deep recessed corner pockets with REAL woven cord net photography
  for (const p of POCKETS) {
    // Chamfered birch wood bevel sloping down into pocket mouth
    const lipGrad = ctx.createRadialGradient(
      p.x,
      p.y,
      POCKET_RADIUS - 2,
      p.x,
      p.y,
      POCKET_RADIUS + 9
    );
    lipGrad.addColorStop(0, 'rgba(18, 14, 10, 0.65)');
    lipGrad.addColorStop(0.6, 'rgba(56, 42, 26, 0.25)');
    lipGrad.addColorStop(1, 'rgba(56, 42, 26, 0)');
    ctx.beginPath();
    ctx.arc(p.x, p.y, POCKET_RADIUS + 9, 0, Math.PI * 2);
    ctx.fillStyle = lipGrad;
    ctx.fill();

    // Clipped woven net well interior
    ctx.save();
    ctx.beginPath();
    ctx.arc(p.x, p.y, POCKET_RADIUS, 0, Math.PI * 2);
    ctx.clip();

    if (textures?.pocketNet) {
      // Inset crop skips outer wood border in generated macro photo
      const inset = textures.pocketNet.width * 0.1;
      const crop = textures.pocketNet.width - inset * 2;
      ctx.drawImage(
        textures.pocketNet,
        inset,
        inset,
        crop,
        crop,
        p.x - POCKET_RADIUS,
        p.y - POCKET_RADIUS,
        POCKET_RADIUS * 2,
        POCKET_RADIUS * 2
      );
      // Darken deeply so the pocket reads unmistakably as a deep recessed well
      const wellShade = ctx.createRadialGradient(
        p.x,
        p.y,
        POCKET_RADIUS * 0.15,
        p.x,
        p.y,
        POCKET_RADIUS
      );
      wellShade.addColorStop(0, 'rgba(6, 7, 9, 0.56)');
      wellShade.addColorStop(0.75, 'rgba(10, 11, 14, 0.48)');
      wellShade.addColorStop(1, 'rgba(0, 0, 0, 0.88)');
      ctx.fillStyle = wellShade;
      ctx.fillRect(
        p.x - POCKET_RADIUS,
        p.y - POCKET_RADIUS,
        POCKET_RADIUS * 2,
        POCKET_RADIUS * 2
      );
    } else {
      const wellGrad = ctx.createRadialGradient(
        p.x,
        p.y,
        4,
        p.x,
        p.y,
        POCKET_RADIUS
      );
      wellGrad.addColorStop(0, '#090A0C');
      wellGrad.addColorStop(1, '#1B1E23');
      ctx.fillStyle = wellGrad;
      ctx.fillRect(
        p.x - POCKET_RADIUS,
        p.y - POCKET_RADIUS,
        POCKET_RADIUS * 2,
        POCKET_RADIUS * 2
      );
    }

    ctx.restore();

    // Inner birch cut rim ring
    ctx.beginPath();
    ctx.arc(p.x, p.y, POCKET_RADIUS, 0, Math.PI * 2);
    ctx.strokeStyle = 'rgba(20, 16, 12, 0.72)';
    ctx.lineWidth = 2.4;
    ctx.stroke();
  }

  ctx.restore();
  return canvas;
}

function drawCenterMandala(ctx: CanvasRenderingContext2D): void {
  ctx.save();
  ctx.translate(BOARD_CENTER, BOARD_CENTER);

  ctx.beginPath();
  ctx.arc(0, 0, CENTER_OUTER_RADIUS, 0, Math.PI * 2);
  ctx.strokeStyle = INK_DARK;
  ctx.lineWidth = 2.3;
  ctx.stroke();

  ctx.beginPath();
  ctx.arc(0, 0, CENTER_OUTER_RADIUS - 7.5, 0, Math.PI * 2);
  ctx.strokeStyle = 'rgba(31, 34, 39, 0.28)';
  ctx.lineWidth = 1;
  ctx.stroke();

  const outerR = CENTER_OUTER_RADIUS - 9;
  const innerR = CENTER_INNER_RADIUS + 4;
  const wingR = 31;

  for (let i = 0; i < 8; i++) {
    const a = (i * Math.PI) / 4 - Math.PI / 2;
    const isCrimson = i % 2 === 0;
    const fillMain = isCrimson
      ? 'rgba(178, 53, 53, 0.92)'
      : 'rgba(31, 34, 39, 0.88)';

    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(Math.cos(a) * outerR, Math.sin(a) * outerR);
    ctx.lineTo(
      Math.cos(a + Math.PI / 8) * wingR,
      Math.sin(a + Math.PI / 8) * wingR
    );
    ctx.closePath();
    ctx.fillStyle = fillMain;
    ctx.fill();

    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(Math.cos(a) * outerR, Math.sin(a) * outerR);
    ctx.lineTo(
      Math.cos(a - Math.PI / 8) * wingR,
      Math.sin(a - Math.PI / 8) * wingR
    );
    ctx.closePath();
    ctx.strokeStyle = INK_DARK;
    ctx.lineWidth = 1.15;
    ctx.stroke();

    if (i % 2 === 0) {
      const da = a + Math.PI / 4;
      ctx.beginPath();
      ctx.arc(Math.cos(da) * innerR, Math.sin(da) * innerR, 2.2, 0, Math.PI * 2);
      ctx.fillStyle = INK_MUTED;
      ctx.fill();
    }
  }

  ctx.beginPath();
  ctx.arc(0, 0, CENTER_INNER_RADIUS, 0, Math.PI * 2);
  ctx.fillStyle = BIRCH_BASE;
  ctx.fill();
  ctx.strokeStyle = INK_DARK;
  ctx.lineWidth = 1.9;
  ctx.stroke();

  ctx.beginPath();
  ctx.arc(0, 0, CENTER_INNER_RADIUS - 3.6, 0, Math.PI * 2);
  ctx.fillStyle = CRIMSON;
  ctx.fill();

  ctx.restore();
}

function drawDiagonalArrows(ctx: CanvasRenderingContext2D): void {
  ctx.save();
  ctx.strokeStyle = INK_MUTED;
  ctx.lineWidth = 1.9;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  const startDist = 148;
  const endDist = 376;

  for (let i = 0; i < 4; i++) {
    ctx.save();
    ctx.translate(BOARD_CENTER, BOARD_CENTER);
    ctx.rotate(Math.PI / 4 + (i * Math.PI) / 2);

    ctx.beginPath();
    ctx.moveTo(startDist, 0);
    ctx.lineTo(endDist, 0);
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(endDist - 12, -8);
    ctx.lineTo(endDist, 0);
    ctx.lineTo(endDist - 12, 8);
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(startDist + 24, 0, 26, Math.PI * 0.72, Math.PI * 1.28);
    ctx.stroke();

    const tipAngle = Math.PI * 0.72;
    const tx = startDist + 24 + Math.cos(tipAngle) * 26;
    const ty = Math.sin(tipAngle) * 26;
    ctx.beginPath();
    ctx.moveTo(tx + 1, ty - 5);
    ctx.lineTo(tx, ty);
    ctx.lineTo(tx + 5, ty + 1);
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(tx + 1, -ty + 5);
    ctx.lineTo(tx, -ty);
    ctx.lineTo(tx + 5, -ty - 1);
    ctx.stroke();

    ctx.restore();
  }

  ctx.restore();
}

function drawBaselines(ctx: CanvasRenderingContext2D): void {
  const halfBand = BASELINE_BAND_HEIGHT / 2;
  const endR = halfBand - 1.5;

  for (let side = 0; side < 4; side++) {
    ctx.save();
    ctx.translate(BOARD_CENTER, BOARD_CENTER);
    ctx.rotate((side * Math.PI) / 2);

    const yCenter =
      BOARD_CENTER - FRAME_THICKNESS - BASELINE_MARGIN_FROM_EDGE;

    ctx.fillStyle = 'rgba(31, 34, 39, 0.04)';
    ctx.fillRect(
      -BASELINE_HALF_SPAN,
      yCenter - halfBand,
      BASELINE_HALF_SPAN * 2,
      BASELINE_BAND_HEIGHT
    );

    ctx.beginPath();
    ctx.moveTo(-BASELINE_HALF_SPAN, yCenter - halfBand);
    ctx.lineTo(BASELINE_HALF_SPAN, yCenter - halfBand);
    ctx.strokeStyle = INK_DARK;
    ctx.lineWidth = 2.0;
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(-BASELINE_HALF_SPAN, yCenter + halfBand);
    ctx.lineTo(BASELINE_HALF_SPAN, yCenter + halfBand);
    ctx.strokeStyle = INK_DARK;
    ctx.lineWidth = 2.9;
    ctx.stroke();

    for (const sign of [-1, 1]) {
      const cx = sign * BASELINE_HALF_SPAN;
      ctx.beginPath();
      ctx.arc(cx, yCenter, endR, 0, Math.PI * 2);
      ctx.fillStyle = BIRCH_BASE;
      ctx.fill();
      ctx.strokeStyle = INK_DARK;
      ctx.lineWidth = 2.3;
      ctx.stroke();

      ctx.beginPath();
      ctx.arc(cx, yCenter, endR - 5.5, 0, Math.PI * 2);
      ctx.fillStyle = CRIMSON;
      ctx.fill();
    }

    ctx.restore();
  }
}

/**
 * Draws a single coin using its pre-rendered real wood grain sprite rotated
 * by `angle`, layered beneath a non-rotating upper-left studio light specular
 * glaze and grounded with dual contact + sunlit cast shadows.
 */
function drawPhotorealPiece(
  ctx: CanvasRenderingContext2D,
  piece: Piece,
  angle: number,
  sprites: PieceSpriteCache | null,
  options: {
    highlightTurn?: boolean;
    invalid?: boolean;
    alpha?: number;
    scale?: number;
    isRotated?: boolean;
  } = {}
): void {
  const {
    highlightTurn = false,
    invalid = false,
    alpha = 1,
    scale = 1,
    isRotated = false,
  } = options;
  const r = getPieceRadius(piece.type) * scale;
  const lightSign = isRotated ? -1 : 1; // locks studio sunlight to upper-left viewport

  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.translate(piece.x, piece.y);

  // 1. Wide soft sunlit directional cast shadow sloping lower-right
  const castX = 4.2 * lightSign * scale;
  const castY = 5.6 * lightSign * scale;
  const castGrad = ctx.createRadialGradient(
    castX,
    castY,
    r * 0.25,
    castX,
    castY,
    r * 1.32
  );
  castGrad.addColorStop(0, 'rgba(22, 16, 10, 0.34)');
  castGrad.addColorStop(0.62, 'rgba(22, 16, 10, 0.16)');
  castGrad.addColorStop(1, 'rgba(22, 16, 10, 0)');
  ctx.beginPath();
  ctx.arc(castX, castY, r * 1.32, 0, Math.PI * 2);
  ctx.fillStyle = castGrad;
  ctx.fill();

  // 2. Tight dark ambient occlusion contact shadow directly beneath piece lip
  ctx.beginPath();
  ctx.arc(0.9 * lightSign * scale, 1.5 * lightSign * scale, r * 1.01, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(18, 13, 8, 0.38)';
  ctx.fill();

  // Active turn subtle brass focus ring beneath striker
  if (piece.type === 'striker' && highlightTurn) {
    ctx.beginPath();
    ctx.arc(0, 0, r + 6.5, 0, Math.PI * 2);
    ctx.strokeStyle = invalid ? 'rgba(178, 53, 53, 0.92)' : 'rgba(201, 146, 62, 0.78)';
    ctx.lineWidth = invalid ? 2.6 : 2.1;
    ctx.stroke();
  }

  // 3. Rotating real hardwood-grain coin sprite
  if (sprites) {
    let sprite: HTMLCanvasElement;
    if (piece.type === 'white') {
      sprite = sprites.white[pieceSeedIndex(piece.id) % sprites.white.length];
    } else if (piece.type === 'black') {
      sprite = sprites.black[pieceSeedIndex(piece.id) % sprites.black.length];
    } else if (piece.type === 'queen') {
      sprite = sprites.queen;
    } else {
      sprite = sprites.striker;
    }

    const drawDim = (getPieceRadius(piece.type) + 3) * 2 * scale;
    ctx.save();
    ctx.rotate(angle);
    ctx.drawImage(sprite, -drawDim / 2, -drawDim / 2, drawDim, drawDim);
    ctx.restore();
  } else {
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, Math.PI * 2);
    ctx.fillStyle =
      piece.type === 'white'
        ? '#EDE4D2'
        : piece.type === 'black'
          ? '#21242A'
          : piece.type === 'queen'
            ? '#AD3232'
            : '#EAE2D2';
    ctx.fill();
  }

  // Invalid overlap crimson warning glaze on striker
  if (piece.type === 'striker' && invalid) {
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(178, 53, 53, 0.34)';
    ctx.fill();
    ctx.strokeStyle = CRIMSON;
    ctx.lineWidth = 2.4;
    ctx.stroke();
  }

  // 4. Stationary upper-left sunlit satin lacquer Fresnel specular sheen
  const specX = -r * 0.34 * lightSign;
  const specY = -r * 0.34 * lightSign;
  const specGrad = ctx.createRadialGradient(
    specX,
    specY,
    r * 0.04,
    0,
    0,
    r * 1.02
  );
  const specPeak =
    piece.type === 'black'
      ? 0.24
      : piece.type === 'queen'
        ? 0.34
        : 0.38;
  specGrad.addColorStop(0, `rgba(255, 250, 238, ${specPeak})`);
  specGrad.addColorStop(0.45, 'rgba(255, 250, 238, 0.04)');
  specGrad.addColorStop(0.76, 'rgba(16, 12, 8, 0)');
  specGrad.addColorStop(1, 'rgba(16, 12, 8, 0.2)');
  ctx.beginPath();
  ctx.arc(0, 0, r, 0, Math.PI * 2);
  ctx.fillStyle = specGrad;
  ctx.fill();

  // Crisp tiny catchlight along upper-left bevel lip
  ctx.beginPath();
  ctx.arc(
    0,
    0,
    r - 0.8,
    isRotated ? Math.PI * 0.08 : Math.PI * 1.08,
    isRotated ? Math.PI * 0.42 : Math.PI * 1.42
  );
  ctx.strokeStyle =
    piece.type === 'black'
      ? 'rgba(255, 250, 240, 0.24)'
      : 'rgba(255, 252, 244, 0.5)';
  ctx.lineWidth = 1.25;
  ctx.stroke();

  ctx.restore();
}

export function renderCarromFrame(
  ctx: CanvasRenderingContext2D,
  staticBoard: HTMLCanvasElement,
  params: BoardRenderParams
): void {
  const {
    pieces,
    pieceAngles,
    yourColor,
    turn,
    isMyTurn,
    canInteract,
    isValidStriker,
    aim,
    opponentPreview,
    ripples,
    dust,
    pocketDrops,
    shakeX,
    shakeY,
    now,
    reducedMotion,
    coinSprites,
  } = params;

  const isRotated = yourColor === 'black';

  ctx.clearRect(0, 0, BOARD_SIZE, BOARD_SIZE);
  ctx.save();

  // Apply damped micro-shake strictly inside canvas space
  if (!reducedMotion && (shakeX !== 0 || shakeY !== 0)) {
    ctx.translate(shakeX, shakeY);
  }

  // Board-space transform (rotates 180° for Black so both players shoot upward)
  ctx.save();
  if (isRotated) {
    ctx.translate(BOARD_CENTER, BOARD_CENTER);
    ctx.rotate(Math.PI);
    ctx.translate(-BOARD_CENTER, -BOARD_CENTER);
  }

  // 1. Pre-rendered real birch board & mitered charcoal wood frame
  ctx.drawImage(staticBoard, 0, 0, BOARD_SIZE, BOARD_SIZE);

  // 2. Active baseline subtle highlight
  if (canInteract) {
    const activeBaselineY = turn === 'white' ? 812 : 188;
    ctx.save();
    ctx.fillStyle = isValidStriker
      ? 'rgba(201, 146, 62, 0.14)'
      : 'rgba(178, 53, 53, 0.18)';
    ctx.fillRect(
      BOARD_CENTER - BASELINE_HALF_SPAN,
      activeBaselineY - BASELINE_BAND_HEIGHT / 2 + 1,
      BASELINE_HALF_SPAN * 2,
      BASELINE_BAND_HEIGHT - 2
    );
    ctx.restore();
  }

  // 3. Subtle contact shockwave rings
  if (!reducedMotion && ripples.length > 0) {
    for (const r of ripples) {
      const progress = (now - r.startedAt) / r.duration;
      if (progress < 0 || progress >= 1) continue;
      const radius = 6 + progress * r.maxRadius;
      const alpha = (1 - progress) * 0.36;
      ctx.beginPath();
      ctx.arc(r.x, r.y, radius, 0, Math.PI * 2);
      ctx.strokeStyle = r.color.replace('ALPHA', alpha.toFixed(3));
      ctx.lineWidth = 1.9 * (1 - progress * 0.5);
      ctx.stroke();
    }
  }

  // 4. Pocket fall drop animations inside braided cord wells
  for (const drop of pocketDrops) {
    const progress = Math.min(1, Math.max(0, (now - drop.startedAt) / drop.duration));
    const ease = progress * progress;
    const x = drop.piece.x + (drop.pocketX - drop.piece.x) * ease;
    const y = drop.piece.y + (drop.pocketY - drop.piece.y) * ease;
    const scale = 1 - ease * 0.56;
    const alpha = 1 - ease * 0.94;
    drawPhotorealPiece(
      ctx,
      { ...drop.piece, x, y },
      drop.angle + ease * 1.4,
      coinSprites,
      { scale, alpha, isRotated }
    );
  }

  // 5. Opponent live aim preview
  const striker = pieces.find((p) => p.type === 'striker');
  if (
    !isMyTurn &&
    striker &&
    !striker.pocketed &&
    opponentPreview &&
    opponentPreview.aiming &&
    opponentPreview.power > 0.04
  ) {
    const ray = computeAimPreview(
      pieces,
      striker.x,
      striker.y,
      opponentPreview.angle,
      360
    );
    ctx.save();
    ctx.setLineDash([7, 9]);
    ctx.strokeStyle = 'rgba(31, 34, 39, 0.34)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(striker.x, striker.y);
    ctx.lineTo(ray.endX, ray.endY);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.restore();
  }

  // 6. Active player slingshot aim guide
  if (
    isMyTurn &&
    canInteract &&
    striker &&
    !striker.pocketed &&
    aim.active &&
    !aim.canceling
  ) {
    const ray = computeAimPreview(pieces, striker.x, striker.y, aim.angle, 600);
    const powerColor =
      aim.power > 0.78 ? CRIMSON : aim.power > 0.42 ? BRASS : '#272A30';

    ctx.save();
    const pullX = striker.x - Math.cos(aim.angle) * aim.dragDist;
    const pullY = striker.y - Math.sin(aim.angle) * aim.dragDist;

    ctx.beginPath();
    ctx.moveTo(striker.x, striker.y);
    ctx.lineTo(pullX, pullY);
    ctx.strokeStyle = powerColor;
    ctx.lineWidth = 2.6;
    ctx.globalAlpha = 0.78;
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(pullX, pullY, 7, 0, Math.PI * 2);
    ctx.fillStyle = powerColor;
    ctx.fill();
    ctx.strokeStyle = BIRCH_BASE;
    ctx.lineWidth = 2;
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(
      striker.x,
      striker.y,
      STRIKER_RADIUS + 13,
      aim.angle - Math.PI * aim.power * 0.9,
      aim.angle + Math.PI * aim.power * 0.9
    );
    ctx.strokeStyle = powerColor;
    ctx.lineWidth = 3;
    ctx.globalAlpha = 0.88;
    ctx.stroke();

    ctx.setLineDash([8, 9]);
    ctx.lineWidth = 2.4;
    ctx.strokeStyle = isValidStriker ? INK_DARK : CRIMSON;
    ctx.globalAlpha = 0.74;
    ctx.beginPath();
    ctx.moveTo(
      striker.x + Math.cos(aim.angle) * (STRIKER_RADIUS + 4),
      striker.y + Math.sin(aim.angle) * (STRIKER_RADIUS + 4)
    );
    ctx.lineTo(ray.endX, ray.endY);
    ctx.stroke();
    ctx.setLineDash([]);

    if (ray.hitPiece && isValidStriker) {
      ctx.beginPath();
      ctx.arc(ray.ghostCenterX, ray.ghostCenterY, STRIKER_RADIUS, 0, Math.PI * 2);
      ctx.strokeStyle = 'rgba(31, 34, 39, 0.36)';
      ctx.lineWidth = 1.6;
      ctx.stroke();

      ctx.beginPath();
      ctx.moveTo(ray.hitPiece.x, ray.hitPiece.y);
      ctx.lineTo(
        ray.hitPiece.x + ray.hitNormalX * (COIN_RADIUS + 34),
        ray.hitPiece.y + ray.hitNormalY * (COIN_RADIUS + 34)
      );
      ctx.strokeStyle = 'rgba(201, 146, 62, 0.88)';
      ctx.lineWidth = 2.3;
      ctx.stroke();
    } else if (isValidStriker) {
      ctx.beginPath();
      ctx.arc(ray.endX, ray.endY, 5, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(31, 34, 39, 0.44)';
      ctx.fill();
    }

    ctx.restore();
  } else if (
    isMyTurn &&
    canInteract &&
    striker &&
    !striker.pocketed &&
    aim.active &&
    aim.canceling
  ) {
    ctx.save();
    ctx.beginPath();
    ctx.arc(striker.x, striker.y, STRIKER_RADIUS + 11, 0, Math.PI * 2);
    ctx.setLineDash([4, 4]);
    ctx.strokeStyle = 'rgba(31, 34, 39, 0.46)';
    ctx.lineWidth = 1.8;
    ctx.stroke();
    ctx.restore();
  }

  // 7. Render all active coins with real rotating wood grain
  for (const p of pieces) {
    if (p.pocketed || p.type === 'striker') continue;
    drawPhotorealPiece(ctx, p, pieceAngles.get(p.id) ?? 0, coinSprites, {
      isRotated,
    });
  }

  if (striker && !striker.pocketed) {
    drawPhotorealPiece(
      ctx,
      striker,
      pieceAngles.get(striker.id) ?? 0,
      coinSprites,
      {
        highlightTurn: canInteract && isMyTurn,
        invalid: isMyTurn && canInteract && !isValidStriker,
        isRotated,
      }
    );
  }

  // 8. Fine boric powder dust bursts & break wisps (floating just above coins)
  if (!reducedMotion && dust.length > 0) {
    for (const d of dust) {
      const progress = (now - d.startedAt) / d.duration;
      if (progress < 0 || progress >= 1) continue;
      const easeOut = 1 - Math.pow(1 - progress, 2);
      const px = d.x + d.vx * easeOut;
      const py = d.y + d.vy * easeOut;
      const rad = d.radius * (0.65 + progress * 1.45);
      const alpha = d.alpha * (1 - progress);
      ctx.beginPath();
      ctx.arc(px, py, rad, 0, Math.PI * 2);
      ctx.fillStyle = `rgba(255, 250, 240, ${alpha.toFixed(3)})`;
      ctx.fill();
    }
  }

  ctx.restore();

  // 9. Viewport-locked sunlit studio inner rail shadows & lacquer sheen glaze
  // (Always illuminates from upper-left regardless of Black's 180° board flip!)
  ctx.save();
  drawRoundedRect(ctx, PLAY_MIN, PLAY_MIN, PLAY_SIZE, PLAY_SIZE, 10);
  ctx.clip();

  // Directional soft inner cast shadow from TOP rail
  const topShadow = ctx.createLinearGradient(0, PLAY_MIN, 0, PLAY_MIN + 28);
  topShadow.addColorStop(0, 'rgba(14, 10, 6, 0.34)');
  topShadow.addColorStop(1, 'rgba(14, 10, 6, 0)');
  ctx.fillStyle = topShadow;
  ctx.fillRect(PLAY_MIN, PLAY_MIN, PLAY_SIZE, 28);

  // Directional soft inner cast shadow from LEFT rail
  const leftShadow = ctx.createLinearGradient(PLAY_MIN, 0, PLAY_MIN + 24, 0);
  leftShadow.addColorStop(0, 'rgba(14, 10, 6, 0.28)');
  leftShadow.addColorStop(1, 'rgba(14, 10, 6, 0)');
  ctx.fillStyle = leftShadow;
  ctx.fillRect(PLAY_MIN, PLAY_MIN, 24, PLAY_SIZE);

  // Subtle warm bounce glow on bottom-right inner rail edge
  const brBounce = ctx.createLinearGradient(
    PLAY_MAX - 16,
    PLAY_MAX - 16,
    PLAY_MAX,
    PLAY_MAX
  );
  brBounce.addColorStop(0, 'rgba(255, 244, 224, 0)');
  brBounce.addColorStop(1, 'rgba(255, 244, 224, 0.14)');
  ctx.fillStyle = brBounce;
  ctx.fillRect(PLAY_MIN, PLAY_MIN, PLAY_SIZE, PLAY_SIZE);

  // Diagonal sunlit Scandinavian window light falloff across lacquered birch
  const sunGlaze = ctx.createLinearGradient(
    PLAY_MIN,
    PLAY_MIN,
    PLAY_MAX,
    PLAY_MAX
  );
  sunGlaze.addColorStop(0, 'rgba(255, 248, 230, 0.16)');
  sunGlaze.addColorStop(0.32, 'rgba(255, 248, 230, 0.04)');
  sunGlaze.addColorStop(0.65, 'rgba(20, 18, 16, 0.02)');
  sunGlaze.addColorStop(1, 'rgba(16, 14, 12, 0.18)');
  ctx.fillStyle = sunGlaze;
  ctx.fillRect(PLAY_MIN, PLAY_MIN, PLAY_SIZE, PLAY_SIZE);

  ctx.restore();
  ctx.restore();
}
