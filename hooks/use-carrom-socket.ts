'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { MAX_NAME_LENGTH } from '@/lib/carrom/constants';
import type {
  ClientMessage,
  PhysicsPieceFrame,
  Piece,
  PlayerColor,
  RoomSnapshot,
  ServerMessage,
  StrikeInput,
  StrikerPreview,
} from '@/lib/carrom/types';

export type ConnectionState = 'connecting' | 'connected' | 'reconnecting' | 'offline';

export interface StrikeEventPayload {
  id: number;
  turnNumber: number;
  shooter: PlayerColor;
  strike: StrikeInput;
  pieces: Piece[];
}

export interface PhysicsSyncPayload {
  id: number;
  turnNumber: number;
  tick: number;
  pieces: PhysicsPieceFrame[];
}

export interface NoticeState {
  id: number;
  text: string;
  tone: 'neutral' | 'brass' | 'crimson';
}

const SESSION_KEY = 'karo_session_id';
const NAME_KEY = 'karo_guest_name';

function randomGuestName(): string {
  return `Player ${Math.floor(100 + Math.random() * 900)}`;
}

function getOrCreateGuestName(): string {
  if (typeof window === 'undefined') return 'Player';
  const stored = window.localStorage.getItem(NAME_KEY);
  if (stored && stored.trim()) return stored.trim().slice(0, MAX_NAME_LENGTH);
  const generated = randomGuestName();
  window.localStorage.setItem(NAME_KEY, generated);
  return generated;
}

function getStoredSessionId(): string | undefined {
  if (typeof window === 'undefined') return undefined;
  return window.sessionStorage.getItem(SESSION_KEY) || undefined;
}

export interface UseCarromSocketResult {
  connectionState: ConnectionState;
  sessionId: string | null;
  guestName: string;
  setGuestName: (nextName: string) => void;
  inQueue: boolean;
  queueCount: number;
  queueJoinedAt: number | null;
  room: RoomSnapshot | null;
  yourColor: PlayerColor | null;
  opponentPreview: StrikerPreview | null;
  serverTimeOffset: number;
  notice: NoticeState | null;
  clearNotice: () => void;
  joinQueue: () => void;
  leaveQueue: () => void;
  sendPreview: (preview: StrikerPreview) => void;
  submitStrike: (strike: StrikeInput) => void;
  toggleRematch: () => void;
  resignMatch: () => void;
  leaveMatch: () => void;
  strikeEventRef: React.MutableRefObject<StrikeEventPayload | null>;
  syncEventRef: React.MutableRefObject<PhysicsSyncPayload | null>;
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

export function useCarromSocket(): UseCarromSocketResult {
  const [connectionState, setConnectionState] =
    useState<ConnectionState>('connecting');
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [guestName, setGuestNameState] = useState<string>('Player');
  const [inQueue, setInQueue] = useState(false);
  const [queueCount, setQueueCount] = useState(0);
  const [queueJoinedAt, setQueueJoinedAt] = useState<number | null>(null);
  const [room, setRoom] = useState<RoomSnapshot | null>(null);
  const [yourColor, setYourColor] = useState<PlayerColor | null>(null);
  const [opponentPreview, setOpponentPreview] = useState<StrikerPreview | null>(
    null
  );
  const [serverTimeOffset, setServerTimeOffset] = useState(0);
  const [notice, setNotice] = useState<NoticeState | null>(null);

  const wsRef = useRef<WebSocket | null>(null);
  const reconnectTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const reconnectAttemptRef = useRef(0);
  const noticeCounterRef = useRef(0);
  const eventCounterRef = useRef(0);
  const guestNameRef = useRef('Player');
  const mountedRef = useRef(true);
  const noticeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const strikeEventRef = useRef<StrikeEventPayload | null>(null);
  const syncEventRef = useRef<PhysicsSyncPayload | null>(null);
  const onStrikeCallbackRef = useRef<
    ((payload: StrikeEventPayload) => void) | null
  >(null);
  const onSyncCallbackRef = useRef<
    ((payload: PhysicsSyncPayload) => void) | null
  >(null);
  const onMatchStartCallbackRef = useRef<
    ((room: RoomSnapshot, yourColor: PlayerColor) => void) | null
  >(null);
  const onTurnSettledCallbackRef = useRef<((room: RoomSnapshot) => void) | null>(
    null
  );

  const pushNotice = useCallback(
    (text: string, tone: NoticeState['tone'] = 'neutral', durationMs = 3600) => {
      noticeCounterRef.current += 1;
      const id = noticeCounterRef.current;
      setNotice({ id, text, tone });
      if (noticeTimerRef.current) clearTimeout(noticeTimerRef.current);
      noticeTimerRef.current = setTimeout(() => {
        setNotice((curr) => (curr && curr.id === id ? null : curr));
      }, durationMs);
    },
    []
  );

  const clearNotice = useCallback(() => {
    setNotice(null);
  }, []);

  const send = useCallback((msg: ClientMessage) => {
    const ws = wsRef.current;
    if (!ws || ws.readyState !== WebSocket.OPEN) return;
    try {
      ws.send(JSON.stringify(msg));
    } catch {
      // handled by close/reconnect
    }
  }, []);

  const setGuestName = useCallback(
    (nextName: string) => {
      const trimmed = nextName.slice(0, MAX_NAME_LENGTH);
      setGuestNameState(trimmed);
      guestNameRef.current = trimmed.trim() || guestNameRef.current;
      if (typeof window !== 'undefined') {
        const cleaned = trimmed.trim();
        if (cleaned) window.localStorage.setItem(NAME_KEY, cleaned);
      }
      if (trimmed.trim()) {
        send({ type: 'session:rename', name: trimmed.trim() });
      }
    },
    [send]
  );

  useEffect(() => {
    mountedRef.current = true;
    const initialName = getOrCreateGuestName();
    guestNameRef.current = initialName;

    const connect = (isReconnect = false) => {
      if (!mountedRef.current) return;
      const protocol = window.location.protocol === 'https:' ? 'wss' : 'ws';
      const url = `${protocol}://${window.location.host}/ws`;

      if (isReconnect) {
        setConnectionState('reconnecting');
      }

      let ws: WebSocket;
      try {
        ws = new WebSocket(url);
      } catch {
        setConnectionState('offline');
        return;
      }

      wsRef.current = ws;

      ws.addEventListener('open', () => {
        if (!mountedRef.current) return;
        reconnectAttemptRef.current = 0;
        setConnectionState('connected');
        const hello: ClientMessage = {
          type: 'session:hello',
          sessionId: getStoredSessionId(),
          name: guestNameRef.current,
        };
        ws.send(JSON.stringify(hello));
      });

      ws.addEventListener('message', (event) => {
        if (!mountedRef.current) return;
        let msg: ServerMessage;
        try {
          msg = JSON.parse(String(event.data)) as ServerMessage;
        } catch {
          return;
        }

        switch (msg.type) {
          case 'session:ready': {
            window.sessionStorage.setItem(SESSION_KEY, msg.sessionId);
            setSessionId(msg.sessionId);
            setGuestNameState(msg.name);
            guestNameRef.current = msg.name;
            setQueueCount(msg.queueCount);
            setInQueue(msg.inQueue);
            setServerTimeOffset(msg.serverTime - Date.now());
            if (msg.activeRoom && msg.yourColor) {
              setRoom(msg.activeRoom);
              setYourColor(msg.yourColor);
              setOpponentPreview(null);
              onTurnSettledCallbackRef.current?.(msg.activeRoom);
            }
            break;
          }

          case 'queue:status': {
            setInQueue(msg.inQueue);
            setQueueCount(msg.queueCount);
            setQueueJoinedAt(msg.joinedAt);
            setServerTimeOffset(msg.serverTime - Date.now());
            break;
          }

          case 'match:started': {
            setInQueue(false);
            setQueueJoinedAt(null);
            setRoom(msg.room);
            setYourColor(msg.yourColor);
            setOpponentPreview(null);
            setServerTimeOffset(msg.serverTime - Date.now());
            onMatchStartCallbackRef.current?.(msg.room, msg.yourColor);
            pushNotice(
              msg.yourColor === 'white'
                ? 'Match started · You play White and break first'
                : 'Match started · You play Black',
              'brass',
              3200
            );
            break;
          }

          case 'opponent:preview': {
            setOpponentPreview(msg.preview);
            break;
          }

          case 'strike:executed': {
            eventCounterRef.current += 1;
            const payload: StrikeEventPayload = {
              id: eventCounterRef.current,
              turnNumber: msg.turnNumber,
              shooter: msg.shooter,
              strike: msg.strike,
              pieces: msg.pieces,
            };
            strikeEventRef.current = payload;
            setOpponentPreview(null);
            setRoom((prev) =>
              prev ? { ...prev, phase: 'SIMULATING' } : prev
            );
            onStrikeCallbackRef.current?.(payload);
            break;
          }

          case 'physics:sync': {
            eventCounterRef.current += 1;
            const payload: PhysicsSyncPayload = {
              id: eventCounterRef.current,
              turnNumber: msg.turnNumber,
              tick: msg.tick,
              pieces: msg.pieces,
            };
            syncEventRef.current = payload;
            onSyncCallbackRef.current?.(payload);
            break;
          }

          case 'turn:settled': {
            setRoom(msg.room);
            setOpponentPreview(null);
            setServerTimeOffset(msg.serverTime - Date.now());
            onTurnSettledCallbackRef.current?.(msg.room);

            const summary = msg.room.lastTurnSummary;
            if (summary && msg.room.phase !== 'GAME_OVER') {
              const isFoul =
                summary.events.includes('striker_foul') ||
                summary.events.includes('premature_final') ||
                summary.events.includes('queen_returned') ||
                summary.events.includes('timeout');
              const isQueen =
                summary.events.includes('queen_pocketed') ||
                summary.events.includes('queen_covered');
              pushNotice(
                summary.message,
                isFoul ? 'crimson' : isQueen ? 'brass' : 'neutral',
                isQueen || isFoul ? 4200 : 2800
              );
            }
            break;
          }

          case 'player:presence': {
            setServerTimeOffset(msg.serverTime - Date.now());
            setRoom((prev) => {
              if (!prev) return prev;
              return {
                ...prev,
                players: {
                  ...prev.players,
                  [msg.color]: {
                    ...prev.players[msg.color],
                    connected: msg.connected,
                    disconnectDeadlineAt: msg.disconnectDeadlineAt,
                  },
                },
              };
            });
            if (!msg.connected && msg.disconnectDeadlineAt) {
              pushNotice(
                'Opponent disconnected · Waiting to reconnect',
                'crimson',
                5000
              );
            } else if (msg.connected) {
              pushNotice('Opponent reconnected', 'brass', 2600);
            }
            break;
          }

          case 'match:rematch_state': {
            setRoom((prev) => {
              if (!prev) return prev;
              return {
                ...prev,
                players: {
                  white: {
                    ...prev.players.white,
                    wantsRematch: msg.whiteWantsRematch,
                  },
                  black: {
                    ...prev.players.black,
                    wantsRematch: msg.blackWantsRematch,
                  },
                },
              };
            });
            break;
          }

          case 'match:left': {
            setRoom(null);
            setYourColor(null);
            setOpponentPreview(null);
            setInQueue(false);
            setQueueJoinedAt(null);
            setQueueCount(msg.queueCount);
            break;
          }

          case 'error:notice': {
            pushNotice(msg.message, 'crimson', 3400);
            break;
          }
        }
      });

      ws.addEventListener('close', () => {
        if (!mountedRef.current) return;
        wsRef.current = null;
        setConnectionState('reconnecting');
        const delay = Math.min(5000, 600 * Math.pow(1.6, reconnectAttemptRef.current));
        reconnectAttemptRef.current += 1;
        reconnectTimerRef.current = setTimeout(() => connect(true), delay);
      });

      ws.addEventListener('error', () => {
        // Close listener handles reconnect cleanly
      });
    };

    connect(false);

    return () => {
      mountedRef.current = false;
      if (reconnectTimerRef.current) clearTimeout(reconnectTimerRef.current);
      if (noticeTimerRef.current) clearTimeout(noticeTimerRef.current);
      if (wsRef.current) {
        wsRef.current.close();
        wsRef.current = null;
      }
    };
  }, [pushNotice]);

  const joinQueue = useCallback(() => {
    const cleaned = guestNameRef.current.trim();
    if (cleaned) {
      send({ type: 'session:rename', name: cleaned });
    }
    send({ type: 'queue:join' });
  }, [send]);

  const leaveQueue = useCallback(() => {
    send({ type: 'queue:leave' });
  }, [send]);

  const sendPreview = useCallback(
    (preview: StrikerPreview) => {
      send({ type: 'striker:preview', preview });
    },
    [send]
  );

  const submitStrike = useCallback(
    (strike: StrikeInput) => {
      send({ type: 'strike:submit', strike });
    },
    [send]
  );

  const toggleRematch = useCallback(() => {
    send({ type: 'match:rematch' });
  }, [send]);

  const resignMatch = useCallback(() => {
    send({ type: 'match:resign' });
  }, [send]);

  const leaveMatch = useCallback(() => {
    send({ type: 'match:leave' });
    setRoom(null);
    setYourColor(null);
    setOpponentPreview(null);
  }, [send]);

  return {
    connectionState,
    sessionId,
    guestName,
    setGuestName,
    inQueue,
    queueCount,
    queueJoinedAt,
    room,
    yourColor,
    opponentPreview,
    serverTimeOffset,
    notice,
    clearNotice,
    joinQueue,
    leaveQueue,
    sendPreview,
    submitStrike,
    toggleRematch,
    resignMatch,
    leaveMatch,
    strikeEventRef,
    syncEventRef,
    onStrikeCallbackRef,
    onSyncCallbackRef,
    onMatchStartCallbackRef,
    onTurnSettledCallbackRef,
  };
}
