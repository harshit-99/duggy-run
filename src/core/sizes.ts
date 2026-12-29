import type { ObstacleKind } from './contracts';

/**
 * Footprint of every obstacle model, shared by the model factories (render/entities)
 * and the colliders (sim/obstacles). `length` is along the model's +Z (forward),
 * `width` along X, `height` along Y. Models must match these within ~10%.
 * Obstacles are placed with rotation.y = route heading, so e.g. a barrier's `width`
 * spans ACROSS the road.
 */
export const OBSTACLE_SIZES: Record<ObstacleKind, { length: number; width: number; height: number }> = {
  cone: { length: 0.45, width: 0.45, height: 0.75 },
  barrier: { length: 0.5, width: 2.6, height: 1.1 },
  crate: { length: 1.0, width: 1.0, height: 1.0 },
  trashBin: { length: 0.7, width: 0.7, height: 1.1 },
  roadblock: { length: 0.6, width: 4.0, height: 1.3 },
  puddle: { length: 3.0, width: 2.2, height: 0.03 },
  pothole: { length: 1.4, width: 1.4, height: 0.05 },
  speedBreaker: { length: 0.8, width: 7.0, height: 0.12 },
  ramp: { length: 4.0, width: 3.0, height: 1.2 },
  parkedCar: { length: 4.2, width: 1.8, height: 1.5 },
  car: { length: 4.2, width: 1.8, height: 1.5 },
  autoRickshaw: { length: 2.7, width: 1.4, height: 1.8 },
  bus: { length: 10.0, width: 2.5, height: 3.2 },
  cow: { length: 2.2, width: 0.8, height: 1.5 },
  fruitCart: { length: 2.0, width: 1.2, height: 1.3 },
};

/** Road layout shared by track generation, traffic lanes and the dog AI. */
export const ROAD = {
  /** Drivable half width (2 lanes each way). */
  halfWidth: 7,
  laneWidth: 3.5,
  /** Lane centre offsets (lateral). Negative = same-direction traffic (keep left). */
  lanes: [-5.25, -1.75, 1.75, 5.25] as const,
  sidewalkWidth: 3,
  curbHeight: 0.15,
} as const;
