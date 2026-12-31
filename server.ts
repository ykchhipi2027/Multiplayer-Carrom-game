import { createServer } from 'node:http';
import { randomUUID } from 'node:crypto';
import next from 'next';
import { WebSocket, WebSocketServer } from 'ws';
import {
  FIXED_DT,
  MAX_NAME_LENGTH,
  MAX_SIMULATION_TICKS,
  PHYSICS_SYNC_EVERY_TICKS,
  RECONNECT_GRACE_MS,
  TOTAL_COINS_PER_PLAYER,
  TURN_DURATION_MS,
} from './lib/carrom/constants';
import {
  applyStrike,
  clampStrikerX,
  createInitialPieces,
  isValidStrikerPosition,
  placeStrikerForTurn,
  stepSimulation,
} from './lib/carrom/physics';
import {
  computeScoreBreakdown,
  otherColor,
  recountBoardCoins,
  resolveTurnAfterShot,
} from './lib/carrom/rules';
import type {
  ClientMessage,
  PhysicsPieceFrame,
  PieceType,
  PlayerColor,
  RoomSnapshot,
  ServerMessage,
  StrikeInput,
  StrikerPreview,
} from './lib/carrom/types';

const dev = process.env.NODE_ENV !== 'production';
const hostname = '0.0.0.0';
const port = Number.parseInt(process.env.PORT || '3000', 10);

interface SessionRecord {
  sessionId: string;
  name: string;
  ws: WebSocket | null;
  roomId: string | null;
  queueJoinedAt: number | null;
  lastPreviewAt: number;
  isAlive: boolean;
}

interface RoomRuntime {
  snapshot: RoomSnapshot;
  turnTimer: NodeJS.Timeout | null;
  simTimer: NodeJS.Timeout | null;
  disconnectTimers: Record<PlayerColor, NodeJS.Timeout | null>;
}

const sessions = new Map<string, SessionRecord>();
const socketToSession = new Map<WebSocket, string>();
const rooms = new Map<string, RoomRuntime>();
const matchmakingQueue: string[] = [];

function sanitizeName(raw: unknown): string {
  if (typeof raw !== 'string') {
    return `Player ${Math.floor(100 + Math.random() * 900)}`;
  }
  const cleaned = raw.replace(/\s+/g, ' ').trim().slice(0, MAX_NAME_LENGTH);
  if (!cleaned) {
    return `Player ${Math.floor(100 + Math.random() * 900)}`;
  }
  return cleaned;
}

function sendJson(ws: WebSocket | null | undefined, msg: ServerMessage): void {
  if (!ws || ws.readyState !== WebSocket.OPEN) return;
  try {
    ws.send(JSON.stringify(msg));
  } catch {
    // Socket may have dropped mid-send
  }
}

function getPlayerColor(room: RoomSnapshot, sessionId: string): PlayerColor | null {
  if (room.players.white.sessionId === sessionId) return 'white';
  if (room.players.black.sessionId === sessionId) return 'black';
  return null;
}

function cloneSnapshot(snapshot: RoomSnapshot): RoomSnapshot {
  return {
    ...snapshot,
    pieces: snapshot.pieces.map((p) => ({ ...p })),
    players: {
      white: { ...snapshot.players.white },
      black: { ...snapshot.players.black },
    },
    lastTurnSummary: snapshot.lastTurnSummary
      ? {
          ...snapshot.lastTurnSummary,
          pocketedIds: [...snapshot.lastTurnSummary.pocketedIds],
          pocketedTypes: [...snapshot.lastTurnSummary.pocketedTypes],
          events: [...snapshot.lastTurnSummary.events],
          respottedIds: [...snapshot.lastTurnSummary.respottedIds],
        }
      : null,
    scoreBreakdown: snapshot.scoreBreakdown
      ? { ...snapshot.scoreBreakdown }
      : null,
  };
}

function broadcastToRoom(runtime: RoomRuntime, msg: ServerMessage): void {
  const { white, black } = runtime.snapshot.players;
  const whiteSession = sessions.get(white.sessionId);
  const blackSession = sessions.get(black.sessionId);
  sendJson(whiteSession?.ws, msg);
  sendJson(blackSession?.ws, msg);
}

function clearRoomTimers(runtime: RoomRuntime): void {
  if (runtime.turnTimer) {
    clearTimeout(runtime.turnTimer);
    runtime.turnTimer = null;
  }
  if (runtime.simTimer) {
    clearInterval(runtime.simTimer);
    runtime.simTimer = null;
  }
  if (runtime.disconnectTimers.white) {
    clearTimeout(runtime.disconnectTimers.white);
    runtime.disconnectTimers.white = null;
  }
  if (runtime.disconnectTimers.black) {
    clearTimeout(runtime.disconnectTimers.black);
    runtime.disconnectTimers.black = null;
  }
}

function removeFromQueue(sessionId: string): boolean {
  const idx = matchmakingQueue.indexOf(sessionId);
  if (idx === -1) return false;
  matchmakingQueue.splice(idx, 1);
  const session = sessions.get(sessionId);
  if (session) session.queueJoinedAt = null;
  return true;
}

function broadcastQueueStatus(): void {
  const now = Date.now();
  const count = matchmakingQueue.length;
  for (const sid of matchmakingQueue) {
    const s = sessions.get(sid);
    if (!s) continue;
    sendJson(s.ws, {
      type: 'queue:status',
      inQueue: true,
      queueCount: count,
      joinedAt: s.queueJoinedAt,
      serverTime: now,
    });
  }
}

function scheduleTurnTimeout(runtime: RoomRuntime): void {
  if (runtime.turnTimer) {
    clearTimeout(runtime.turnTimer);
    runtime.turnTimer = null;
  }
  if (runtime.snapshot.phase !== 'PLAYING') return;

  const expectedTurnNumber = runtime.snapshot.turnNumber;
  const deadline = Date.now() + TURN_DURATION_MS;
  runtime.snapshot.turnDeadlineAt = deadline;

  runtime.turnTimer = setTimeout(() => {
    const room = runtime.snapshot;
    if (
      room.phase !== 'PLAYING' ||
      room.turnNumber !== expectedTurnNumber
    ) {
      return;
    }

    const shooter = room.turn;
    const summary = resolveTurnAfterShot(room, []);
    summary.events = ['timeout', ...summary.events.filter((e) => e !== 'miss')];
    summary.message = `${shooter === 'white' ? 'White' : 'Black'} ran out of time · Turn passed`;
    room.lastTurnSummary = summary;
    room.turnNumber += 1;

    if (room.phase === 'PLAYING') {
      scheduleTurnTimeout(runtime);
    }

    broadcastToRoom(runtime, {
      type: 'turn:settled',
      room: cloneSnapshot(room),
      serverTime: Date.now(),
    });
  }, TURN_DURATION_MS + 150);
}

function createRoom(
  whiteSession: SessionRecord,
  blackSession: SessionRecord,
  boardNumber = 1,
  roomId: string = randomUUID()
): RoomRuntime {
  const now = Date.now();
  const pieces = createInitialPieces();
  placeStrikerForTurn(pieces, 'white');

  const snapshot: RoomSnapshot = {
    roomId,
    boardNumber,
    phase: 'PLAYING',
    turn: 'white',
    turnNumber: 1,
    turnDeadlineAt: now + TURN_DURATION_MS,
    turnDurationMs: TURN_DURATION_MS,
    startedAt: now,
    queenState: 'on_board',
    pieces,
    players: {
      white: {
        sessionId: whiteSession.sessionId,
        name: whiteSession.name,
        color: 'white',
        coinsRemaining: TOTAL_COINS_PER_PLAYER,
        coinsPocketed: 0,
        penaltyDue: 0,
        connected: Boolean(
          whiteSession.ws && whiteSession.ws.readyState === WebSocket.OPEN
        ),
        wantsRematch: false,
        disconnectDeadlineAt: null,
      },
      black: {
        sessionId: blackSession.sessionId,
        name: blackSession.name,
        color: 'black',
        coinsRemaining: TOTAL_COINS_PER_PLAYER,
        coinsPocketed: 0,
        penaltyDue: 0,
        connected: Boolean(
          blackSession.ws && blackSession.ws.readyState === WebSocket.OPEN
        ),
        wantsRematch: false,
        disconnectDeadlineAt: null,
      },
    },
    lastTurnSummary: null,
    winner: null,
    winReason: null,
    scoreBreakdown: null,
  };

  recountBoardCoins(snapshot);

  const runtime: RoomRuntime = {
    snapshot,
    turnTimer: null,
    simTimer: null,
    disconnectTimers: { white: null, black: null },
  };

  rooms.set(roomId, runtime);
  whiteSession.roomId = roomId;
  blackSession.roomId = roomId;
  removeFromQueue(whiteSession.sessionId);
  removeFromQueue(blackSession.sessionId);

  scheduleTurnTimeout(runtime);

  sendJson(whiteSession.ws, {
    type: 'match:started',
    room: cloneSnapshot(snapshot),
    yourColor: 'white',
    serverTime: now,
  });
  sendJson(blackSession.ws, {
    type: 'match:started',
    room: cloneSnapshot(snapshot),
    yourColor: 'black',
    serverTime: now,
  });

  return runtime;
}

function tryMatchmaking(): void {
  // Prune any dead/non-open sessions before pairing
  for (let i = matchmakingQueue.length - 1; i >= 0; i--) {
    const sid = matchmakingQueue[i];
    const s = sessions.get(sid);
    if (!s || !s.ws || s.ws.readyState !== WebSocket.OPEN || s.roomId) {
      matchmakingQueue.splice(i, 1);
      if (s) s.queueJoinedAt = null;
    }
  }

  while (matchmakingQueue.length >= 2) {
    const idA = matchmakingQueue.shift()!;
    const idB = matchmakingQueue.shift()!;
    const a = sessions.get(idA);
    const b = sessions.get(idB);
    if (!a || !b) continue;

    // Randomize starting color assignment fairly
    if (Math.random() < 0.5) {
      createRoom(a, b, 1);
    } else {
      createRoom(b, a, 1);
    }
  }

  broadcastQueueStatus();
}

function startAuthoritativeSimulation(
  runtime: RoomRuntime,
  shooter: PlayerColor,
  strike: StrikeInput
): void {
  const room = runtime.snapshot;
  if (runtime.turnTimer) {
    clearTimeout(runtime.turnTimer);
    runtime.turnTimer = null;
  }

  room.phase = 'SIMULATING';
  const simPieces = applyStrike(room.pieces, shooter, strike);
  room.pieces = simPieces;

  const activeTurnNumber = room.turnNumber;

  broadcastToRoom(runtime, {
    type: 'strike:executed',
    turnNumber: activeTurnNumber,
    shooter,
    strike,
    pieces: simPieces.map((p) => ({ ...p })),
    serverTime: Date.now(),
  });

  const pocketedInOrder: Array<{ id: string; type: PieceType }> = [];
  let tick = 0;

  if (runtime.simTimer) {
    clearInterval(runtime.simTimer);
    runtime.simTimer = null;
  }

  runtime.simTimer = setInterval(() => {
    // Guard against room teardown
    if (!rooms.has(room.roomId) || room.phase !== 'SIMULATING') {
      if (runtime.simTimer) {
        clearInterval(runtime.simTimer);
        runtime.simTimer = null;
      }
      return;
    }

    const res = stepSimulation(simPieces, FIXED_DT);
    tick += 1;

    for (const pkt of res.pocketedThisStep) {
      pocketedInOrder.push({ id: pkt.id, type: pkt.type });
    }

    if (tick % PHYSICS_SYNC_EVERY_TICKS === 0 || !res.moving || tick >= MAX_SIMULATION_TICKS) {
      const frames: PhysicsPieceFrame[] = simPieces.map((p) => ({
        id: p.id,
        x: Math.round(p.x * 100) / 100,
        y: Math.round(p.y * 100) / 100,
        vx: Math.round(p.vx * 100) / 100,
        vy: Math.round(p.vy * 100) / 100,
        pocketed: p.pocketed,
      }));

      broadcastToRoom(runtime, {
        type: 'physics:sync',
        turnNumber: activeTurnNumber,
        tick,
        pieces: frames,
        serverTime: Date.now(),
      });
    }

    if (!res.moving || tick >= MAX_SIMULATION_TICKS) {
      if (runtime.simTimer) {
        clearInterval(runtime.simTimer);
        runtime.simTimer = null;
      }

      // Guarantee zero velocity before referee resolution
      for (const p of simPieces) {
        p.vx = 0;
        p.vy = 0;
      }

      resolveTurnAfterShot(room, pocketedInOrder);
      room.turnNumber += 1;

      scheduleTurnTimeout(runtime);

      broadcastToRoom(runtime, {
        type: 'turn:settled',
        room: cloneSnapshot(room),
        serverTime: Date.now(),
      });
    }
  }, Math.round(FIXED_DT * 1000));
}

function finalizeForfeit(
  runtime: RoomRuntime,
  forfeitingColor: PlayerColor,
  reason: 'forfeit' | 'resign'
): void {
  const room = runtime.snapshot;
  if (room.phase === 'GAME_OVER') return;

  if (runtime.turnTimer) {
    clearTimeout(runtime.turnTimer);
    runtime.turnTimer = null;
  }
  if (runtime.simTimer) {
    clearInterval(runtime.simTimer);
    runtime.simTimer = null;
  }
  if (runtime.disconnectTimers.white) {
    clearTimeout(runtime.disconnectTimers.white);
    runtime.disconnectTimers.white = null;
  }
  if (runtime.disconnectTimers.black) {
    clearTimeout(runtime.disconnectTimers.black);
    runtime.disconnectTimers.black = null;
  }

  const winner = otherColor(forfeitingColor);
  room.phase = 'GAME_OVER';
  room.winner = winner;
  room.winReason = reason;
  room.scoreBreakdown = computeScoreBreakdown(room, winner);
  room.turnNumber += 1;

  broadcastToRoom(runtime, {
    type: 'turn:settled',
    room: cloneSnapshot(room),
    serverTime: Date.now(),
  });
}

function detachSessionFromRoom(session: SessionRecord): void {
  if (!session.roomId) return;
  const runtime = rooms.get(session.roomId);
  const oldRoomId = session.roomId;
  session.roomId = null;

  if (!runtime) return;

  const color = getPlayerColor(runtime.snapshot, session.sessionId);
  if (color && runtime.snapshot.phase !== 'GAME_OVER') {
    finalizeForfeit(runtime, color, 'resign');
  } else if (color && runtime.snapshot.phase === 'GAME_OVER') {
    // Opponent cannot rematch someone who left the room
    runtime.snapshot.players[color].connected = false;
    runtime.snapshot.players[color].wantsRematch = false;
    broadcastToRoom(runtime, {
      type: 'player:presence',
      color,
      connected: false,
      disconnectDeadlineAt: null,
      serverTime: Date.now(),
    });
  }

  // Delete room once neither session belongs to it
  const whiteS = sessions.get(runtime.snapshot.players.white.sessionId);
  const blackS = sessions.get(runtime.snapshot.players.black.sessionId);
  if (whiteS?.roomId !== oldRoomId && blackS?.roomId !== oldRoomId) {
    clearRoomTimers(runtime);
    rooms.delete(oldRoomId);
  }
}

function handleMessage(ws: WebSocket, raw: string): void {
  let msg: ClientMessage;
  try {
    msg = JSON.parse(raw) as ClientMessage;
  } catch {
    return;
  }

  if (!msg || typeof msg !== 'object' || typeof msg.type !== 'string') {
    return;
  }

  if (msg.type === 'session:hello') {
    const requestedId =
      typeof msg.sessionId === 'string' && msg.sessionId.length >= 8 && msg.sessionId.length <= 64
        ? msg.sessionId
        : randomUUID();
    const cleanName = sanitizeName(msg.name);

    let session = sessions.get(requestedId);
    if (session) {
      // Detach old socket reference if replacing a reconnecting tab
      if (session.ws && session.ws !== ws) {
        socketToSession.delete(session.ws);
        try {
          session.ws.close(1000, 'replaced');
        } catch {
          // ignore
        }
      }
      session.ws = ws;
      session.name = cleanName;
      session.isAlive = true;
    } else {
      session = {
        sessionId: requestedId,
        name: cleanName,
        ws,
        roomId: null,
        queueJoinedAt: null,
        lastPreviewAt: 0,
        isAlive: true,
      };
      sessions.set(requestedId, session);
    }

    socketToSession.set(ws, session.sessionId);

    // Handle active room reconnect seamlessly
    let activeRoom: RoomSnapshot | null = null;
    let yourColor: PlayerColor | null = null;

    if (session.roomId) {
      const runtime = rooms.get(session.roomId);
      if (runtime) {
        const color = getPlayerColor(runtime.snapshot, session.sessionId);
        if (color) {
          yourColor = color;
          runtime.snapshot.players[color].name = session.name;
          runtime.snapshot.players[color].connected = true;
          runtime.snapshot.players[color].disconnectDeadlineAt = null;
          if (runtime.disconnectTimers[color]) {
            clearTimeout(runtime.disconnectTimers[color]);
            runtime.disconnectTimers[color] = null;
          }
          activeRoom = cloneSnapshot(runtime.snapshot);

          // Notify opponent that player is back
          const opp = otherColor(color);
          const oppSession = sessions.get(
            runtime.snapshot.players[opp].sessionId
          );
          sendJson(oppSession?.ws, {
            type: 'player:presence',
            color,
            connected: true,
            disconnectDeadlineAt: null,
            serverTime: Date.now(),
          });
        } else {
          session.roomId = null;
        }
      } else {
        session.roomId = null;
      }
    }

    sendJson(ws, {
      type: 'session:ready',
      sessionId: session.sessionId,
      name: session.name,
      queueCount: matchmakingQueue.length,
      inQueue: matchmakingQueue.includes(session.sessionId),
      activeRoom,
      yourColor,
      serverTime: Date.now(),
    });
    return;
  }

  const sessionId = socketToSession.get(ws);
  if (!sessionId) {
    sendJson(ws, { type: 'error:notice', message: 'Session not initialized' });
    return;
  }
  const session = sessions.get(sessionId);
  if (!session) return;

  switch (msg.type) {
    case 'session:rename': {
      session.name = sanitizeName(msg.name);
      if (session.roomId) {
        const runtime = rooms.get(session.roomId);
        if (runtime) {
          const color = getPlayerColor(runtime.snapshot, session.sessionId);
          if (color) {
            runtime.snapshot.players[color].name = session.name;
          }
        }
      }
      break;
    }

    case 'queue:join': {
      if (session.roomId) {
        const existingRuntime = rooms.get(session.roomId);
        if (existingRuntime && existingRuntime.snapshot.phase !== 'GAME_OVER') {
          sendJson(ws, {
            type: 'error:notice',
            message: 'You are already in an active match',
          });
          return;
        }
        detachSessionFromRoom(session);
      }

      if (!matchmakingQueue.includes(session.sessionId)) {
        session.queueJoinedAt = Date.now();
        matchmakingQueue.push(session.sessionId);
      }

      tryMatchmaking();
      break;
    }

    case 'queue:leave': {
      if (removeFromQueue(session.sessionId)) {
        sendJson(ws, {
          type: 'queue:status',
          inQueue: false,
          queueCount: matchmakingQueue.length,
          joinedAt: null,
          serverTime: Date.now(),
        });
        broadcastQueueStatus();
      }
      break;
    }

    case 'striker:preview': {
      if (!session.roomId) return;
      const runtime = rooms.get(session.roomId);
      if (!runtime || runtime.snapshot.phase !== 'PLAYING') return;

      const color = getPlayerColor(runtime.snapshot, session.sessionId);
      if (!color || runtime.snapshot.turn !== color) return;

      const now = Date.now();
      if (now - session.lastPreviewAt < 30) return; // throttle ~33Hz max
      session.lastPreviewAt = now;

      const rawPreview = msg.preview as Partial<StrikerPreview>;
      if (
        !rawPreview ||
        typeof rawPreview.strikerX !== 'number' ||
        !Number.isFinite(rawPreview.strikerX)
      ) {
        return;
      }

      const preview: StrikerPreview = {
        strikerX: clampStrikerX(rawPreview.strikerX),
        aiming: Boolean(rawPreview.aiming),
        angle:
          typeof rawPreview.angle === 'number' && Number.isFinite(rawPreview.angle)
            ? rawPreview.angle
            : -Math.PI / 2,
        power:
          typeof rawPreview.power === 'number' && Number.isFinite(rawPreview.power)
            ? Math.max(0, Math.min(1, rawPreview.power))
            : 0,
      };

      const opp = otherColor(color);
      const oppSession = sessions.get(runtime.snapshot.players[opp].sessionId);
      sendJson(oppSession?.ws, {
        type: 'opponent:preview',
        color,
        preview,
      });
      break;
    }

    case 'strike:submit': {
      if (!session.roomId) return;
      const runtime = rooms.get(session.roomId);
      if (!runtime || runtime.snapshot.phase !== 'PLAYING') return;

      const color = getPlayerColor(runtime.snapshot, session.sessionId);
      if (!color || runtime.snapshot.turn !== color) {
        sendJson(ws, { type: 'error:notice', message: 'Not your turn yet' });
        return;
      }

      const rawStrike = msg.strike as Partial<StrikeInput>;
      if (
        !rawStrike ||
        typeof rawStrike.strikerX !== 'number' ||
        typeof rawStrike.angle !== 'number' ||
        typeof rawStrike.power !== 'number' ||
        !Number.isFinite(rawStrike.strikerX) ||
        !Number.isFinite(rawStrike.angle) ||
        !Number.isFinite(rawStrike.power)
      ) {
        sendJson(ws, { type: 'error:notice', message: 'Invalid shot parameters' });
        return;
      }

      const clampedX = clampStrikerX(rawStrike.strikerX);
      if (!isValidStrikerPosition(runtime.snapshot.pieces, color, clampedX)) {
        sendJson(ws, {
          type: 'error:notice',
          message: 'Move striker clear of overlapping coins before shooting',
        });
        return;
      }

      const power = Math.max(0.05, Math.min(1, rawStrike.power));
      const strike: StrikeInput = {
        strikerX: clampedX,
        angle: rawStrike.angle,
        power,
      };

      startAuthoritativeSimulation(runtime, color, strike);
      break;
    }

    case 'match:resign': {
      if (!session.roomId) return;
      const runtime = rooms.get(session.roomId);
      if (!runtime || runtime.snapshot.phase === 'GAME_OVER') return;
      const color = getPlayerColor(runtime.snapshot, session.sessionId);
      if (!color) return;
      finalizeForfeit(runtime, color, 'resign');
      break;
    }

    case 'match:rematch': {
      if (!session.roomId) return;
      const runtime = rooms.get(session.roomId);
      if (!runtime || runtime.snapshot.phase !== 'GAME_OVER') return;
      const color = getPlayerColor(runtime.snapshot, session.sessionId);
      if (!color) return;

      const opp = otherColor(color);
      if (!runtime.snapshot.players[opp].connected) {
        sendJson(ws, {
          type: 'error:notice',
          message: 'Opponent has left the match',
        });
        return;
      }

      runtime.snapshot.players[color].wantsRematch =
        !runtime.snapshot.players[color].wantsRematch;

      const whiteWants = runtime.snapshot.players.white.wantsRematch;
      const blackWants = runtime.snapshot.players.black.wantsRematch;

      broadcastToRoom(runtime, {
        type: 'match:rematch_state',
        whiteWantsRematch: whiteWants,
        blackWantsRematch: blackWants,
      });

      if (whiteWants && blackWants) {
        const oldWhite = sessions.get(runtime.snapshot.players.white.sessionId);
        const oldBlack = sessions.get(runtime.snapshot.players.black.sessionId);
        const nextBoard = runtime.snapshot.boardNumber + 1;
        const roomId = runtime.snapshot.roomId;
        clearRoomTimers(runtime);
        if (oldWhite && oldBlack) {
          // Swap colors for rematch fairness
          createRoom(oldBlack, oldWhite, nextBoard, roomId);
        }
      }
      break;
    }

    case 'match:leave': {
      detachSessionFromRoom(session);
      sendJson(ws, {
        type: 'match:left',
        queueCount: matchmakingQueue.length,
      });
      break;
    }
  }
}

function handleDisconnect(ws: WebSocket): void {
  const sessionId = socketToSession.get(ws);
  socketToSession.delete(ws);
  if (!sessionId) return;

  const session = sessions.get(sessionId);
  if (!session || session.ws !== ws) return;

  session.ws = null;

  if (removeFromQueue(sessionId)) {
    broadcastQueueStatus();
  }

  if (session.roomId) {
    const runtime = rooms.get(session.roomId);
    if (!runtime) {
      session.roomId = null;
      return;
    }

    const color = getPlayerColor(runtime.snapshot, sessionId);
    if (!color) return;

    runtime.snapshot.players[color].connected = false;
    const deadline =
      runtime.snapshot.phase === 'GAME_OVER'
        ? null
        : Date.now() + RECONNECT_GRACE_MS;
    runtime.snapshot.players[color].disconnectDeadlineAt = deadline;

    const opp = otherColor(color);
    const oppSession = sessions.get(runtime.snapshot.players[opp].sessionId);
    sendJson(oppSession?.ws, {
      type: 'player:presence',
      color,
      connected: false,
      disconnectDeadlineAt: deadline,
      serverTime: Date.now(),
    });

    if (runtime.snapshot.phase !== 'GAME_OVER') {
      if (runtime.disconnectTimers[color]) {
        clearTimeout(runtime.disconnectTimers[color]);
      }
      runtime.disconnectTimers[color] = setTimeout(() => {
        if (!runtime.snapshot.players[color].connected) {
          finalizeForfeit(runtime, color, 'forfeit');
        }
      }, RECONNECT_GRACE_MS);
    }
  }
}

async function bootstrap() {
  const app = next({ dev, hostname, port });
  const handle = app.getRequestHandler();
  await app.prepare();

  const server = createServer((req, res) => {
    handle(req, res);
  });

  const wss = new WebSocketServer({ noServer: true });

  server.on('upgrade', (req, socket, head) => {
    try {
      const url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
      if (url.pathname === '/ws') {
        wss.handleUpgrade(req, socket, head, (ws) => {
          wss.emit('connection', ws, req);
        });
        return;
      }
    } catch {
      socket.destroy();
      return;
    }
    // Leave other upgrades (e.g., internal Next paths) unhandled
  });

  wss.on('connection', (ws: WebSocket) => {
    ws.on('pong', () => {
      const sid = socketToSession.get(ws);
      if (sid) {
        const s = sessions.get(sid);
        if (s) s.isAlive = true;
      }
    });

    ws.on('message', (data) => {
      handleMessage(ws, data.toString());
    });

    ws.on('close', () => {
      handleDisconnect(ws);
    });

    ws.on('error', () => {
      handleDisconnect(ws);
    });
  });

  // Heartbeat keepalive sweep every 25s
  const heartbeat = setInterval(() => {
    for (const ws of wss.clients) {
      const sid = socketToSession.get(ws);
      const s = sid ? sessions.get(sid) : undefined;
      if (s && !s.isAlive) {
        ws.terminate();
        continue;
      }
      if (s) s.isAlive = false;
      ws.ping();
    }
  }, 25_000);

  wss.on('close', () => {
    clearInterval(heartbeat);
  });

  server.listen(port, hostname, () => {
    console.log(`> Karo ready on http://localhost:${port} (WS /ws)`);
  });
}

bootstrap().catch((err) => {
  console.error('Failed to start Karo server:', err);
  process.exit(1);
});
