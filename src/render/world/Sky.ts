import * as THREE from 'three';
import type { ThemeStyle } from './themes';

const vertexShader = /* glsl */ `
varying vec3 vDir;
void main() {
  vDir = normalize(position);
  vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  // Push to the far plane so the dome is never clipped and never hides geometry.
  p.z = p.w * 0.99999;
  gl_Position = p;
}`;

const fragmentShader = /* glsl */ `
uniform vec3 uTop;
uniform vec3 uHorizon;
uniform vec3 uBottom;
uniform vec3 uSunDir;
uniform vec3 uSunColor;
uniform float uSunSize;
uniform float uClouds;
uniform vec3 uCloudColor;
uniform float uStars;
uniform float uTime;
varying vec3 vDir;

float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float noise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x), u.y);
}
float fbm(vec2 p) {
  float v = 0.0;
  float a = 0.5;
  for (int i = 0; i < 4; i++) { v += a * noise(p); p *= 2.03; a *= 0.5; }
  return v;
}

void main() {
  vec3 d = normalize(vDir);
  float h = d.y;
  vec3 col = h > 0.0
    ? mix(uHorizon, uTop, pow(clamp(h, 0.0, 1.0), 0.55))
    : mix(uHorizon, uBottom, smoothstep(0.0, -0.25, h));

  float sd = dot(d, normalize(uSunDir));
  float disc = smoothstep(cos(uSunSize), cos(uSunSize * 0.82), sd);
  float glow = pow(max(sd, 0.0), 48.0) * 0.55 + pow(max(sd, 0.0), 6.0) * 0.18;
  col += uSunColor * glow;

  if (uStars > 0.5 && h > 0.0) {
    vec2 g = d.xz / (h + 0.35) * 90.0;
    vec2 cell = floor(g);
    float r = hash(cell);
    float star = step(0.985, r) * smoothstep(0.42, 0.0, length(fract(g) - 0.5));
    col += vec3(star) * (0.6 + 0.4 * sin(uTime * 2.0 + r * 50.0)) * smoothstep(0.0, 0.25, h);
  }

  if (uClouds > 0.0 && h > 0.0) {
    vec2 uv = d.xz / (h + 0.12) * 1.6 + vec2(uTime * 0.004, uTime * 0.0015);
    float n = fbm(uv);
    float c = smoothstep(1.0 - uClouds * 0.9, 1.15 - uClouds * 0.6, n) * smoothstep(0.0, 0.18, h);
    vec3 cc = mix(uCloudColor, uHorizon, 0.25) + uSunColor * glow * 0.6;
    col = mix(col, cc, c * 0.85);
  }

  col = mix(col, uSunColor * 1.4, disc);
  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

/** Gradient sky dome with sun/moon disc, soft procedural clouds and (at night) stars. */
export class Sky {
  readonly mesh: THREE.Mesh;
  private readonly material: THREE.ShaderMaterial;

  constructor(style: ThemeStyle, sunDir: THREE.Vector3, radius = 500) {
    const s = style.sky;
    this.material = new THREE.ShaderMaterial({
      vertexShader,
      fragmentShader,
      uniforms: {
        uTop: { value: new THREE.Color(s.top) },
        uHorizon: { value: new THREE.Color(s.horizon) },
        uBottom: { value: new THREE.Color(s.bottom) },
        uSunDir: { value: sunDir.clone() },
        uSunColor: { value: new THREE.Color(s.sun) },
        uSunSize: { value: s.sunSize },
        uClouds: { value: s.clouds },
        uCloudColor: { value: new THREE.Color(s.cloudColor) },
        uStars: { value: s.stars ? 1 : 0 },
        uTime: { value: 0 },
      },
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
    });
    this.mesh = new THREE.Mesh(new THREE.SphereGeometry(radius, 32, 16), this.material);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = -1000;
    this.mesh.name = 'sky';
  }

  update(dt: number, centre: THREE.Vector3): void {
    this.mesh.position.set(centre.x, 0, centre.z);
    this.material.uniforms.uTime.value += dt;
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    this.material.dispose();
  }
}
