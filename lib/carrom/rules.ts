import {
  QUEEN_SCORE_BONUS,
  TOTAL_COINS_PER_PLAYER,
} from './constants';
import { findOpenRespotPosition, placeStrikerForTurn } from './physics';
import type {
  Piece,
  PieceType,
  PlayerColor,
  QueenState,
  RoomSnapshot,
  ScoreBreakdown,
  TurnEventTag,
  TurnSummary,
} from './types';

export function otherColor(color: PlayerColor): PlayerColor {
  return color === 'white' ? 'black' : 'white';
}

export function recountBoardCoins(room: RoomSnapshot): void {
  let whiteOnBoard = 0;
  let blackOnBoard = 0;

  for (const p of room.pieces) {
    if (p.pocketed) continue;
    if (p.type === 'white') whiteOnBoard++;
    if (p.type === 'black') blackOnBoard++;
  }

  room.players.white.coinsRemaining = whiteOnBoard;
  room.players.white.coinsPocketed = TOTAL_COINS_PER_PLAYER - whiteOnBoard;
  room.players.black.coinsRemaining = blackOnBoard;
  room.players.black.coinsPocketed = TOTAL_COINS_PER_PLAYER - blackOnBoard;
}

function respotPiece(pieces: Piece[], piece: Piece): void {
  const pos = findOpenRespotPosition(pieces);
  piece.pocketed = false;
  piece.x = pos.x;
  piece.y = pos.y;
  piece.vx = 0;
  piece.vy = 0;
}

function findPocketedPieceOfColor(
  pieces: Piece[],
  color: PlayerColor
): Piece | undefined {
  return pieces.find((p) => p.type === color && p.pocketed);
}

export function computeScoreBreakdown(
  room: RoomSnapshot,
  winner: PlayerColor
): ScoreBreakdown {
  const loser = otherColor(winner);
  const opponentCoinsRemaining = room.players[loser].coinsRemaining;
  const queenBonus =
    room.queenState === `covered_${winner}` ? QUEEN_SCORE_BONUS : 0;

  return {
    winnerColor: winner,
    opponentCoinsRemaining,
    queenBonus,
    totalPoints: opponentCoinsRemaining + queenBonus,
  };
}

/**
 * Resolves a completed shot under Classic Carrom rules including:
 * - Queen cover requirement (same turn or immediately following turn)
 * - Returning uncovered Queen to the center circle
 * - Striker-pocket fouls with penalty return (or due penalty if 0 pocketed)
 * - Premature final-coin foul when Queen is still on the board
 * - Extra turn continuation on legal own-coin or Queen pocket
 */
export function resolveTurnAfterShot(
  room: RoomSnapshot,
  pocketedInOrder: Array<{ id: string; type: PieceType }>
): TurnSummary {
  const shooter = room.turn;
  const opponent = otherColor(shooter);
  const prevQueenState: QueenState = room.queenState;

  const events: TurnEventTag[] = [];
  const respottedIds: string[] = [];

  const pocketedIds = pocketedInOrder.map((p) => p.id);
  const pocketedTypes = pocketedInOrder.map((p) => p.type);

  const shooterCoinsPocketed = pocketedInOrder.filter((p) => p.type === shooter);
  const opponentCoinsPocketed = pocketedInOrder.filter(
    (p) => p.type === opponent
  );
  const queenPocketedNow = pocketedInOrder.some((p) => p.type === 'queen');
  const strikerFoul = pocketedInOrder.some((p) => p.type === 'striker');

  let extraTurn = false;
  let nextQueenState: QueenState = prevQueenState;
  const pendingKey: QueenState = `pending_${shooter}`;

  // Track if player cleared their own coins before resolving Queen/foul
  const remainingBeforeReturn = room.pieces.filter(
    (p) => p.type === shooter && !p.pocketed
  ).length;

  // 1. Handle Striker Foul
  if (strikerFoul) {
    events.push('striker_foul');
    extraTurn = false;

    // Return Queen if it was just pocketed or was waiting to be covered by shooter
    if (queenPocketedNow || prevQueenState === pendingKey) {
      const queen = room.pieces.find((p) => p.type === 'queen');
      if (queen && queen.pocketed) {
        respotPiece(room.pieces, queen);
        respottedIds.push(queen.id);
        nextQueenState = 'on_board';
        events.push('queen_returned');
      }
    }

    // Apply 1-coin foul penalty: return one pocketed coin of shooter, else mark due
    const penaltyCoin = findPocketedPieceOfColor(room.pieces, shooter);
    if (penaltyCoin) {
      respotPiece(room.pieces, penaltyCoin);
      respottedIds.push(penaltyCoin.id);
    } else {
      room.players[shooter].penaltyDue += 1;
      events.push('penalty_due');
    }
  } else {
    // 2. Non-foul resolution: Queen & own coin coverage logic
    if (queenPocketedNow) {
      events.push('queen_pocketed');
      if (shooterCoinsPocketed.length > 0) {
        // Covered on the very same shot!
        nextQueenState = `covered_${shooter}`;
        events.push('queen_covered');
        extraTurn = true;
      } else {
        // Needs cover on the immediately following turn
        nextQueenState = pendingKey;
        extraTurn = true;
      }
    } else if (prevQueenState === pendingKey) {
      if (shooterCoinsPocketed.length > 0) {
        nextQueenState = `covered_${shooter}`;
        events.push('queen_covered');
        extraTurn = true;
      } else {
        // Failed to cover Queen -> return Queen to center
        const queen = room.pieces.find((p) => p.type === 'queen');
        if (queen && queen.pocketed) {
          respotPiece(room.pieces, queen);
          respottedIds.push(queen.id);
          nextQueenState = 'on_board';
          events.push('queen_returned');
        }
        extraTurn = false;
      }
    } else {
      if (shooterCoinsPocketed.length > 0) {
        events.push('coin_pocketed');
        extraTurn = true;
      }
    }

    // 3. Premature final-coin rule:
    // Cannot pocket your last remaining coin while the Queen is still on the board.
    if (
      remainingBeforeReturn === 0 &&
      nextQueenState === 'on_board' &&
      shooterCoinsPocketed.length > 0
    ) {
      const lastCoinId =
        shooterCoinsPocketed[shooterCoinsPocketed.length - 1].id;
      const lastCoin = room.pieces.find((p) => p.id === lastCoinId);
      if (lastCoin && lastCoin.pocketed) {
        respotPiece(room.pieces, lastCoin);
        respottedIds.push(lastCoin.id);
        events.push('premature_final');
        extraTurn = false;
      }
    }

    // 4. Pay off any outstanding penalty due from previous foul shots
    while (room.players[shooter].penaltyDue > 0) {
      const ownPocketed = findPocketedPieceOfColor(room.pieces, shooter);
      if (!ownPocketed) break;
      respotPiece(room.pieces, ownPocketed);
      respottedIds.push(ownPocketed.id);
      room.players[shooter].penaltyDue -= 1;
      events.push('penalty_paid');
    }
  }

  // Note opponent coin pocketed (counts for opponent)
  if (opponentCoinsPocketed.length > 0) {
    events.push('opponent_coin');
  }

  if (events.length === 0) {
    events.push('miss');
  }

  room.queenState = nextQueenState;
  recountBoardCoins(room);

  // 5. Check win condition (must have 0 coins remaining and Queen no longer on_board or pending_self)
  const whiteCleared =
    room.players.white.coinsRemaining === 0 &&
    room.queenState !== 'on_board' &&
    room.queenState !== 'pending_white';
  const blackCleared =
    room.players.black.coinsRemaining === 0 &&
    room.queenState !== 'on_board' &&
    room.queenState !== 'pending_black';

  let winner: PlayerColor | null = null;
  if (whiteCleared && !blackCleared) winner = 'white';
  else if (blackCleared && !whiteCleared) winner = 'black';
  else if (whiteCleared && blackCleared) {
    winner = room.queenState === 'covered_white' ? 'white' : 'black';
  }

  const nextTurn: PlayerColor = extraTurn ? shooter : opponent;
  const message = buildTurnMessage(shooter, events, extraTurn);

  if (winner) {
    room.phase = 'GAME_OVER';
    room.winner = winner;
    room.winReason = 'cleared';
    room.scoreBreakdown = computeScoreBreakdown(room, winner);
  } else {
    room.phase = 'PLAYING';
    room.turn = nextTurn;
    placeStrikerForTurn(room.pieces, nextTurn);
  }

  const summary: TurnSummary = {
    turnNumber: room.turnNumber,
    shooter,
    pocketedIds,
    pocketedTypes,
    events,
    message,
    extraTurn,
    respottedIds,
    nextTurn,
  };

  room.lastTurnSummary = summary;
  return summary;
}

function buildTurnMessage(
  shooter: PlayerColor,
  events: TurnEventTag[],
  extraTurn: boolean
): string {
  const who = shooter === 'white' ? 'White' : 'Black';

  if (events.includes('striker_foul')) {
    if (events.includes('queen_returned')) {
      return `Foul · Striker pocketed · Queen returned`;
    }
    if (events.includes('penalty_due')) {
      return `Foul · Striker pocketed · Penalty due`;
    }
    return `Foul · Striker pocketed · Coin returned`;
  }

  if (events.includes('premature_final')) {
    return `Foul · Cover the Queen before your final coin`;
  }

  if (events.includes('queen_covered')) {
    return `${who} covered the Queen · Extra turn`;
  }

  if (events.includes('queen_pocketed')) {
    return `Queen pocketed · Cover required`;
  }

  if (events.includes('queen_returned')) {
    return `Queen not covered · Returned to center`;
  }

  if (events.includes('penalty_paid')) {
    return `Due penalty paid · Coin returned`;
  }

  if (events.includes('coin_pocketed') && extraTurn) {
    return `${who} pocketed a coin · Shoot again`;
  }

  if (events.includes('opponent_coin')) {
    return `${who} pocketed opponent's coin`;
  }

  return `${who}'s turn ended`;
}
