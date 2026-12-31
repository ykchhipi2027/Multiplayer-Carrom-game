'use client';

import { useEffect, useRef } from 'react';
import {
  BASELINE_BAND_HEIGHT,
  BASELINE_MAX_X,
  BASELINE_MIN_X,
  BOARD_CENTER,
  BOARD_SIZE,
  CANCEL_DRAG_RADIUS,
  FIXED_DT,
  MAX_DRAG_PULL,
  POCKETS,
  STRIKER_RADIUS,
} from '@/lib/carrom/constants';
import {
  applyStrike,
  clampStrikerX,
  clonePieces,
  createInitialPieces,
  getBaselineY,
  isValidStrikerPosition,
  stepSimulation,
} from '@/lib/carrom/physics';
import type {
  Piece,
  PlayerColor,
  RoomSnapshot,
  StrikeInput,
  StrikerPreview,
} from '@/lib/carrom/types';
import {
  buildPieceSpriteCache,
  buildStaticBoardCanvas,
  loadBoardTextures,
  renderCarromFrame,
  type AimRenderState,
  type DustParticle,
  type PieceSpriteCache,
  type PocketDropEffect,
  type RippleEffect,
} from './board-renderer';
import { soundEngine } from './sound';
import type {
  PhysicsSyncPayload,
  StrikeEventPayload,
} from '@/hooks/use-carrom-socket';

interface CarromCanvasProps {
  room: RoomSnapshot | null;
  yourColor: PlayerColor;
  strikerX: number;
  onStrikerXChange: (x: number) => void;
  onAimPowerChange: (power: number | null) => void;
  onSendPreview: (preview: StrikerPreview) => void;
  onSubmitStrike: (strike: StrikeInput) => void;
  opponentPreview: StrikerPreview | null;
  onStrikeCallbackRef: React.MutableRefObject<
    ((payload: StrikeEventPayload) => void) | null
  >;
  onSyncCallbackRef: React.MutableRefObject<
    ((payload: PhysicsSyncPayload) => void) | null
  >;
  onMatchStartCallbackRef: React.MutableRefObject<
    ((room: RoomSnapshot, yourColor: PlayerColor) => void) | null
  >;
  onTurnSettledCallbackRef: React.MutableRefObject<
    ((room: RoomSnapshot) => void) | null
  >;
}

const DEFAULT_IDLE_PIECES = createInitialPieces();

function createInitialAngles(pieces: Piece[]): Map<string, number> {
  const map = new Map<string, number>();
  for (let i = 0; i < pieces.length; i++) {
    map.set(pieces[i].id, (i * 1.17) % (Math.PI * 2));
  }
  return map;
}

export function CarromCanvas({
  room,
  yourColor,
  strikerX,
  onStrikerXChange,
  onAimPowerChange,
  onSendPreview,
  onSubmitStrike,
  opponentPreview,
  onStrikeCallbackRef,
  onSyncCallbackRef,
  onMatchStartCallbackRef,
  onTurnSettledCallbackRef,
}: CarromCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const staticBoardRef = useRef<HTMLCanvasElement | null>(null);
  const coinSpritesRef = useRef<PieceSpriteCache | null>(null);

  const piecesRef = useRef<Piece[]>(clonePieces(DEFAULT_IDLE_PIECES));
  const pieceAnglesRef = useRef<Map<string, number>>(
    createInitialAngles(DEFAULT_IDLE_PIECES)
  );
  const pieceOmegasRef = useRef<Map<string, number>>(new Map());
  const shakeEnergyRef = useRef(0);
  const shakePhaseRef = useRef(0);

  const simulatingRef = useRef(false);
  const accumulatorRef = useRef(0);
  const lastFrameRef = useRef(0);
  const dragModeRef = useRef<'none' | 'aim' | 'slide'>('none');
  const aimRef = useRef<AimRenderState>({
    active: false,
    canceling: false,
    angle: -Math.PI / 2,
    power: 0,
    dragDist: 0,
  });
  const ripplesRef = useRef<RippleEffect[]>([]);
  const dustRef = useRef<DustParticle[]>([]);
  const pocketDropsRef = useRef<PocketDropEffect[]>([]);
  const reducedMotionRef = useRef(false);
  const lastPreviewSentRef = useRef(0);
  const lastWispAtRef = useRef(0);

  const roomRef = useRef<RoomSnapshot | null>(room);
  const colorRef = useRef<PlayerColor>(yourColor);
  const strikerXRef = useRef(strikerX);
  const opponentPreviewRef = useRef<StrikerPreview | null>(opponentPreview);
  const onStrikerXChangeRef = useRef(onStrikerXChange);
  const onAimPowerChangeRef = useRef(onAimPowerChange);
  const onSendPreviewRef = useRef(onSendPreview);
  const onSubmitStrikeRef = useRef(onSubmitStrike);

  useEffect(() => {
    roomRef.current = room;
    colorRef.current = yourColor;
    strikerXRef.current = strikerX;
    opponentPreviewRef.current = opponentPreview;
    onStrikerXChangeRef.current = onStrikerXChange;
    onAimPowerChangeRef.current = onAimPowerChange;
    onSendPreviewRef.current = onSendPreview;
    onSubmitStrikeRef.current = onSubmitStrike;

    const activeRoom = room;
    if (activeRoom && activeRoom.phase === 'PLAYING' && !simulatingRef.current) {
      const striker = piecesRef.current.find((p) => p.type === 'striker');
      if (striker) {
        if (activeRoom.turn === yourColor) {
          striker.x = clampStrikerX(strikerX);
          striker.y = getBaselineY(yourColor);
          striker.pocketed = false;
        } else if (opponentPreview) {
          striker.x = clampStrikerX(opponentPreview.strikerX);
          striker.y = getBaselineY(activeRoom.turn);
          striker.pocketed = false;
        }
      }
    }
  }, [
    room,
    yourColor,
    strikerX,
    opponentPreview,
    onStrikerXChange,
    onAimPowerChange,
    onSendPreview,
    onSubmitStrike,
  ]);

  const spawnDustBurst = (
    x: number,
    y: number,
    intensity: number,
    now: number,
    countScale = 1
  ) => {
    if (reducedMotionRef.current) return;
    const count = Math.round((4 + intensity * 9) * countScale);
    for (let i = 0; i < count; i++) {
      const ang = Math.random() * Math.PI * 2;
      const distSpeed = 12 + Math.random() * (28 + intensity * 52);
      dustRef.current.push({
        x: x + (Math.random() - 0.5) * 6,
        y: y + (Math.random() - 0.5) * 6,
        vx: Math.cos(ang) * distSpeed,
        vy: Math.sin(ang) * distSpeed,
        radius: 2 + Math.random() * (4.5 + intensity * 5),
        startedAt: now,
        duration: 360 + Math.random() * 280,
        alpha: 0.14 + Math.random() * (0.22 * intensity),
      });
    }
    if (dustRef.current.length > 180) {
      dustRef.current = dustRef.current.slice(-180);
    }
  };

  useEffect(() => {
    onMatchStartCallbackRef.current = (newRoom, color) => {
      simulatingRef.current = false;
      accumulatorRef.current = 0;
      dragModeRef.current = 'none';
      aimRef.current = {
        active: false,
        canceling: false,
        angle: color === 'white' ? -Math.PI / 2 : Math.PI / 2,
        power: 0,
        dragDist: 0,
      };
      ripplesRef.current = [];
      dustRef.current = [];
      pocketDropsRef.current = [];
      shakeEnergyRef.current = 0;
      piecesRef.current = clonePieces(newRoom.pieces);
      pieceAnglesRef.current = createInitialAngles(newRoom.pieces);
      pieceOmegasRef.current = new Map();
      const striker = newRoom.pieces.find((p) => p.type === 'striker');
      if (striker) onStrikerXChangeRef.current(striker.x);
      onAimPowerChangeRef.current(null);
      soundEngine.playMatchStart();
    };

    onStrikeCallbackRef.current = (payload) => {
      piecesRef.current = applyStrike(
        payload.pieces,
        payload.shooter,
        payload.strike
      );
      // Add subtle striker spin & release dust puff + gentle launch kick
      const striker = piecesRef.current.find((p) => p.type === 'striker');
      if (striker) {
        pieceOmegasRef.current.set(
          striker.id,
          (Math.random() > 0.5 ? 1 : -1) * (2.5 + payload.strike.power * 5)
        );
        spawnDustBurst(
          striker.x,
          striker.y,
          payload.strike.power * 0.7,
          performance.now(),
          0.9
        );
      }
      if (!reducedMotionRef.current && payload.strike.power > 0.45) {
        shakeEnergyRef.current = Math.max(
          shakeEnergyRef.current,
          payload.strike.power * 2.2
        );
      }
      simulatingRef.current = true;
      accumulatorRef.current = 0;
      dragModeRef.current = 'none';
      aimRef.current.active = false;
      onAimPowerChangeRef.current(null);
      soundEngine.playReleaseSnap(payload.strike.power);
    };

    onSyncCallbackRef.current = (payload) => {
      if (!simulatingRef.current) return;
      const byId = new Map(piecesRef.current.map((p) => [p.id, p]));
      for (const frame of payload.pieces) {
        const piece = byId.get(frame.id);
        if (!piece) continue;
        if (frame.pocketed && !piece.pocketed) {
          piece.pocketed = true;
          piece.x = frame.x;
          piece.y = frame.y;
          piece.vx = 0;
          piece.vy = 0;
          continue;
        }
        const drift = Math.hypot(piece.x - frame.x, piece.y - frame.y);
        if (drift > 4) {
          piece.x = piece.x * 0.4 + frame.x * 0.6;
          piece.y = piece.y * 0.4 + frame.y * 0.6;
          piece.vx = frame.vx;
          piece.vy = frame.vy;
        }
      }
    };

    onTurnSettledCallbackRef.current = (settledRoom) => {
      simulatingRef.current = false;
      accumulatorRef.current = 0;
      piecesRef.current = clonePieces(settledRoom.pieces);
      pieceOmegasRef.current.clear();
      const striker = settledRoom.pieces.find((p) => p.type === 'striker');
      if (striker && settledRoom.turn === colorRef.current) {
        onStrikerXChangeRef.current(striker.x);
      }
      const summary = settledRoom.lastTurnSummary;
      if (summary) {
        if (
          summary.events.includes('queen_covered') ||
          summary.events.includes('queen_pocketed')
        ) {
          soundEngine.playQueenChime();
        } else if (
          summary.events.includes('striker_foul') ||
          summary.events.includes('premature_final') ||
          summary.events.includes('queen_returned')
        ) {
          soundEngine.playFoulTone();
        }
      }
      if (settledRoom.phase === 'GAME_OVER') {
        soundEngine.playVictoryFanfare();
      }
    };

    return () => {
      onMatchStartCallbackRef.current = null;
      onStrikeCallbackRef.current = null;
      onSyncCallbackRef.current = null;
      onTurnSettledCallbackRef.current = null;
    };
  }, [
    onMatchStartCallbackRef,
    onStrikeCallbackRef,
    onSyncCallbackRef,
    onTurnSettledCallbackRef,
  ]);

  useEffect(() => {
    if (!room) {
      simulatingRef.current = false;
      piecesRef.current = clonePieces(DEFAULT_IDLE_PIECES);
      pieceAnglesRef.current = createInitialAngles(DEFAULT_IDLE_PIECES);
      pieceOmegasRef.current.clear();
      ripplesRef.current = [];
      dustRef.current = [];
      pocketDropsRef.current = [];
    }
  }, [room]);

  useEffect(() => {
    let active = true;
    // Instant crisp procedural fallback on frame 1
    staticBoardRef.current = buildStaticBoardCanvas(null);
    coinSpritesRef.current = buildPieceSpriteCache(null);
    reducedMotionRef.current = window.matchMedia(
      '(prefers-reduced-motion: reduce)'
    ).matches;

    // Progressively upgrade to real studio photography textures once decoded
    void loadBoardTextures().then((textures) => {
      if (!active) return;
      staticBoardRef.current = buildStaticBoardCanvas(textures);
      coinSpritesRef.current = buildPieceSpriteCache(textures.coinWood);
    });

    let rafId = 0;
    lastFrameRef.current = performance.now();

    const loop = (now: number) => {
      const dt = Math.min(0.05, Math.max(0, (now - lastFrameRef.current) / 1000));
      lastFrameRef.current = now;

      if (simulatingRef.current) {
        accumulatorRef.current += dt;
        while (accumulatorRef.current >= FIXED_DT) {
          const res = stepSimulation(piecesRef.current, FIXED_DT);
          accumulatorRef.current -= FIXED_DT;

          // Update realistic visual wood-grain coin spin from motion & impacts
          for (const p of piecesRef.current) {
            if (p.pocketed) continue;
            const speed = Math.hypot(p.vx, p.vy);
            let omega = pieceOmegasRef.current.get(p.id) ?? 0;
            if (speed > 20) {
              // Gentle rolling spin proportional to motion
              const crossSpin = (p.vx * 0.0022 - p.vy * 0.0014);
              omega = omega * 0.96 + crossSpin * 0.04;
            } else {
              omega *= 0.88;
            }
            if (Math.abs(omega) < 0.02) omega = 0;
            pieceOmegasRef.current.set(p.id, omega);
            if (omega !== 0) {
              pieceAnglesRef.current.set(
                p.id,
                (pieceAnglesRef.current.get(p.id) ?? 0) + omega * FIXED_DT
              );
            }

            // Delicate trailing boric powder wisps on very fast break shots
            if (
              !reducedMotionRef.current &&
              p.type === 'striker' &&
              speed > 920 &&
              now - lastWispAtRef.current > 28
            ) {
              lastWispAtRef.current = now;
              dustRef.current.push({
                x: p.x + (Math.random() - 0.5) * 14,
                y: p.y + (Math.random() - 0.5) * 14,
                vx: -p.vx * 0.025 + (Math.random() - 0.5) * 16,
                vy: -p.vy * 0.025 + (Math.random() - 0.5) * 16,
                radius: 5 + Math.random() * 6,
                startedAt: now,
                duration: 420,
                alpha: 0.08,
              });
            }
          }

          for (const evt of res.soundEvents) {
            soundEngine.playCollision(evt);
            if (evt.kind === 'coin' && evt.intensity > 0.2) {
              // Give nearby colliding coins crisp tangential spin kicks
              for (const p of piecesRef.current) {
                if (p.pocketed) continue;
                const d = Math.hypot(p.x - evt.x, p.y - evt.y);
                if (d < 42) {
                  const sign = (p.x - evt.x) * p.vy - (p.y - evt.y) * p.vx >= 0 ? 1 : -1;
                  const curr = pieceOmegasRef.current.get(p.id) ?? 0;
                  pieceOmegasRef.current.set(
                    p.id,
                    curr + sign * (1.8 + evt.intensity * 9.5)
                  );
                }
              }

              if (!reducedMotionRef.current) {
                ripplesRef.current.push({
                  x: evt.x,
                  y: evt.y,
                  startedAt: now,
                  duration: 280,
                  maxRadius: 16 + evt.intensity * 20,
                  color: 'rgba(255, 250, 240, ALPHA)',
                });
                if (evt.intensity > 0.28) {
                  spawnDustBurst(evt.x, evt.y, evt.intensity, now);
                }
                if (evt.intensity > 0.55) {
                  shakeEnergyRef.current = Math.min(
                    5.5,
                    Math.max(shakeEnergyRef.current, evt.intensity * 4.2)
                  );
                }
              }
            } else if (evt.kind === 'rail' && evt.intensity > 0.45 && !reducedMotionRef.current) {
              spawnDustBurst(evt.x, evt.y, evt.intensity * 0.75, now, 0.75);
              shakeEnergyRef.current = Math.min(
                4.8,
                Math.max(shakeEnergyRef.current, evt.intensity * 3.1)
              );
            }
          }

          for (const pkt of res.pocketedThisStep) {
            const p = piecesRef.current.find((item) => item.id === pkt.id);
            const pocket = POCKETS[pkt.pocketIndex];
            if (p && pocket) {
              pocketDropsRef.current.push({
                piece: { ...p },
                pocketX: pocket.x,
                pocketY: pocket.y,
                startedAt: now,
                duration: 280,
                angle: pieceAnglesRef.current.get(p.id) ?? 0,
              });
            }
          }

          if (!res.moving) {
            simulatingRef.current = false;
            accumulatorRef.current = 0;
            break;
          }
        }
      }

      // Decay subtle board impact micro-shake
      let shakeX = 0;
      let shakeY = 0;
      if (!reducedMotionRef.current && shakeEnergyRef.current > 0.08) {
        shakePhaseRef.current += dt * 62;
        shakeX = Math.sin(shakePhaseRef.current) * shakeEnergyRef.current;
        shakeY =
          Math.cos(shakePhaseRef.current * 1.37) * shakeEnergyRef.current * 0.85;
        shakeEnergyRef.current *= Math.exp(-13.5 * dt);
      } else {
        shakeEnergyRef.current = 0;
      }

      if (ripplesRef.current.length > 0) {
        ripplesRef.current = ripplesRef.current.filter(
          (r) => now - r.startedAt < r.duration
        );
      }
      if (dustRef.current.length > 0) {
        dustRef.current = dustRef.current.filter(
          (d) => now - d.startedAt < d.duration
        );
      }
      if (pocketDropsRef.current.length > 0) {
        pocketDropsRef.current = pocketDropsRef.current.filter(
          (d) => now - d.startedAt < d.duration
        );
      }

      const canvas = canvasRef.current;
      const staticBoard = staticBoardRef.current;
      if (canvas && staticBoard) {
        const dpr = Math.min(2, window.devicePixelRatio || 1);
        const rect = canvas.getBoundingClientRect();
        const targetW = Math.max(1, Math.round(rect.width * dpr));
        const targetH = Math.max(1, Math.round(rect.height * dpr));
        if (canvas.width !== targetW || canvas.height !== targetH) {
          canvas.width = targetW;
          canvas.height = targetH;
        }
        const ctx = canvas.getContext('2d');
        if (ctx) {
          ctx.save();
          ctx.scale(targetW / BOARD_SIZE, targetH / BOARD_SIZE);

          const activeRoom = roomRef.current;
          const myColor = colorRef.current;
          const isMyTurn = Boolean(
            activeRoom &&
              activeRoom.phase === 'PLAYING' &&
              activeRoom.turn === myColor
          );
          const canInteract = isMyTurn && !simulatingRef.current;
          const validStriker = isValidStrikerPosition(
            piecesRef.current,
            myColor,
            strikerXRef.current
          );

          renderCarromFrame(ctx, staticBoard, {
            pieces: piecesRef.current,
            pieceAngles: pieceAnglesRef.current,
            yourColor: myColor,
            turn: activeRoom ? activeRoom.turn : 'white',
            isMyTurn,
            canInteract,
            isValidStriker: validStriker,
            aim: aimRef.current,
            opponentPreview: opponentPreviewRef.current,
            ripples: ripplesRef.current,
            dust: dustRef.current,
            pocketDrops: pocketDropsRef.current,
            shakeX,
            shakeY,
            now,
            reducedMotion: reducedMotionRef.current,
            coinSprites: coinSpritesRef.current,
          });
          ctx.restore();
        }
      }

      rafId = requestAnimationFrame(loop);
    };

    rafId = requestAnimationFrame(loop);
    return () => {
      active = false;
      cancelAnimationFrame(rafId);
    };
  }, []);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) {
        return;
      }

      const activeRoom = roomRef.current;
      if (!activeRoom || activeRoom.phase !== 'PLAYING' || simulatingRef.current) {
        return;
      }
      if (activeRoom.turn !== colorRef.current) return;

      if (e.key === 'Escape' && dragModeRef.current === 'aim') {
        dragModeRef.current = 'none';
        aimRef.current.active = false;
        onAimPowerChangeRef.current(null);
        onSendPreviewRef.current({
          strikerX: strikerXRef.current,
          aiming: false,
          angle: 0,
          power: 0,
        });
        return;
      }

      if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
        e.preventDefault();
        const step = e.shiftKey ? 24 : 10;
        const visualDelta = e.key === 'ArrowLeft' ? -step : step;
        const canonicalDelta =
          colorRef.current === 'black' ? -visualDelta : visualDelta;
        const nextX = clampStrikerX(strikerXRef.current + canonicalDelta);
        strikerXRef.current = nextX;
        onStrikerXChangeRef.current(nextX);
        soundEngine.playSlideTick();
        onSendPreviewRef.current({
          strikerX: nextX,
          aiming: false,
          angle: 0,
          power: 0,
        });
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  function toCanonicalPoint(clientX: number, clientY: number): { x: number; y: number } {
    const canvas = canvasRef.current;
    if (!canvas) return { x: BOARD_CENTER, y: BOARD_CENTER };
    const rect = canvas.getBoundingClientRect();
    const vx = ((clientX - rect.left) / rect.width) * BOARD_SIZE;
    const vy = ((clientY - rect.top) / rect.height) * BOARD_SIZE;
    if (colorRef.current === 'black') {
      return { x: BOARD_SIZE - vx, y: BOARD_SIZE - vy };
    }
    return { x: vx, y: vy };
  }

  function emitThrottledPreview(preview: StrikerPreview, force = false): void {
    const now = performance.now();
    if (!force && now - lastPreviewSentRef.current < 38) return;
    lastPreviewSentRef.current = now;
    onSendPreviewRef.current(preview);
  }

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    soundEngine.unlock();
    const activeRoom = roomRef.current;
    if (
      !activeRoom ||
      activeRoom.phase !== 'PLAYING' ||
      activeRoom.turn !== colorRef.current ||
      simulatingRef.current
    ) {
      return;
    }

    const pt = toCanonicalPoint(e.clientX, e.clientY);
    const striker = piecesRef.current.find((p) => p.type === 'striker');
    if (!striker || striker.pocketed) return;

    const distToStriker = Math.hypot(pt.x - striker.x, pt.y - striker.y);
    const baselineY = getBaselineY(colorRef.current);
    const inBaselineBand =
      Math.abs(pt.y - baselineY) <= BASELINE_BAND_HEIGHT * 0.9 &&
      pt.x >= BASELINE_MIN_X - 30 &&
      pt.x <= BASELINE_MAX_X + 30;

    if (distToStriker <= STRIKER_RADIUS + 26) {
      e.currentTarget.setPointerCapture(e.pointerId);
      dragModeRef.current = 'aim';
      aimRef.current = {
        active: true,
        canceling: true,
        angle: colorRef.current === 'white' ? -Math.PI / 2 : Math.PI / 2,
        power: 0,
        dragDist: 0,
      };
      onAimPowerChangeRef.current(0);
    } else if (inBaselineBand) {
      e.currentTarget.setPointerCapture(e.pointerId);
      dragModeRef.current = 'slide';
      const nextX = clampStrikerX(pt.x);
      striker.x = nextX;
      strikerXRef.current = nextX;
      onStrikerXChangeRef.current(nextX);
      soundEngine.playSlideTick();
      emitThrottledPreview(
        { strikerX: nextX, aiming: false, angle: 0, power: 0 },
        true
      );
    }
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (dragModeRef.current === 'none') return;
    const activeRoom = roomRef.current;
    if (
      !activeRoom ||
      activeRoom.phase !== 'PLAYING' ||
      activeRoom.turn !== colorRef.current
    ) {
      return;
    }

    const pt = toCanonicalPoint(e.clientX, e.clientY);
    const striker = piecesRef.current.find((p) => p.type === 'striker');
    if (!striker) return;

    if (dragModeRef.current === 'slide') {
      const nextX = clampStrikerX(pt.x);
      if (Math.abs(nextX - strikerXRef.current) > 0.5) {
        striker.x = nextX;
        strikerXRef.current = nextX;
        onStrikerXChangeRef.current(nextX);
        if (Math.abs(Math.round(nextX) % 14) < 2) {
          soundEngine.playSlideTick();
        }
        emitThrottledPreview({
          strikerX: nextX,
          aiming: false,
          angle: 0,
          power: 0,
        });
      }
      return;
    }

    if (dragModeRef.current === 'aim') {
      const dx = striker.x - pt.x;
      const dy = striker.y - pt.y;
      const dist = Math.hypot(dx, dy);
      const canceling = dist < CANCEL_DRAG_RADIUS;
      const clampedDist = Math.min(MAX_DRAG_PULL, dist);
      const power = canceling
        ? 0
        : Math.max(
            0.05,
            (clampedDist - CANCEL_DRAG_RADIUS) /
              (MAX_DRAG_PULL - CANCEL_DRAG_RADIUS)
          );
      const angle = Math.atan2(dy, dx);

      aimRef.current = {
        active: true,
        canceling,
        angle,
        power: Math.min(1, power),
        dragDist: clampedDist,
      };
      onAimPowerChangeRef.current(canceling ? 0 : Math.min(1, power));

      emitThrottledPreview({
        strikerX: striker.x,
        aiming: !canceling,
        angle,
        power: Math.min(1, power),
      });
    }
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (dragModeRef.current === 'none') return;
    const mode = dragModeRef.current;
    dragModeRef.current = 'none';

    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }

    if (mode === 'aim') {
      const aim = aimRef.current;
      aimRef.current = { ...aim, active: false };
      onAimPowerChangeRef.current(null);

      const valid = isValidStrikerPosition(
        piecesRef.current,
        colorRef.current,
        strikerXRef.current
      );

      if (!aim.canceling && aim.power >= 0.05 && valid) {
        onSubmitStrikeRef.current({
          strikerX: strikerXRef.current,
          angle: aim.angle,
          power: aim.power,
        });
      } else {
        onSendPreviewRef.current({
          strikerX: strikerXRef.current,
          aiming: false,
          angle: 0,
          power: 0,
        });
      }
    }
  };

  const isMyTurn = Boolean(room && room.phase === 'PLAYING' && room.turn === yourColor);

  return (
    <canvas
      ref={canvasRef}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerUp}
      className={`block h-full w-full touch-none select-none rounded-[22px] shadow-[14px_34px_82px_-12px_rgba(0,0,0,0.82),0_12px_28px_-6px_rgba(0,0,0,0.6),0_0_0_1px_rgba(255,248,236,0.06)] ${
        isMyTurn ? 'cursor-crosshair' : 'cursor-default'
      }`}
      aria-label="Photorealistic Carrom board playing canvas"
    />
  );
}
