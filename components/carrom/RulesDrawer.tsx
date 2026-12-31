'use client';

import { AnimatePresence, motion } from 'motion/react';
import { X } from 'lucide-react';

interface RulesDrawerProps {
  mode: 'rules' | 'controls' | null;
  onClose: () => void;
}

export function RulesDrawer({ mode, onClose }: RulesDrawerProps) {
  return (
    <AnimatePresence>
      {mode && (
        <>
          <motion.div
            key="backdrop"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.18 }}
            onClick={onClose}
            className="fixed inset-0 z-40 bg-black/55"
          />
          <motion.aside
            key="panel"
            initial={{ x: '100%', opacity: 0.8 }}
            animate={{ x: 0, opacity: 1 }}
            exit={{ x: '100%', opacity: 0.8 }}
            transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
            className="fixed right-0 top-0 z-50 flex h-full w-full max-w-md flex-col border-l border-white/[0.08] bg-[#1C1E22] text-[#ECE8E1] shadow-2xl"
            role="dialog"
            aria-modal="true"
            aria-label={mode === 'rules' ? 'Classic Carrom Rules' : 'Controls Guide'}
          >
            <div className="flex items-center justify-between border-b border-white/[0.07] px-6 py-5">
              <h2 className="font-display text-lg font-semibold text-[#F4EFE6]">
                {mode === 'rules' ? 'Classic Carrom Rules' : 'Controls & Aiming'}
              </h2>
              <button
                type="button"
                onClick={onClose}
                className="flex h-9 w-9 items-center justify-center rounded-lg text-[#9BA0AA] transition-colors hover:bg-white/[0.06] hover:text-[#F4EFE6]"
                aria-label="Close panel"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="flex-1 space-y-6 overflow-y-auto px-6 py-6 text-sm leading-relaxed text-[#B6BAC2]">
              {mode === 'rules' ? (
                <>
                  <section className="space-y-2">
                    <h3 className="font-display text-base font-semibold text-[#F4EFE6]">
                      01. Objective
                    </h3>
                    <p>
                      Clear all 9 of your assigned coins (White or Black) before your opponent, with the red Queen legally pocketed and covered. White breaks first on every match; sides swap on rematches.
                    </p>
                  </section>

                  <div className="h-px bg-white/[0.06]" />

                  <section className="space-y-2">
                    <h3 className="font-display text-base font-semibold text-[#F4EFE6]">
                      02. Queen Cover Rule
                    </h3>
                    <p>
                      After pocketing the red Queen, you must immediately pocket one of your own coins—either on the same shot or on your very next turn. If you miss or commit a foul, the Queen returns to the center circle.
                    </p>
                    <p>
                      You cannot pocket your final coin while the Queen is still on the board; doing so spots that coin back at center and ends your turn.
                    </p>
                  </section>

                  <div className="h-px bg-white/[0.06]" />

                  <section className="space-y-2">
                    <h3 className="font-display text-base font-semibold text-[#F4EFE6]">
                      03. Turns & Extra Shots
                    </h3>
                    <p>
                      Pocketing one of your own coins or the Queen earns an immediate extra shot. Pocketing an opponent&apos;s coin counts for your opponent and passes the turn unless you also pocketed your own. Each turn has a 30-second shot clock.
                    </p>
                  </section>

                  <div className="h-px bg-white/[0.06]" />

                  <section className="space-y-2">
                    <h3 className="font-display text-base font-semibold text-[#F4EFE6]">
                      04. Fouls & Penalties
                    </h3>
                    <p>
                      Pocketing the striker is a foul. One of your pocketed coins returns to the center circle (or becomes a due penalty paid automatically once you pocket a coin) and your turn ends. If the Queen was pending cover, it also returns to center.
                    </p>
                  </section>

                  <div className="h-px bg-white/[0.06]" />

                  <section className="space-y-2">
                    <h3 className="font-display text-base font-semibold text-[#F4EFE6]">
                      05. Classic Scoring
                    </h3>
                    <p>
                      The winner scores 1 point for each opponent coin remaining on the board, plus 3 bonus points if the winner covered the Queen.
                    </p>
                  </section>
                </>
              ) : (
                <>
                  <section className="space-y-2">
                    <h3 className="font-display text-base font-semibold text-[#F4EFE6]">
                      Position the Striker
                    </h3>
                    <p>
                      Drag directly inside your bottom baseline band, use the precision slider below the board, or nudge left and right with the arrow keys (hold Shift for larger steps). Red rings indicate overlap with another coin.
                    </p>
                  </section>

                  <div className="h-px bg-white/[0.06]" />

                  <section className="space-y-2">
                    <h3 className="font-display text-base font-semibold text-[#F4EFE6]">
                      Aim & Release
                    </h3>
                    <p>
                      Grab the striker and pull opposite your intended line of travel, just like a slingshot. Release to fire. The dashed guide traces your path to the first coin or rail contact.
                    </p>
                  </section>

                  <div className="h-px bg-white/[0.06]" />

                  <section className="space-y-2">
                    <h3 className="font-display text-base font-semibold text-[#F4EFE6]">
                      Cancel a Shot
                    </h3>
                    <p>
                      Pull back gently inside the dashed inner ring around the striker before releasing, or press Escape to abort without firing.
                    </p>
                  </section>

                  <div className="h-px bg-white/[0.06]" />

                  <section className="space-y-2">
                    <h3 className="font-display text-base font-semibold text-[#F4EFE6]">
                      Test 1v1 Instantly
                    </h3>
                    <p>
                      Every match pairs two live WebSocket sessions. Open this page in a second browser tab or window and press Find Match in both to play a full synchronized match.
                    </p>
                  </section>
                </>
              )}
            </div>
          </motion.aside>
        </>
      )}
    </AnimatePresence>
  );
}
