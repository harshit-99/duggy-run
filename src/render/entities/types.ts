import type * as THREE from 'three';
import type { ObstacleKind } from '../../core/contracts';

/**
 * Convention for `obj.userData` of models returned by createObstacleModel / createPickupModel.
 *
 * - `update` is present on animated models only. Call it once per frame:
 *     obstacles / traffic: `update(dt, speed)` – `speed` = the object's current forward speed in m/s
 *       (0 for parked cars / standing cows). Wheels spin, cow legs walk + tail swishes when speed > 0,
 *       roadblock lamps blink regardless of speed.
 *     pickups: `update(dt)` – spin + bob (speed is ignored).
 * - `kind` / `variant` echo the factory arguments (variant normalised to a non-negative integer).
 * - Meshes flagged `userData.ignoreBounds = true` (fruit-cart umbrella) are decorative overhangs
 *   that intentionally exceed OBSTACLE_SIZES; colliders should use OBSTACLE_SIZES anyway.
 */
export interface AnimatedUserData {
  update?: (dt: number, speed?: number) => void;
  kind?: ObstacleKind | 'coin' | 'nitro';
  variant?: number;
  ignoreBounds?: boolean;
}

export type ModelFactory = () => THREE.Object3D;
