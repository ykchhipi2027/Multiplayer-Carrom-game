// Canonical 1000x1000 board coordinate space.
// White sits at the bottom (high Y) and shoots upward (negative Y).
// Black sits at the top (low Y) and Black's client rotates the viewport 180°
// so both players always aim upward from their own bottom baseline.

export const BOARD_SIZE = 1000;
export const BOARD_CENTER = 500;

// Matte charcoal frame rail thickness on each side
export const FRAME_THICKNESS = 64;
export const PLAY_MIN = FRAME_THICKNESS; // 64
export const PLAY_MAX = BOARD_SIZE - FRAME_THICKNESS; // 936
export const PLAY_SIZE = PLAY_MAX - PLAY_MIN; // 872

// Corner pocket geometry (recessed slightly into corners of the playing surface)
export const POCKET_OFFSET = 32;
export const POCKET_RADIUS = 37;
export const POCKET_CAPTURE_RADIUS = 33;

export const POCKETS: ReadonlyArray<{ x: number; y: number }> = [
  { x: PLAY_MIN + POCKET_OFFSET, y: PLAY_MIN + POCKET_OFFSET }, // top-left
  { x: PLAY_MAX - POCKET_OFFSET, y: PLAY_MIN + POCKET_OFFSET }, // top-right
  { x: PLAY_MIN + POCKET_OFFSET, y: PLAY_MAX - POCKET_OFFSET }, // bottom-left
  { x: PLAY_MAX - POCKET_OFFSET, y: PLAY_MAX - POCKET_OFFSET }, // bottom-right
];

// Piece radii & masses
export const COIN_RADIUS = 20;
export const STRIKER_RADIUS = 25;
export const COIN_MASS = 1.0;
export const STRIKER_MASS = 2.05;

// Baseline coordinates (in canonical White-bottom coordinate space)
// Standard Carrom baseline spans symmetrically between the two red end-circles.
export const BASELINE_MARGIN_FROM_EDGE = 124;
export const WHITE_BASELINE_Y = PLAY_MAX - BASELINE_MARGIN_FROM_EDGE; // 812
export const BLACK_BASELINE_Y = PLAY_MIN + BASELINE_MARGIN_FROM_EDGE; // 188
export const BASELINE_HALF_SPAN = 262;
export const BASELINE_MIN_X = BOARD_CENTER - BASELINE_HALF_SPAN; // 238
export const BASELINE_MAX_X = BOARD_CENTER + BASELINE_HALF_SPAN; // 762
export const BASELINE_BAND_HEIGHT = 44; // distance between parallel baseline lines

// Center circle markings
export const CENTER_OUTER_RADIUS = 104;
export const CENTER_INNER_RADIUS = 23;

// Physics tuning (60Hz fixed timestep, sub-stepped to prevent tunneling)
export const FIXED_DT = 1 / 60;
export const SUB_STEPS = 4;
export const MAX_SIMULATION_TICKS = 60 * 14; // 14s safety cap
export const PIECE_RESTITUTION = 0.88;
export const WALL_RESTITUTION = 0.78;
// Per-second exponential friction coefficient calibrated for crisp wooden Carrom glide
export const LINEAR_DAMPING = 1.38;
export const COULOMB_DECEL = 112; // constant sliding friction px/s^2 for natural crisp stops
export const STOP_SPEED_THRESHOLD = 9.5;

// Shot power limits
export const MIN_STRIKE_SPEED = 240;
export const MAX_STRIKE_SPEED = 2350;
export const MAX_DRAG_PULL = 185;
export const CANCEL_DRAG_RADIUS = 20;

// Timing constants
export const TURN_DURATION_MS = 30_000;
export const RECONNECT_GRACE_MS = 15_000;
export const PHYSICS_SYNC_EVERY_TICKS = 4; // ~15 Hz correction frames while moving
export const MAX_NAME_LENGTH = 24;
export const TOTAL_COINS_PER_PLAYER = 9;
export const QUEEN_SCORE_BONUS = 3;
