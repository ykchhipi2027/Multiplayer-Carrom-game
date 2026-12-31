'use client';

import type { PlayerSeatState, QueenState } from '@/lib/carrom/types';

interface PlayerDockProps {
  player: PlayerSeatState;
  isSelf: boolean;
  isActiveTurn: boolean;
  queenState: QueenState;
  secondsLeft: number;
  turnDurationSec: number;
  aimPower: number | null;
  disconnectSecondsLeft: number | null;
  compact?: boolean;
}

function formatQueenStatus(
  color: PlayerSeatState['color'],
  queenState: QueenState
): string | null {
  if (queenState === `pending_${color}`) return 'Cover Queen';
  if (queenState === `covered_${color}`) return 'Queen covered';
  return null;
}

export function PlayerDock({
  player,
  isSelf,
  isActiveTurn,
  queenState,
  secondsLeft,
  turnDurationSec,
  aimPower,
  disconnectSecondsLeft,
  compact = false,
}: PlayerDockProps) {
  const queenLabel = formatQueenStatus(player.color, queenState);
  const progress = Math.max(0, Math.min(1, secondsLeft / Math.max(1, turnDurationSec)));
  const urgent = isActiveTurn && secondsLeft <= 7;

  const swatch =
    player.color === 'white'
      ? 'bg-[#F2E9D8] border-[#C6B69C]'
      : 'bg-[#202328] border-[#525864]';

  if (compact) {
    return (
      <div
        className={`flex items-center justify-between gap-4 rounded-xl border px-4 py-2.5 backdrop-blur-md transition-colors ${
          isActiveTurn
            ? 'border-[#C9923E]/60 bg-[#202328]/90'
            : 'border-white/[0.08] bg-[#1A1C20]/84'
        }`}
      >
        <div className="flex min-w-0 items-center gap-3">
          <span
            className={`h-5 w-5 shrink-0 rounded-full border-2 ${swatch}`}
            aria-hidden="true"
          />
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <span className="truncate text-sm font-medium text-[#F4EFE6]">
                {player.name}
              </span>
              {isSelf && (
                <span className="shrink-0 text-xs text-[#A3A7AF]">You</span>
              )}
            </div>
            <div className="flex items-center gap-1.5 text-xs text-[#9BA0AA]">
              <span className="capitalize">{player.color}</span>
              <span aria-hidden="true">·</span>
              <span className="font-mono tabular-nums">
                {player.coinsRemaining} left
              </span>
              {queenLabel && (
                <>
                  <span aria-hidden="true">·</span>
                  <span
                    className={
                      queenState.startsWith('pending')
                        ? 'text-[#DF6464]'
                        : 'text-[#D6A454]'
                    }
                  >
                    {queenLabel}
                  </span>
                </>
              )}
            </div>
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-2">
          {!player.connected && disconnectSecondsLeft !== null ? (
            <span className="font-mono text-xs tabular-nums text-[#DF6464]">
              Offline {disconnectSecondsLeft}s
            </span>
          ) : isActiveTurn ? (
            <span
              className={`font-mono text-sm font-medium tabular-nums ${
                urgent ? 'text-[#DF6464]' : 'text-[#D6A454]'
              }`}
            >
              {secondsLeft}s
            </span>
          ) : (
            <span className="text-xs text-[#6E737D]">Waiting</span>
          )}
        </div>
      </div>
    );
  }

  return (
    <aside
      className={`flex flex-col justify-between rounded-2xl border p-5 backdrop-blur-md transition-colors duration-200 ${
        isActiveTurn
          ? 'border-[#C9923E]/55 bg-[#1F2227]/90 shadow-[0_18px_40px_rgba(0,0,0,0.35)]'
          : 'border-white/[0.08] bg-[#191B1F]/84'
      }`}
    >
      <div className="space-y-4">
        <div className="flex items-center justify-between gap-2 text-xs text-[#8D929C]">
          <span>{isSelf ? 'You' : 'Opponent'}</span>
          <span className="capitalize">{player.color} coins</span>
        </div>

        <div className="flex items-center gap-3.5">
          <div
            className={`relative flex h-10 w-10 shrink-0 items-center justify-center rounded-full border-2 shadow-inner ${swatch}`}
            aria-hidden="true"
          >
            <div
              className={`h-5 w-5 rounded-full border ${
                player.color === 'white'
                  ? 'border-[#B8A689]/60'
                  : 'border-white/20'
              }`}
            />
          </div>
          <div className="min-w-0">
            <h2 className="truncate font-display text-lg font-semibold leading-tight text-[#F4EFE6]">
              {player.name}
            </h2>
            <p className="mt-0.5 text-xs text-[#9BA0AA]">
              {!player.connected
                ? disconnectSecondsLeft !== null
                  ? `Reconnecting · ${disconnectSecondsLeft}s`
                  : 'Disconnected'
                : isActiveTurn
                  ? isSelf
                    ? 'Your turn to shoot'
                    : 'Aiming shot'
                  : 'Waiting for turn'}
            </p>
          </div>
        </div>

        <div className="h-px w-full bg-white/[0.07]" />

        <div className="grid grid-cols-2 gap-4">
          <div>
            <p className="text-xs text-[#8D929C]">Remaining</p>
            <p className="mt-1 font-mono text-2xl font-medium tabular-nums text-[#F4EFE6]">
              {player.coinsRemaining}
            </p>
          </div>
          <div>
            <p className="text-xs text-[#8D929C]">Pocketed</p>
            <p className="mt-1 font-mono text-2xl font-medium tabular-nums text-[#C9CDD4]">
              {player.coinsPocketed}
            </p>
          </div>
        </div>

        {(queenLabel || player.penaltyDue > 0) && (
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs">
            {queenLabel && (
              <span
                className={
                  queenState.startsWith('pending')
                    ? 'font-medium text-[#E06C6C]'
                    : 'font-medium text-[#D6A454]'
                }
              >
                {queenLabel}
              </span>
            )}
            {queenLabel && player.penaltyDue > 0 && (
              <span className="text-[#5B606B]" aria-hidden="true">
                ·
              </span>
            )}
            {player.penaltyDue > 0 && (
              <span className="font-medium text-[#E06C6C]">
                {player.penaltyDue} penalty due
              </span>
            )}
          </div>
        )}
      </div>

      <div className="mt-6 space-y-3">
        {/* Turn countdown bar */}
        <div className="space-y-1.5">
          <div className="flex items-center justify-between text-xs">
            <span className="text-[#8D929C]">Shot clock</span>
            <span
              className={`font-mono font-medium tabular-nums ${
                urgent
                  ? 'text-[#E06C6C]'
                  : isActiveTurn
                    ? 'text-[#D6A454]'
                    : 'text-[#6D727C]'
              }`}
            >
              {isActiveTurn ? `${secondsLeft}s` : '—'}
            </span>
          </div>
          <div className="h-1 w-full overflow-hidden rounded-full bg-white/[0.06]">
            <div
              className={`h-full origin-left rounded-full transition-transform duration-150 ${
                urgent ? 'bg-[#B83B3B]' : 'bg-[#C9923E]'
              }`}
              style={{
                transform: `scaleX(${isActiveTurn ? progress : 0})`,
              }}
            />
          </div>
        </div>

        {/* Live shot power readout (only shown on active self dock while pulling) */}
        {isSelf && aimPower !== null && (
          <div className="space-y-1.5 pt-1">
            <div className="flex items-center justify-between text-xs">
              <span className="text-[#8D929C]">Power</span>
              <span className="font-mono font-medium tabular-nums text-[#F4EFE6]">
                {Math.round(aimPower * 100)}%
              </span>
            </div>
            <div className="h-1 w-full overflow-hidden rounded-full bg-white/[0.06]">
              <div
                className={`h-full origin-left rounded-full transition-transform duration-75 ${
                  aimPower > 0.78 ? 'bg-[#B83B3B]' : 'bg-[#D6A454]'
                }`}
                style={{ transform: `scaleX(${aimPower})` }}
              />
            </div>
          </div>
        )}
      </div>
    </aside>
  );
}
