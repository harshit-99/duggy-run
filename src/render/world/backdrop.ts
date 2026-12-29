import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { Rng } from '../../core/rng';
import { GeoBuilder } from './GeoBuilder';
import type { ThemeStyle } from './themes';

/**
 * Distant ring of hills (highway) or a hazy city skyline, centred on the focus and moved with
 * it like a skybox layer, so the horizon never looks empty and real roads never reach it.
 */
export function buildBackdrop(style: ThemeStyle, sunDir: THREE.Vector3, seed: number): THREE.BufferGeometry {
  const rng = new Rng(seed);
  const solid = new GeoBuilder();
  const lights = new GeoBuilder();
  const base = new THREE.Color(style.backdropColor);
  const vary = (k: number) => {
    const c = base.clone();
    c.offsetHSL(rng.range(-0.03, 0.03), rng.range(-0.08, 0.05), rng.range(-k, k));
    return c;
  };

  if (style.backdrop === 'hills') {
    const ico = new THREE.IcosahedronGeometry(1, 1);
    ico.computeVertexNormals();
    const m = new THREE.Matrix4();
    for (let layer = 0; layer < 2; layer++) {
      const n = layer ? 22 : 28;
      const R = layer ? 330 : 250;
      for (let i = 0; i < n; i++) {
        const a = ((i + rng.range(0, 0.7)) / n) * Math.PI * 2;
        const r = R + rng.range(-25, 25);
        const w = rng.range(55, 120);
        const h = rng.range(22, 55) * (layer ? 1.35 : 1);
        solid.frame(Math.sin(a) * r, 0, Math.cos(a) * r, a);
        m.compose(new THREE.Vector3(0, -h * 0.28, 0), new THREE.Quaternion(), new THREE.Vector3(w / 2, h, w / 3));
        solid.geometry(ico, m, vary(0.06));
      }
    }
    ico.dispose();
  } else {
    const n = 110;
    for (let i = 0; i < n; i++) {
      const a = ((i + rng.range(0, 0.8)) / n) * Math.PI * 2;
      const r = rng.range(235, 300);
      const w = rng.range(12, 32);
      const d = rng.range(10, 20);
      const H = rng.range(14, 65);
      solid.frame(Math.sin(a) * r, 0, Math.cos(a) * r, a);
      lights.frame(Math.sin(a) * r, 0, Math.cos(a) * r, a);
      solid.block(0, 0, d / 2, w, H, d, vary(0.08));
      if (rng.chance(0.4)) solid.block(rng.range(-w / 3, w / 3), H, d / 2, 0.4, rng.range(4, 10), 0.4, base);
      if (style.night) {
        for (let k = 0; k < Math.floor((w * H) / 60); k++) {
          lights.panel(rng.range(-w / 2 + 1, w / 2 - 1), rng.range(2, H - 2), -0.05, 1.2, 1.0, rng.pick(style.windowLit));
        }
      }
    }
  }

  const haze = new THREE.Color(style.sky.horizon);
  const sun = sunDir.clone().normalize();
  const shadeHaze = (g: THREE.BufferGeometry, amount: number, shading: boolean) => {
    const col = g.getAttribute('color') as THREE.BufferAttribute;
    const nor = g.getAttribute('normal') as THREE.BufferAttribute;
    const c = new THREE.Color();
    const n = new THREE.Vector3();
    for (let i = 0; i < col.count; i++) {
      c.setRGB(col.getX(i), col.getY(i), col.getZ(i));
      if (shading) {
        n.fromBufferAttribute(nor, i);
        c.multiplyScalar(0.62 + 0.38 * Math.max(0, n.dot(sun)) + 0.12 * Math.max(0, n.y));
      }
      c.lerp(haze, amount);
      col.setXYZ(i, c.r, c.g, c.b);
    }
  };
  const parts: THREE.BufferGeometry[] = [];
  const g0 = solid.build();
  shadeHaze(g0, style.backdropHaze, true);
  parts.push(g0);
  if (!lights.empty) {
    const g1 = lights.build();
    shadeHaze(g1, 0.25, false);
    parts.push(g1);
  }
  const merged = parts.length > 1 ? mergeGeometries(parts) ?? g0 : g0;
  if (merged !== g0) for (const p of parts) p.dispose();
  return merged;
}
