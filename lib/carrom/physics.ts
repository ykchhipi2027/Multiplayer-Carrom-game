import {
  BASELINE_MAX_X,
  BASELINE_MIN_X,
  BLACK_BASELINE_Y,
  BOARD_CENTER,
  COIN_MASS,
  COIN_RADIUS,
  COULOMB_DECEL,
  LINEAR_DAMPING,
  MAX_STRIKE_SPEED,
  MIN_STRIKE_SPEED,
  PIECE_RESTITUTION,
  PLAY_MAX,
  PLAY_MIN,
  POCKETS,
  POCKET_CAPTURE_RADIUS,
  STOP_SPEED_THRESHOLD,
  STRIKER_MASS,
  STRIKER_RADIUS,
  SUB_STEPS,
  WALL_RESTITUTION,
  WHITE_BASELINE_Y,
} from './constants';
import type {
  CollisionSoundEvent,
  Piece,
  PlayerColor,
  StrikeInput,
} from './types';

export function getPieceRadius(type: Piece['type']): number {
  return type === 'striker' ? STRIKER_RADIUS : COIN_RADIUS;
}

export function getPieceMass(type: Piece['type']): number {
  return type === 'striker' ? STRIKER_MASS : COIN_MASS;
}

export function getBaselineY(color: PlayerColor): number {
  return color === 'white' ? WHITE_BASELINE_Y : BLACK_BASELINE_Y;
}

export function clonePieces(pieces: Piece[]): Piece[] {
  return pieces.map((p) => ({ ...p }));
}

/**
 * Standard Carrom hexagonal opening rack:
 * - Red Queen at center (500, 500)
 * - Inner ring of 6 alternating coins (White facing each player/corner triad)
 * - Outer ring of 12 coins in classic star arrangement (9 White, 9 Black total)
 */
export function createInitialPieces(): Piece[] {
  const pieces: Piece[] = [];
  const gap = 0.8;
  const rInner = COIN_RADIUS * 2 + gap; // ~40.8
  const rOuterLong = rInner * 2; // 6 straight-spoke coins
  const rOuterMid = rInner * Math.sqrt(3); // 6 between-spoke coins

  // Queen dead center
  pieces.push({
    id: 'queen',
    type: 'queen',
    x: BOARD_CENTER,
    y: BOARD_CENTER,
    vx: 0,
    vy: 0,
    pocketed: false,
  });

  // Inner ring (6 coins): alternate white & black starting straight up (-90 deg)
  let whiteIdx = 1;
  let blackIdx = 1;

  for (let i = 0; i < 6; i++) {
    const angle = -Math.PI / 2 + (i * Math.PI) / 3;
    const isWhite = i % 2 === 0;
    pieces.push({
      id: isWhite ? `w${whiteIdx++}` : `b${blackIdx++}`,
      type: isWhite ? 'white' : 'black',
      x: BOARD_CENTER + Math.cos(angle) * rInner,
      y: BOARD_CENTER + Math.sin(angle) * rInner,
      vx: 0,
      vy: 0,
      pocketed: false,
    });
  }

  // Outer ring (12 coins):
  // - 6 spoke coins at -90 + i*60 deg are WHITE (classic Y-star pattern -> 3+6 = 9 White!)
  // - 6 mid coins at -60 + i*60 deg are BLACK (classic outer ring -> 3+6 = 9 Black!)
  for (let i = 0; i < 6; i++) {
    const spokeAngle = -Math.PI / 2 + (i * Math.PI) / 3;
    pieces.push({
      id: `w${whiteIdx++}`,
      type: 'white',
      x: BOARD_CENTER + Math.cos(spokeAngle) * rOuterLong,
      y: BOARD_CENTER + Math.sin(spokeAngle) * rOuterLong,
      vx: 0,
      vy: 0,
      pocketed: false,
    });

    const midAngle = -Math.PI / 2 + Math.PI / 6 + (i * Math.PI) / 3;
    pieces.push({
      id: `b${blackIdx++}`,
      type: 'black',
      x: BOARD_CENTER + Math.cos(midAngle) * rOuterMid,
      y: BOARD_CENTER + Math.sin(midAngle) * rOuterMid,
      vx: 0,
      vy: 0,
      pocketed: false,
    });
  }

  // Striker starts ready on White's baseline
  pieces.push({
    id: 'striker',
    type: 'striker',
    x: BOARD_CENTER,
    y: WHITE_BASELINE_Y,
    vx: 0,
    vy: 0,
    pocketed: false,
  });

  return pieces;
}

export function clampStrikerX(x: number): number {
  if (!Number.isFinite(x)) return BOARD_CENTER;
  return Math.max(BASELINE_MIN_X, Math.min(BASELINE_MAX_X, x));
}

export function isValidStrikerPosition(
  pieces: Piece[],
  color: PlayerColor,
  x: number
): boolean {
  const clamped = clampStrikerX(x);
  const y = getBaselineY(color);
  const minClear = STRIKER_RADIUS + COIN_RADIUS + 1.5;

  for (const p of pieces) {
    if (p.pocketed || p.type === 'striker') continue;
    const dx = p.x - clamped;
    const dy = p.y - y;
    if (dx * dx + dy * dy < minClear * minClear) {
      return false;
    }
  }
  return true;
}

/**
 * Finds the nearest unobstructed X coordinate along the player's baseline.
 */
export function findNearestValidStrikerX(
  pieces: Piece[],
  color: PlayerColor,
  preferredX: number
): number {
  const target = clampStrikerX(preferredX);
  if (isValidStrikerPosition(pieces, color, target)) {
    return target;
  }

  // Scan outward in 2px increments to locate closest legal slot
  for (let offset = 2; offset <= BASELINE_MAX_X - BASELINE_MIN_X; offset += 2) {
    const right = target + offset;
    if (
      right <= BASELINE_MAX_X &&
      isValidStrikerPosition(pieces, color, right)
    ) {
      return right;
    }
    const left = target - offset;
    if (left >= BASELINE_MIN_X && isValidStrikerPosition(pieces, color, left)) {
      return left;
    }
  }

  return target;
}

export function placeStrikerForTurn(pieces: Piece[], color: PlayerColor): void {
  const striker = pieces.find((p) => p.type === 'striker');
  if (!striker) return;
  striker.pocketed = false;
  striker.vx = 0;
  striker.vy = 0;
  striker.y = getBaselineY(color);
  striker.x = findNearestValidStrikerX(pieces, color, BOARD_CENTER);
}

/**
 * Applies a validated strike impulse to the striker piece.
 */
export function applyStrike(
  pieces: Piece[],
  color: PlayerColor,
  strike: StrikeInput
): Piece[] {
  const next = clonePieces(pieces);
  const striker = next.find((p) => p.type === 'striker');
  if (!striker) return next;

  const power = Math.max(0.05, Math.min(1, strike.power));
  const speed = MIN_STRIKE_SPEED + power * (MAX_STRIKE_SPEED - MIN_STRIKE_SPEED);

  striker.pocketed = false;
  striker.x = clampStrikerX(strike.strikerX);
  striker.y = getBaselineY(color);
  striker.vx = Math.cos(strike.angle) * speed;
  striker.vy = Math.sin(strike.angle) * speed;

  return next;
}

export interface StepResult {
  pocketedThisStep: Array<{ id: string; type: Piece['type']; pocketIndex: number }>;
  soundEvents: CollisionSoundEvent[];
  moving: boolean;
}

/**
 * Advances physics deterministically by `dt` seconds using sub-stepping
 * to eliminate high-speed tunneling between coins and cushions.
 */
export function stepSimulation(pieces: Piece[], dt: number): StepResult {
  const pocketedThisStep: Array<{
    id: string;
    type: Piece['type'];
    pocketIndex: number;
  }> = [];
  const soundEvents: CollisionSoundEvent[] = [];
  const subDt = dt / SUB_STEPS;

  for (let s = 0; s < SUB_STEPS; s++) {
    // 1. Integrate positions & apply smooth sliding friction
    for (const p of pieces) {
      if (p.pocketed) continue;

      p.x += p.vx * subDt;
      p.y += p.vy * subDt;

      const speed = Math.hypot(p.vx, p.vy);
      if (speed > 0) {
        // Combine gentle viscous damping with constant Coulomb friction for crisp realistic stops
        const dampedSpeed = speed * Math.exp(-LINEAR_DAMPING * subDt);
        const nextSpeed = Math.max(0, dampedSpeed - COULOMB_DECEL * subDt);
        if (nextSpeed <= STOP_SPEED_THRESHOLD) {
          p.vx = 0;
          p.vy = 0;
        } else {
          const ratio = nextSpeed / speed;
          p.vx *= ratio;
          p.vy *= ratio;
        }
      }
    }

    // 2. Check pocket capture (checked before wall bounce so coins near lips drop cleanly)
    for (const p of pieces) {
      if (p.pocketed) continue;
      for (let pi = 0; pi < POCKETS.length; pi++) {
        const pocket = POCKETS[pi];
        const dx = p.x - pocket.x;
        const dy = p.y - pocket.y;
        const dist = Math.hypot(dx, dy);

        // Striker has slightly larger radius, so adjust capture feel naturally
        const effectiveRadius =
          p.type === 'striker'
            ? POCKET_CAPTURE_RADIUS - 1.5
            : POCKET_CAPTURE_RADIUS + 4;

        if (dist <= effectiveRadius) {
          const speed = Math.hypot(p.vx, p.vy);
          p.pocketed = true;
          p.x = pocket.x;
          p.y = pocket.y;
          p.vx = 0;
          p.vy = 0;
          pocketedThisStep.push({ id: p.id, type: p.type, pocketIndex: pi });
          soundEvents.push({
            kind: 'pocket',
            intensity: Math.min(1, 0.45 + speed / 1600),
            x: pocket.x,
            y: pocket.y,
            pieceType: p.type,
          });
          break;
        }
      }
    }

    // 3. Cushion wall bounces
    for (const p of pieces) {
      if (p.pocketed) continue;
      const r = getPieceRadius(p.type);

      if (p.x - r < PLAY_MIN) {
        p.x = PLAY_MIN + r;
        const impact = Math.abs(p.vx);
        p.vx = impact * WALL_RESTITUTION;
        if (impact > 90) {
          soundEvents.push({
            kind: 'rail',
            intensity: Math.min(1, impact / 1400),
            x: p.x - r,
            y: p.y,
          });
        }
      } else if (p.x + r > PLAY_MAX) {
        p.x = PLAY_MAX - r;
        const impact = Math.abs(p.vx);
        p.vx = -impact * WALL_RESTITUTION;
        if (impact > 90) {
          soundEvents.push({
            kind: 'rail',
            intensity: Math.min(1, impact / 1400),
            x: p.x + r,
            y: p.y,
          });
        }
      }

      if (p.y - r < PLAY_MIN) {
        p.y = PLAY_MIN + r;
        const impact = Math.abs(p.vy);
        p.vy = impact * WALL_RESTITUTION;
        if (impact > 90) {
          soundEvents.push({
            kind: 'rail',
            intensity: Math.min(1, impact / 1400),
            x: p.x,
            y: p.y - r,
          });
        }
      } else if (p.y + r > PLAY_MAX) {
        p.y = PLAY_MAX - r;
        const impact = Math.abs(p.vy);
        p.vy = -impact * WALL_RESTITUTION;
        if (impact > 90) {
          soundEvents.push({
            kind: 'rail',
            intensity: Math.min(1, impact / 1400),
            x: p.x,
            y: p.y + r,
          });
        }
      }
    }

    // 4. Pairwise elastic circle-circle collisions
    for (let i = 0; i < pieces.length; i++) {
      const a = pieces[i];
      if (a.pocketed) continue;
      const ra = getPieceRadius(a.type);
      const ma = getPieceMass(a.type);

      for (let j = i + 1; j < pieces.length; j++) {
        const b = pieces[j];
        if (b.pocketed) continue;
        const rb = getPieceRadius(b.type);
        const mb = getPieceMass(b.type);

        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const minDist = ra + rb;
        const distSq = dx * dx + dy * dy;

        if (distSq >= minDist * minDist) continue;

        const dist = Math.sqrt(distSq) || 0.0001;
        const nx = dx / dist;
        const ny = dy / dist;

        // Positional overlap separation weighted by inverse mass
        const invMa = 1 / ma;
        const invMb = 1 / mb;
        const invMassSum = invMa + invMb;
        const overlap = minDist - dist;
        const separation = overlap / invMassSum;

        a.x -= nx * separation * invMa;
        a.y -= ny * separation * invMa;
        b.x += nx * separation * invMb;
        b.y += ny * separation * invMb;

        // Impulse resolution along collision normal
        const rvx = b.vx - a.vx;
        const rvy = b.vy - a.vy;
        const velAlongNormal = rvx * nx + rvy * ny;

        if (velAlongNormal > 0) continue;

        const jImpulse =
          (-(1 + PIECE_RESTITUTION) * velAlongNormal) / invMassSum;
        const impulseX = jImpulse * nx;
        const impulseY = jImpulse * ny;

        a.vx -= impulseX * invMa;
        a.vy -= impulseY * invMa;
        b.vx += impulseX * invMb;
        b.vy += impulseY * invMb;

        const impact = Math.abs(velAlongNormal);
        if (impact > 75) {
          soundEvents.push({
            kind: 'coin',
            intensity: Math.min(1, impact / 1450),
            x: a.x + nx * ra,
            y: a.y + ny * ra,
          });
        }
      }
    }
  }

  return {
    pocketedThisStep,
    soundEvents,
    moving: isSimulationMoving(pieces),
  };
}

export function isSimulationMoving(pieces: Piece[]): boolean {
  for (const p of pieces) {
    if (p.pocketed) continue;
    if (p.vx !== 0 || p.vy !== 0) return true;
  }
  return false;
}

/**
 * Finds the nearest unobstructed re-spot position starting at the exact center circle,
 * spiraling outward gracefully if center is occupied.
 */
export function findOpenRespotPosition(
  pieces: Piece[],
  radius = COIN_RADIUS
): { x: number; y: number } {
  const isClear = (cx: number, cy: number): boolean => {
    if (
      cx - radius < PLAY_MIN + 20 ||
      cx + radius > PLAY_MAX - 20 ||
      cy - radius < PLAY_MIN + 20 ||
      cy + radius > PLAY_MAX - 20
    ) {
      return false;
    }
    for (const p of pieces) {
      if (p.pocketed || p.type === 'striker') continue;
      const minDist = radius + getPieceRadius(p.type) + 2;
      const dx = p.x - cx;
      const dy = p.y - cy;
      if (dx * dx + dy * dy < minDist * minDist) return false;
    }
    return true;
  };

  if (isClear(BOARD_CENTER, BOARD_CENTER)) {
    return { x: BOARD_CENTER, y: BOARD_CENTER };
  }

  // Spiral search for the closest open spot around center
  for (let ring = 1; ring <= 14; ring++) {
    const r = ring * (radius * 1.15);
    const steps = Math.max(12, ring * 10);
    for (let i = 0; i < steps; i++) {
      const angle = (i / steps) * Math.PI * 2 - Math.PI / 2;
      const cx = BOARD_CENTER + Math.cos(angle) * r;
      const cy = BOARD_CENTER + Math.sin(angle) * r;
      if (isClear(cx, cy)) return { x: cx, y: cy };
    }
  }

  return { x: BOARD_CENTER, y: BOARD_CENTER };
}

/**
 * Computes a gentle aiming raycast preview from striker center to the first
 * piece or rail contact (used solely as a visual guide while aiming).
 */
export function computeAimPreview(
  pieces: Piece[],
  strikerX: number,
  strikerY: number,
  angle: number,
  maxDistance = 560
): {
  endX: number;
  endY: number;
  hitPiece: Piece | null;
  hitNormalX: number;
  hitNormalY: number;
  ghostCenterX: number;
  ghostCenterY: number;
} {
  const dirX = Math.cos(angle);
  const dirY = Math.sin(angle);
  let bestT = maxDistance;
  let hitPiece: Piece | null = null;
  let hitNormalX = 0;
  let hitNormalY = 0;

  // Check rail intersections
  if (dirX < -1e-6) {
    const t = (PLAY_MIN + STRIKER_RADIUS - strikerX) / dirX;
    if (t > 0 && t < bestT) bestT = t;
  } else if (dirX > 1e-6) {
    const t = (PLAY_MAX - STRIKER_RADIUS - strikerX) / dirX;
    if (t > 0 && t < bestT) bestT = t;
  }
  if (dirY < -1e-6) {
    const t = (PLAY_MIN + STRIKER_RADIUS - strikerY) / dirY;
    if (t > 0 && t < bestT) bestT = t;
  } else if (dirY > 1e-6) {
    const t = (PLAY_MAX - STRIKER_RADIUS - strikerY) / dirY;
    if (t > 0 && t < bestT) bestT = t;
  }

  // Check swept circle-circle intersection against active coins
  for (const p of pieces) {
    if (p.pocketed || p.type === 'striker') continue;
    const sumR = STRIKER_RADIUS + COIN_RADIUS;
    const fx = strikerX - p.x;
    const fy = strikerY - p.y;
    const b = 2 * (fx * dirX + fy * dirY);
    const c = fx * fx + fy * fy - sumR * sumR;
    const disc = b * b - 4 * c;
    if (disc < 0) continue;
    const sqrtD = Math.sqrt(disc);
    const t = (-b - sqrtD) / 2;
    if (t > 0 && t < bestT) {
      bestT = t;
      hitPiece = p;
      const gx = strikerX + dirX * t;
      const gy = strikerY + dirY * t;
      const dist = Math.hypot(p.x - gx, p.y - gy) || 1;
      hitNormalX = (p.x - gx) / dist;
      hitNormalY = (p.y - gy) / dist;
    }
  }

  const gx = strikerX + dirX * bestT;
  const gy = strikerY + dirY * bestT;

  return {
    endX: gx,
    endY: gy,
    hitPiece,
    hitNormalX,
    hitNormalY,
    ghostCenterX: gx,
    ghostCenterY: gy,
  };
}
