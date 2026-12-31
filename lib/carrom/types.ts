export type PieceType = 'white' | 'black' | 'queen' | 'striker';

export type PlayerColor = 'white' | 'black';

export type QueenState =
  | 'on_board'
  | 'pending_white'
  | 'pending_black'
  | 'covered_white'
  | 'covered_black';

export type MatchPhase = 'PLAYING' | 'SIMULATING' | 'GAME_OVER';

export interface Piece {
  id: string;
  type: PieceType;
  x: number;
  y: number;
  vx: number;
  vy: number;
  pocketed: boolean;
}

export interface PlayerSeatState {
  sessionId: string;
  name: string;
  color: PlayerColor;
  coinsRemaining: number;
  coinsPocketed: number;
  penaltyDue: number;
  connected: boolean;
  wantsRematch: boolean;
  disconnectDeadlineAt: number | null;
}

export interface ScoreBreakdown {
  winnerColor: PlayerColor;
  opponentCoinsRemaining: number;
  queenBonus: number;
  totalPoints: number;
}

export type TurnEventTag =
  | 'coin_pocketed'
  | 'queen_pocketed'
  | 'queen_covered'
  | 'queen_returned'
  | 'opponent_coin'
  | 'striker_foul'
  | 'premature_final'
  | 'penalty_paid'
  | 'penalty_due'
  | 'timeout'
  | 'miss';

export interface TurnSummary {
  turnNumber: number;
  shooter: PlayerColor;
  pocketedIds: string[];
  pocketedTypes: PieceType[];
  events: TurnEventTag[];
  message: string;
  extraTurn: boolean;
  respottedIds: string[];
  nextTurn: PlayerColor;
}

export interface RoomSnapshot {
  roomId: string;
  boardNumber: number;
  phase: MatchPhase;
  turn: PlayerColor;
  turnNumber: number;
  turnDeadlineAt: number;
  turnDurationMs: number;
  startedAt: number;
  queenState: QueenState;
  pieces: Piece[];
  players: Record<PlayerColor, PlayerSeatState>;
  lastTurnSummary: TurnSummary | null;
  winner: PlayerColor | null;
  winReason: 'cleared' | 'forfeit' | 'resign' | null;
  scoreBreakdown: ScoreBreakdown | null;
}

export interface StrikeInput {
  strikerX: number;
  angle: number;
  power: number;
}

export interface StrikerPreview {
  strikerX: number;
  aiming: boolean;
  angle: number;
  power: number;
}

export interface PhysicsPieceFrame {
  id: string;
  x: number;
  y: number;
  vx: number;
  vy: number;
  pocketed: boolean;
}

export interface CollisionSoundEvent {
  kind: 'coin' | 'rail' | 'pocket';
  intensity: number;
  x: number;
  y: number;
  pieceType?: PieceType;
}

export type ClientMessage =
  | { type: 'session:hello'; sessionId?: string; name: string }
  | { type: 'session:rename'; name: string }
  | { type: 'queue:join' }
  | { type: 'queue:leave' }
  | { type: 'striker:preview'; preview: StrikerPreview }
  | { type: 'strike:submit'; strike: StrikeInput }
  | { type: 'match:rematch' }
  | { type: 'match:resign' }
  | { type: 'match:leave' };

export type ServerMessage =
  | {
      type: 'session:ready';
      sessionId: string;
      name: string;
      queueCount: number;
      inQueue: boolean;
      activeRoom: RoomSnapshot | null;
      yourColor: PlayerColor | null;
      serverTime: number;
    }
  | {
      type: 'queue:status';
      inQueue: boolean;
      queueCount: number;
      joinedAt: number | null;
      serverTime: number;
    }
  | {
      type: 'match:started';
      room: RoomSnapshot;
      yourColor: PlayerColor;
      serverTime: number;
    }
  | {
      type: 'opponent:preview';
      color: PlayerColor;
      preview: StrikerPreview;
    }
  | {
      type: 'strike:executed';
      turnNumber: number;
      shooter: PlayerColor;
      strike: StrikeInput;
      pieces: Piece[];
      serverTime: number;
    }
  | {
      type: 'physics:sync';
      turnNumber: number;
      tick: number;
      pieces: PhysicsPieceFrame[];
      serverTime: number;
    }
  | {
      type: 'turn:settled';
      room: RoomSnapshot;
      serverTime: number;
    }
  | {
      type: 'player:presence';
      color: PlayerColor;
      connected: boolean;
      disconnectDeadlineAt: number | null;
      serverTime: number;
    }
  | {
      type: 'match:rematch_state';
      whiteWantsRematch: boolean;
      blackWantsRematch: boolean;
    }
  | {
      type: 'match:left';
      queueCount: number;
    }
  | {
      type: 'error:notice';
      message: string;
    };
