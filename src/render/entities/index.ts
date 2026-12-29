import type * as THREE from 'three';
import type { ObstacleKind } from '../../core/contracts';
import { buildBarrier, buildCone, buildCrate, buildPothole, buildPuddle, buildRamp, buildRoadblock, buildSpeedBreaker, buildTrashBin } from './props';
import { buildAutoRickshaw, buildBus, buildCar, CAR_COLORS, CAR_TYPES } from './vehicles';
import { buildCow, buildFruitCart } from './street';
import type { ModelFactory } from './types';

export { BikeView } from './bike';
export { DogView } from './dog';
export { createPickupModel } from './pickups';
export { disposeObject } from './builder';
export { CAR_COLORS, CAR_TYPES } from './vehicles';
export type { AnimatedUserData } from './types';

const factories = new Map<string, ModelFactory>();
let carColorCounter = 0;

function normVariant(v: number | undefined): number {
  if (v === undefined || !Number.isFinite(v)) return 0;
  if (!Number.isInteger(v)) v = Math.floor(Math.abs(v) * 1000);
  return Math.abs(Math.trunc(v));
}

/** How many distinct looks a kind has (variant is taken modulo this). */
function variantCount(kind: ObstacleKind): number {
  switch (kind) {
    case 'car':
    case 'parkedCar':
      return CAR_TYPES.length * CAR_COLORS.length;
    case 'crate':
    case 'trashBin':
      return 2;
    case 'autoRickshaw':
    case 'bus':
      return 3;
    case 'cow':
    case 'fruitCart':
      return 3;
    case 'puddle':
    case 'pothole':
      return 4;
    default:
      return 1;
  }
}

function makeFactory(kind: ObstacleKind, v: number): ModelFactory {
  switch (kind) {
    case 'cone':
      return buildCone();
    case 'barrier':
      return buildBarrier();
    case 'crate':
      return buildCrate(v);
    case 'trashBin':
      return buildTrashBin(v);
    case 'roadblock':
      return buildRoadblock();
    case 'puddle':
      return buildPuddle(v);
    case 'pothole':
      return buildPothole(v);
    case 'speedBreaker':
      return buildSpeedBreaker();
    case 'ramp':
      return buildRamp();
    case 'parkedCar':
    case 'car': {
      const type = v % CAR_TYPES.length;
      return buildCar(type, CAR_COLORS[Math.floor(v / CAR_TYPES.length) % CAR_COLORS.length]);
    }
    case 'autoRickshaw':
      return buildAutoRickshaw(v);
    case 'bus':
      return buildBus(v);
    case 'cow':
      return buildCow(v);
    case 'fruitCart':
      return buildFruitCart(v);
  }
}

/**
 * Creates an obstacle model facing +Z with its origin at the bottom centre, sized to
 * OBSTACLE_SIZES[kind]. Geometry/materials are cached and shared per kind+variant; every call
 * returns new Object3D/Mesh instances. Animated models expose `userData.update(dt, speed)`
 * (see AnimatedUserData).
 *
 * Variants: car/parkedCar `variant % 4` = hatchback / sedan / SUV / taxi; `floor(variant / 4)`
 * picks the paint colour, and for variant 0..3 the colour cycles automatically per created
 * instance. autoRickshaw/bus/cow/fruitCart have 3 looks, crate/trashBin 2, puddle/pothole 4 shapes.
 */
export function createObstacleModel(kind: ObstacleKind, variant?: number): THREE.Object3D {
  const v = normVariant(variant) % variantCount(kind);
  let buildV = v;
  if ((kind === 'car' || kind === 'parkedCar') && v < CAR_TYPES.length) {
    // Only a body type was requested: cycle through paint colours so pooled cars differ.
    buildV = v + CAR_TYPES.length * ((carColorCounter++ * 5) % CAR_COLORS.length);
  }
  if ((kind === 'car' || kind === 'parkedCar') && buildV % CAR_TYPES.length === 3) buildV = 3; // taxi paint is fixed
  const key = `${kind === 'parkedCar' ? 'car' : kind}:${buildV}`;
  let f = factories.get(key);
  if (!f) {
    f = makeFactory(kind, buildV);
    factories.set(key, f);
  }
  const obj = f();
  obj.name = kind;
  obj.userData.kind = kind;
  obj.userData.variant = v;
  return obj;
}
