/** Tuning constants for the dog AI (see DogController). */
export const DOG_TUNING = {
  /** Route gap (m) under which the dog panics and sprints. */
  sprintGap: 22,
  /** Speed factor (of cruise) while tired. */
  tiredSpeedFactor: 0.55,
  /** Energy (0..1) Duggy gets back after a tired phase. */
  recoverEnergy: 0.45,
  /** Route gaps (m) for full / medium / low pressure on Duggy's energy. */
  pressureNear: 15,
  pressureMid: 35,
  pressureFar: 60,
  /** A biker up to this far ahead (m) still counts as riding alongside (full pressure). */
  alongside: 6,
  /** While sprinting he tries to run this much faster than the biker (m/s)… */
  sprintLead: 2,
  /** …but never faster than dogSprintSpeed * sprintMaxFactor (nitro can beat him). */
  sprintMaxFactor: 1.3,
  /** Forward acceleration / deceleration limits (m/s²). */
  accel: 9,
  decel: 12,
  /** Speed factor near / inside junction areas (catch opportunity). */
  junctionSpeedFactor: 0.7,
  /** Route distance around a junction centre where the dog slows down (m). */
  junctionSlowRange: 10,
  /** Rubber band: starts slowing at rubberBandStart * escapeGap, down to rubberBandMin * cruise. */
  rubberBandStart: 0.6,
  rubberBandEnd: 0.85,
  rubberBandMin: 0.8,
  /** Lateral motion. */
  maxLateralSpeed: 6,
  lateralAccel: 22,
  /** Fraction of lateralAccel used to plan the braking profile toward the target lateral. */
  lateralBrakeFactor: 0.6,
  /** Keep |lateral| <= halfWidth - edgeMargin. */
  edgeMargin: 1,
  /** Obstacle avoidance look-ahead (m) for static obstacles (at least; scales with speed). */
  avoidLookahead: 20,
  /** Look-ahead time (s) for static obstacles at high speed. */
  avoidLookaheadTime: 1.1,
  /** Minimum look-ahead time (s) for moving traffic. */
  trafficHorizon: 1.6,
  /** Query window around the dog (m). */
  queryBehind: 14,
  queryAhead: 60,
  /** Extra clearance wanted around solid obstacles (m). */
  avoidMargin: 0.7,
  dogRadius: 0.45,
  /** Hysteresis (cost per metre) toward the previous avoidance target, so dodges don't flip sides. */
  commitCost: 0.3,
  /** Candidate lateral spacing for avoidance (m). */
  candidateStep: 0.5,
  /** Hop over non-solid obstacles. */
  jumpHeight: 0.6,
  jumpDuration: 0.45,
  /** Emergency leap over a low solid obstacle the dog could not avoid. */
  bigJumpHeight: 1.6,
  bigJumpDuration: 0.62,
  bigJumpMaxObstacleHeight: 1.35,
  /** Avoidance cost of planning a leap over a low static obstacle (vs ~10+ for hitting a solid). */
  leapCost: 3,
  /** Extra seconds of lateral motion prediction for lane-changing traffic / walking cows. */
  lateralPredictTime: 0.6,
  /** Juke side-steps when the player is right behind. */
  jukeGap: 8,
  jukeDuration: 0.5,
  /** Junction telegraph. */
  junctionLookahead: 45,
  telegraphDistance: 20,
  telegraphLateral: 0.6,
  /** Intro barking. */
  barkInterval: 0.75,
  barkDuration: 0.6,
  firstBarkDelay: 0.2,
  /** Turn-around at chase start (s). */
  turnAroundTime: 0.35,
  /** Heading smoothing rate (1/s). */
  headingRate: 12,
  /** Deceleration smoothing when caught (1/s). */
  caughtDecelRate: 3,
} as const;
