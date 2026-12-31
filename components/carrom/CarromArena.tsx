'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { Loader2, Volume2, VolumeX } from 'lucide-react';
import {
  BASELINE_MAX_X,
  BASELINE_MIN_X,
  BOARD_CENTER,
} from '@/lib/carrom/constants';
import { clampStrikerX } from '@/lib/carrom/physics';
import { otherColor } from '@/lib/carrom/rules';
import { useCarromSocket } from '@/hooks/use-carrom-socket';
import { CarromCanvas } from './CarromCanvas';
import { PlayerDock } from './PlayerDock';
import { RulesDrawer } from './RulesDrawer';
import { soundEngine } from './sound';

function formatElapsed(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

export function CarromArena() {
  const socket = useCarromSocket();
  const {
    connectionState,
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
    joinQueue,
    leaveQueue,
    sendPreview,
    submitStrike,
    toggleRematch,
    resignMatch,
    leaveMatch,
    onStrikeCallbackRef,
    onSyncCallbackRef,
    onMatchStartCallbackRef,
    onTurnSettledCallbackRef,
  } = socket;

  const [drawer, setDrawer] = useState<'rules' | 'controls' | null>(null);
  const [strikerX, setStrikerX] = useState<number>(BOARD_CENTER);
  const [aimPower, setAimPower] = useState<number | null>(null);
  const [muted, setMuted] = useState(false);
  const [confirmResignKey, setConfirmResignKey] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState<number>(() => Date.now());

  // Lightweight 250ms clock tick only while actively queuing or in a match
  useEffect(() => {
    if (!inQueue && !room) return;
    const id = window.setInterval(() => {
      setNowMs(Date.now());
    }, 250);
    return () => window.clearInterval(id);
  }, [inQueue, room]);

  const currentResignKey = room ? `${room.roomId}:${room.phase}` : null;
  const confirmResign = Boolean(currentResignKey && confirmResignKey === currentResignKey);
  const setConfirmResign = useCallback(
    (open: boolean) => {
      setConfirmResignKey(open ? currentResignKey : null);
    },
    [currentResignKey]
  );

  const toggleMute = useCallback(() => {
    soundEngine.unlock();
    setMuted((prev) => {
      const next = !prev;
      soundEngine.setMuted(next);
      return next;
    });
  }, []);

  const handlePrimaryAction = useCallback(() => {
    soundEngine.unlock();
    if (room) {
      leaveMatch();
    } else if (inQueue) {
      leaveQueue();
    } else {
      joinQueue();
    }
  }, [room, inQueue, leaveMatch, leaveQueue, joinQueue]);

  const effectiveColor = yourColor ?? 'white';
  const oppColor = otherColor(effectiveColor);
  const serverNow = nowMs + serverTimeOffset;

  const queueElapsedSec = useMemo(() => {
    if (!inQueue || !queueJoinedAt) return 0;
    return Math.max(0, Math.floor((serverNow - queueJoinedAt) / 1000));
  }, [inQueue, queueJoinedAt, serverNow]);

  const turnSecondsLeft = useMemo(() => {
    if (!room || room.phase !== 'PLAYING') return 0;
    return Math.max(0, Math.ceil((room.turnDeadlineAt - serverNow) / 1000));
  }, [room, serverNow]);

  const turnDurationSec = room ? Math.round(room.turnDurationMs / 1000) : 30;

  const disconnectSecondsLeft = useMemo(() => {
    if (!room) return { white: null as number | null, black: null as number | null };
    const calc = (deadline: number | null) => {
      if (!deadline) return null;
      return Math.max(0, Math.ceil((deadline - serverNow) / 1000));
    };
    return {
      white: calc(room.players.white.disconnectDeadlineAt),
      black: calc(room.players.black.disconnectDeadlineAt),
    };
  }, [room, serverNow]);

  const matchDurationSec = useMemo(() => {
    if (!room) return 0;
    return Math.max(0, Math.floor((serverNow - room.startedAt) / 1000));
  }, [room, serverNow]);

  const isMyTurn = Boolean(
    room && room.phase === 'PLAYING' && yourColor && room.turn === yourColor
  );

  // Visually mirror slider for Black player (whose board view is rotated 180°)
  const visualSliderValue =
    effectiveColor === 'black'
      ? BASELINE_MAX_X + BASELINE_MIN_X - strikerX
      : strikerX;

  const handleSliderChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    soundEngine.unlock();
    const rawVisual = Number(e.target.value);
    const canonical =
      effectiveColor === 'black'
        ? BASELINE_MAX_X + BASELINE_MIN_X - rawVisual
        : rawVisual;
    const clamped = clampStrikerX(canonical);
    setStrikerX(clamped);
    soundEngine.playSlideTick();
    sendPreview({
      strikerX: clamped,
      aiming: false,
      angle: 0,
      power: 0,
    });
  };

  const queenBannerLabel = useMemo(() => {
    if (!room) return null;
    if (room.queenState === 'pending_white') {
      return yourColor === 'white'
        ? 'Queen pocketed · Pocket one of your coins to cover'
        : 'Opponent must cover the Queen on this shot';
    }
    if (room.queenState === 'pending_black') {
      return yourColor === 'black'
        ? 'Queen pocketed · Pocket one of your coins to cover'
        : 'Opponent must cover the Queen on this shot';
    }
    return null;
  }, [room, yourColor]);

  const primaryLabel = room
    ? 'Leave Match'
    : inQueue
      ? 'Cancel Search'
      : 'Find Match';

  const isConnected = connectionState === 'connected';
  const selfPlayer = room?.players[effectiveColor];
  const oppPlayer = room?.players[oppColor];
  const isVictory = Boolean(room && room.phase === 'GAME_OVER' && room.winner === yourColor);

  return (
    <div className="flex min-h-[100dvh] flex-col bg-[#16181B] text-[#ECE8E1]">
      {/* Strict 3-Zone Top Bar */}
      <header className="sticky top-0 z-30 flex h-16 shrink-0 items-center justify-between gap-8 border-b border-white/[0.07] bg-[#16181B]/95 px-5 backdrop-blur-sm md:px-8">
        <button
          type="button"
          onClick={() => setDrawer(null)}
          className="font-display text-xl font-semibold tracking-tight text-[#F4EFE6] whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#C9923E]/70"
        >
          Karo
        </button>

        <nav className="hidden items-center gap-7 text-sm text-[#9BA0AA] md:flex">
          <button
            type="button"
            onClick={() => setDrawer(null)}
            className={`whitespace-nowrap shrink-0 transition-colors hover:text-[#F4EFE6] ${
              drawer === null ? 'text-[#F4EFE6]' : ''
            }`}
          >
            Arena
          </button>
          <button
            type="button"
            onClick={() => setDrawer('rules')}
            className={`whitespace-nowrap shrink-0 transition-colors hover:text-[#F4EFE6] ${
              drawer === 'rules' ? 'text-[#F4EFE6]' : ''
            }`}
          >
            Rules
          </button>
          <button
            type="button"
            onClick={() => setDrawer('controls')}
            className={`whitespace-nowrap shrink-0 transition-colors hover:text-[#F4EFE6] ${
              drawer === 'controls' ? 'text-[#F4EFE6]' : ''
            }`}
          >
            Controls
          </button>
        </nav>

        <div className="flex items-center shrink-0">
          <button
            type="button"
            onClick={handlePrimaryAction}
            disabled={!room && !inQueue && !isConnected}
            className={`whitespace-nowrap shrink-0 rounded-lg px-4 py-2 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#C9923E]/70 disabled:cursor-not-allowed disabled:opacity-50 ${
              room || inQueue
                ? 'border border-white/15 bg-transparent text-[#ECE8E1] hover:bg-white/[0.06]'
                : 'bg-[#C9923E] text-[#141618] hover:bg-[#D6A04C]'
            }`}
          >
            {primaryLabel}
          </button>
        </div>
      </header>

      {/* Main Arena Stage with Photorealistic Sunlit Studio Tabletop */}
      <main
        className="relative flex flex-1 flex-col items-center justify-center overflow-hidden bg-[#16181B] px-4 py-4 md:px-6 lg:py-5"
        style={{
          backgroundImage:
            "linear-gradient(135deg, rgba(16,18,21,0.18) 0%, rgba(16,18,21,0.34) 55%, rgba(10,12,14,0.62) 100%), url('/textures/studio_table.jpg')",
          backgroundSize: 'cover',
          backgroundPosition: 'center',
        }}
      >
        {/* Real WebSocket reconnect notice when dropped */}
        <AnimatePresence>
          {connectionState !== 'connected' && (
            <motion.div
              initial={{ opacity: 0, y: -8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -8 }}
              className="mb-3 flex items-center gap-2 text-xs text-[#D6A454]"
            >
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
              <span>
                {connectionState === 'connecting'
                  ? 'Connecting to match server…'
                  : 'Connection lost · Reconnecting…'}
              </span>
            </motion.div>
          )}
        </AnimatePresence>

        {/* Subtle live turn/rule announcement bar (never overlaps board) */}
        <div className="mb-2 flex min-h-[24px] w-full max-w-[1220px] items-center justify-center">
          <AnimatePresence mode="wait">
            {notice ? (
              <motion.p
                key={notice.id}
                initial={{ opacity: 0, y: 4 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -4 }}
                transition={{ duration: 0.16 }}
                className={`text-center text-xs font-medium tracking-wide md:text-sm ${
                  notice.tone === 'crimson'
                    ? 'text-[#E06C6C]'
                    : notice.tone === 'brass'
                      ? 'text-[#D6A454]'
                      : 'text-[#C8CCD4]'
                }`}
              >
                {notice.text}
              </motion.p>
            ) : queenBannerLabel ? (
              <motion.p
                key="queen-banner"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                className="text-center text-xs font-medium text-[#D6A454] md:text-sm"
              >
                {queenBannerLabel}
              </motion.p>
            ) : room && room.phase === 'PLAYING' ? (
              <motion.p
                key={`turn-${room.turnNumber}`}
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                className="text-center text-xs text-[#8D929C]"
              >
                {isMyTurn
                  ? 'Your turn · Slide along the baseline and pull the striker back to shoot'
                  : `${oppPlayer?.name ?? 'Opponent'} is lining up a shot`}
              </motion.p>
            ) : null}
          </AnimatePresence>
        </div>

        {/* Balanced 3-Column Desktop Arena */}
        <div className="grid w-full max-w-[1240px] flex-1 items-center gap-4 lg:grid-cols-[248px_minmax(0,1fr)_248px] lg:gap-7">
          {/* Desktop Left Dock: Opponent */}
          <div className="hidden lg:flex lg:flex-col lg:gap-4">
            {room && oppPlayer ? (
              <PlayerDock
                player={oppPlayer}
                isSelf={false}
                isActiveTurn={room.phase === 'PLAYING' && room.turn === oppColor}
                queenState={room.queenState}
                secondsLeft={turnSecondsLeft}
                turnDurationSec={turnDurationSec}
                aimPower={null}
                disconnectSecondsLeft={disconnectSecondsLeft[oppColor]}
              />
            ) : (
              <div className="rounded-2xl border border-white/[0.06] bg-[#1A1C20]/80 p-5 text-sm text-[#8D929C]">
                <p className="font-display text-base font-semibold text-[#E8E2D7]">
                  Classic 1v1
                </p>
                <p className="mt-2 leading-relaxed">
                  9 White coins, 9 Black coins, and the red Queen with full cover rules.
                </p>
                <div className="mt-4 h-px bg-white/[0.06]" />
                <p className="mt-3 text-xs text-[#7D828C]">
                  30s shot clock · Live rematch
                </p>
              </div>
            )}
          </div>

          {/* Mobile/Tablet Top Bar: Opponent */}
          {room && oppPlayer && (
            <div className="w-full max-w-[600px] justify-self-center lg:hidden">
              <PlayerDock
                player={oppPlayer}
                isSelf={false}
                isActiveTurn={room.phase === 'PLAYING' && room.turn === oppColor}
                queenState={room.queenState}
                secondsLeft={turnSecondsLeft}
                turnDurationSec={turnDurationSec}
                aimPower={null}
                disconnectSecondsLeft={disconnectSecondsLeft[oppColor]}
                compact
              />
            </div>
          )}

          {/* Center Focal Anchor: Nordic Birch Carrom Board + Baseline Slider */}
          <div className="flex flex-col items-center justify-center gap-3">
            <div className="relative aspect-square w-full max-w-[min(calc(100dvh-210px),680px)] min-w-[260px]">
              <CarromCanvas
                room={room}
                yourColor={effectiveColor}
                strikerX={strikerX}
                onStrikerXChange={setStrikerX}
                onAimPowerChange={setAimPower}
                onSendPreview={sendPreview}
                onSubmitStrike={submitStrike}
                opponentPreview={opponentPreview}
                onStrikeCallbackRef={onStrikeCallbackRef}
                onSyncCallbackRef={onSyncCallbackRef}
                onMatchStartCallbackRef={onMatchStartCallbackRef}
                onTurnSettledCallbackRef={onTurnSettledCallbackRef}
              />

              {/* Idle / Matchmaking Minimal Overlay */}
              <AnimatePresence>
                {!room && (
                  <motion.div
                    key="lobby-overlay"
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1 }}
                    exit={{ opacity: 0 }}
                    transition={{ duration: 0.22 }}
                    className="absolute inset-0 flex items-center justify-center rounded-[22px] bg-[#121417]/46 p-6 backdrop-blur-[1.5px]"
                  >
                    <motion.div
                      initial={{ opacity: 0, y: 10 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={{ opacity: 0, y: 8 }}
                      transition={{ duration: 0.24, ease: [0.16, 1, 0.3, 1] }}
                      className="w-full max-w-sm rounded-2xl border border-white/[0.12] bg-[#181B20]/92 p-7 text-center shadow-[0_28px_68px_rgba(0,0,0,0.62)] backdrop-blur-md"
                    >
                      <h1 className="font-display text-4xl font-semibold tracking-tight text-[#F4EFE6] text-balance">
                        Karo
                      </h1>
                      <p className="mt-2 text-sm text-[#A5AAB3] text-balance">
                        Real-time 1v1 Classic Carrom on Nordic birch. No account required.
                      </p>

                      {!inQueue ? (
                        <form
                          onSubmit={(e) => {
                            e.preventDefault();
                            soundEngine.unlock();
                            if (isConnected) joinQueue();
                          }}
                          className="mt-6 space-y-4"
                        >
                          <div className="text-left">
                            <label
                              htmlFor="guest-name"
                              className="mb-1.5 block text-xs text-[#9BA0AA]"
                            >
                              Display name
                            </label>
                            <input
                              id="guest-name"
                              type="text"
                              value={guestName}
                              onChange={(e) => setGuestName(e.target.value)}
                              maxLength={24}
                              placeholder="Your name"
                              className="h-11 w-full rounded-lg border border-white/[0.12] bg-[#131518] px-3.5 text-sm text-[#F4EFE6] placeholder-[#656A73] transition-colors focus:border-[#C9923E] focus:outline-none"
                            />
                          </div>

                          <button
                            type="submit"
                            disabled={!isConnected}
                            className="h-11 w-full rounded-lg bg-[#C9923E] px-5 text-sm font-semibold text-[#141618] transition-colors hover:bg-[#D6A04C] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#C9923E]/70 disabled:cursor-not-allowed disabled:opacity-50"
                          >
                            {isConnected ? 'Find Match' : 'Connecting…'}
                          </button>

                          <div className="flex items-center justify-center gap-3 text-xs text-[#8D929C]">
                            <button
                              type="button"
                              onClick={() => setDrawer('rules')}
                              className="transition-colors hover:text-[#ECE8E1]"
                            >
                              Classic rules
                            </button>
                            <span aria-hidden="true">·</span>
                            <button
                              type="button"
                              onClick={() => setDrawer('controls')}
                              className="transition-colors hover:text-[#ECE8E1]"
                            >
                              How to aim
                            </button>
                          </div>
                        </form>
                      ) : (
                        <div className="mt-7 space-y-5">
                          <div className="flex flex-col items-center gap-3">
                            <div className="relative flex h-12 w-12 items-center justify-center">
                              <span className="h-12 w-12 animate-spin rounded-full border-2 border-white/[0.1] border-t-[#C9923E]" />
                            </div>
                            <div>
                              <p className="font-display text-base font-semibold text-[#F4EFE6]">
                                Searching for opponent
                              </p>
                              <p className="mt-1 flex items-center justify-center gap-2 text-xs text-[#9BA0AA]">
                                <span className="font-mono tabular-nums">
                                  {formatElapsed(queueElapsedSec)}
                                </span>
                                <span aria-hidden="true">·</span>
                                <span className="font-mono tabular-nums">
                                  {queueCount} waiting
                                </span>
                              </p>
                            </div>
                          </div>

                          <p className="text-xs leading-relaxed text-[#7E838D]">
                            Open this page in a second tab or browser and click Find Match to start a live 1v1 game immediately.
                          </p>

                          <button
                            type="button"
                            onClick={leaveQueue}
                            className="h-10 w-full rounded-lg border border-white/[0.14] px-4 text-sm font-medium text-[#ECE8E1] transition-colors hover:bg-white/[0.06]"
                          >
                            Cancel Search
                          </button>
                        </div>
                      )}
                    </motion.div>
                  </motion.div>
                )}
              </AnimatePresence>

              {/* Victory / Defeat Modal */}
              <AnimatePresence>
                {room && room.phase === 'GAME_OVER' && room.winner && (
                  <motion.div
                    key="gameover-overlay"
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1 }}
                    exit={{ opacity: 0 }}
                    className="absolute inset-0 flex items-center justify-center rounded-[22px] bg-[#121417]/78 p-6 backdrop-blur-[3px]"
                  >
                    <motion.div
                      initial={{ opacity: 0, scale: 0.96, y: 10 }}
                      animate={{ opacity: 1, scale: 1, y: 0 }}
                      exit={{ opacity: 0, scale: 0.96 }}
                      transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
                      className="w-full max-w-sm rounded-2xl border border-white/[0.1] bg-[#1B1E23] p-7 text-center shadow-[0_28px_72px_rgba(0,0,0,0.65)]"
                      role="dialog"
                      aria-modal="true"
                      aria-label="Match Result"
                    >
                      <p className="text-xs font-medium text-[#D6A454]">
                        {room.winReason === 'forfeit'
                          ? 'Win by forfeit'
                          : room.winReason === 'resign'
                            ? 'Match resigned'
                            : 'Board cleared'}
                      </p>
                      <h2 className="mt-1.5 font-display text-3xl font-semibold text-[#F4EFE6]">
                        {isVictory ? 'You won' : `${room.players[room.winner].name} won`}
                      </h2>
                      <p className="mt-1 text-xs text-[#9BA0AA]">
                        Board {room.boardNumber} · {formatElapsed(matchDurationSec)}
                      </p>

                      {room.scoreBreakdown && (
                        <div className="mt-5 grid grid-cols-3 gap-2 border-y border-white/[0.08] py-4">
                          <div>
                            <p className="text-xs text-[#8D929C]">Opponent</p>
                            <p className="mt-1 font-mono text-lg font-medium tabular-nums text-[#F4EFE6]">
                              +{room.scoreBreakdown.opponentCoinsRemaining}
                            </p>
                          </div>
                          <div>
                            <p className="text-xs text-[#8D929C]">Queen</p>
                            <p className="mt-1 font-mono text-lg font-medium tabular-nums text-[#D6A454]">
                              +{room.scoreBreakdown.queenBonus}
                            </p>
                          </div>
                          <div>
                            <p className="text-xs text-[#8D929C]">Total</p>
                            <p className="mt-1 font-mono text-lg font-semibold tabular-nums text-[#F4EFE6]">
                              {room.scoreBreakdown.totalPoints}
                            </p>
                          </div>
                        </div>
                      )}

                      <div className="mt-6 space-y-2.5">
                        {oppPlayer?.connected ? (
                          <button
                            type="button"
                            onClick={toggleRematch}
                            className={`h-11 w-full rounded-lg px-5 text-sm font-semibold transition-colors ${
                              selfPlayer?.wantsRematch
                                ? 'border border-[#C9923E]/60 bg-[#C9923E]/15 text-[#E5B971] hover:bg-[#C9923E]/25'
                                : 'bg-[#C9923E] text-[#141618] hover:bg-[#D6A04C]'
                            }`}
                          >
                            {selfPlayer?.wantsRematch
                              ? 'Waiting for opponent… (Cancel)'
                              : oppPlayer.wantsRematch
                                ? 'Accept Rematch'
                                : 'Rematch'}
                          </button>
                        ) : (
                          <p className="pb-1 text-xs text-[#8D929C]">
                            Opponent left the match
                          </p>
                        )}

                        <button
                          type="button"
                          onClick={() => {
                            leaveMatch();
                            joinQueue();
                          }}
                          className="h-10 w-full rounded-lg border border-white/[0.14] px-4 text-sm font-medium text-[#ECE8E1] transition-colors hover:bg-white/[0.06]"
                        >
                          Find New Opponent
                        </button>
                      </div>
                    </motion.div>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>

            {/* Precision Horizontal Striker Slider beneath the board */}
            {room && room.phase !== 'GAME_OVER' && (
              <div className="flex w-full max-w-[min(calc(100dvh-210px),680px)] items-center gap-4 px-2">
                <span className="shrink-0 text-xs text-[#8D929C]">
                  {isMyTurn ? 'Striker' : 'Waiting'}
                </span>
                <input
                  type="range"
                  min={BASELINE_MIN_X}
                  max={BASELINE_MAX_X}
                  step={1}
                  value={Math.round(visualSliderValue)}
                  onChange={handleSliderChange}
                  disabled={!isMyTurn}
                  aria-label="Striker horizontal position"
                  className="karo-slider h-6 flex-1 cursor-pointer appearance-none bg-transparent disabled:cursor-not-allowed disabled:opacity-35"
                />
                <span className="shrink-0 font-mono text-xs tabular-nums text-[#8D929C]">
                  {Math.round(
                    ((visualSliderValue - BASELINE_MIN_X) /
                      (BASELINE_MAX_X - BASELINE_MIN_X)) *
                      100
                  )}
                  %
                </span>
              </div>
            )}
          </div>

          {/* Desktop Right Dock: You + Match Utility Controls */}
          <div className="hidden lg:flex lg:flex-col lg:gap-4">
            {room && selfPlayer ? (
              <>
                <PlayerDock
                  player={selfPlayer}
                  isSelf
                  isActiveTurn={room.phase === 'PLAYING' && room.turn === effectiveColor}
                  queenState={room.queenState}
                  secondsLeft={turnSecondsLeft}
                  turnDurationSec={turnDurationSec}
                  aimPower={aimPower}
                  disconnectSecondsLeft={disconnectSecondsLeft[effectiveColor]}
                />

                <div className="flex items-center justify-between gap-2 rounded-xl border border-white/[0.06] bg-[#1A1C20] px-4 py-2.5">
                  <button
                    type="button"
                    onClick={toggleMute}
                    className="flex items-center gap-2 text-xs text-[#A5AAB3] transition-colors hover:text-[#F4EFE6]"
                    aria-label={muted ? 'Unmute sound effects' : 'Mute sound effects'}
                  >
                    {muted ? (
                      <VolumeX className="h-4 w-4" />
                    ) : (
                      <Volume2 className="h-4 w-4" />
                    )}
                    <span>{muted ? 'Muted' : 'Sound on'}</span>
                  </button>

                  {room.phase !== 'GAME_OVER' &&
                    (!confirmResign ? (
                      <button
                        type="button"
                        onClick={() => setConfirmResign(true)}
                        className="text-xs text-[#9BA0AA] transition-colors hover:text-[#E06C6C]"
                      >
                        Resign
                      </button>
                    ) : (
                      <div className="flex items-center gap-2 text-xs">
                        <button
                          type="button"
                          onClick={resignMatch}
                          className="font-medium text-[#E06C6C] hover:underline"
                        >
                          Confirm
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmResign(false)}
                          className="text-[#8D929C] hover:text-[#F4EFE6]"
                        >
                          Cancel
                        </button>
                      </div>
                    ))}
                </div>
              </>
            ) : (
              <div className="rounded-2xl border border-white/[0.06] bg-[#1A1C20]/80 p-5 text-sm text-[#8D929C]">
                <div className="flex items-center justify-between">
                  <span className="font-display text-base font-semibold text-[#E8E2D7]">
                    Table Audio
                  </span>
                  <button
                    type="button"
                    onClick={toggleMute}
                    className="flex h-9 w-9 items-center justify-center rounded-lg text-[#A5AAB3] transition-colors hover:bg-white/[0.06] hover:text-[#F4EFE6]"
                    aria-label={muted ? 'Unmute sound effects' : 'Mute sound effects'}
                  >
                    {muted ? (
                      <VolumeX className="h-4 w-4" />
                    ) : (
                      <Volume2 className="h-4 w-4" />
                    )}
                  </button>
                </div>
                <p className="mt-2 leading-relaxed">
                  Tactile hardwood clacks, pocket drops, and subtle cues generated live in your browser.
                </p>
                <div className="mt-4 h-px bg-white/[0.06]" />
                <p className="mt-3 text-xs text-[#7D828C]">
                  {isConnected
                    ? `Live server · ${queueCount} in queue`
                    : 'Connecting…'}
                </p>
              </div>
            )}
          </div>

          {/* Mobile/Tablet Bottom Bar: You + Utility Actions */}
          {room && selfPlayer && (
            <div className="w-full max-w-[600px] space-y-2 justify-self-center lg:hidden">
              <PlayerDock
                player={selfPlayer}
                isSelf
                isActiveTurn={room.phase === 'PLAYING' && room.turn === effectiveColor}
                queenState={room.queenState}
                secondsLeft={turnSecondsLeft}
                turnDurationSec={turnDurationSec}
                aimPower={aimPower}
                disconnectSecondsLeft={disconnectSecondsLeft[effectiveColor]}
                compact
              />
              <div className="flex items-center justify-between px-1 text-xs text-[#9BA0AA]">
                <div className="flex items-center gap-4">
                  <button
                    type="button"
                    onClick={toggleMute}
                    className="flex min-h-[36px] items-center gap-1.5 hover:text-[#F4EFE6]"
                  >
                    {muted ? (
                      <VolumeX className="h-3.5 w-3.5" />
                    ) : (
                      <Volume2 className="h-3.5 w-3.5" />
                    )}
                    <span>{muted ? 'Muted' : 'Sound'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setDrawer('rules')}
                    className="min-h-[36px] hover:text-[#F4EFE6]"
                  >
                    Rules
                  </button>
                </div>
                {room.phase !== 'GAME_OVER' &&
                  (!confirmResign ? (
                    <button
                      type="button"
                      onClick={() => setConfirmResign(true)}
                      className="min-h-[36px] hover:text-[#E06C6C]"
                    >
                      Resign
                    </button>
                  ) : (
                    <div className="flex items-center gap-3">
                      <button
                        type="button"
                        onClick={resignMatch}
                        className="min-h-[36px] font-medium text-[#E06C6C]"
                      >
                        Confirm resign
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmResign(false)}
                        className="min-h-[36px] hover:text-[#F4EFE6]"
                      >
                        Cancel
                      </button>
                    </div>
                  ))}
              </div>
            </div>
          )}
        </div>
      </main>

      <RulesDrawer mode={drawer} onClose={() => setDrawer(null)} />
    </div>
  );
}
