import * as THREE from 'three';

/**
 * GTA-style target marker floating above Duggy: an orange paw badge with a pointer.
 * Drawn on top of everything and scaled with distance so it stays readable in traffic.
 */
export class DogMarker {
  readonly sprite: THREE.Sprite;
  private t = 0;

  constructor() {
    const material = new THREE.SpriteMaterial({
      map: createTexture(),
      depthTest: false,
      depthWrite: false,
      transparent: true,
      toneMapped: false,
    });
    this.sprite = new THREE.Sprite(material);
    this.sprite.center.set(0.5, 0);
    this.sprite.renderOrder = 999;
    this.sprite.visible = false;
  }

  update(dt: number, visible: boolean, dog: THREE.Vector3, camera: THREE.Camera): void {
    this.sprite.visible = visible;
    if (!visible) return;
    this.t += dt;
    const dist = camera.position.distanceTo(dog);
    const k = THREE.MathUtils.clamp(dist * 0.075, 0.6, 4.5);
    this.sprite.position.set(dog.x, dog.y + 1.25 + k * 0.15 + Math.sin(this.t * 5) * 0.12 * k, dog.z);
    this.sprite.scale.set(k * 0.8, k, 1);
    const mat = this.sprite.material;
    mat.opacity = THREE.MathUtils.smoothstep(dist, 5, 11) * 0.75 + 0.25;
  }

  dispose(): void {
    this.sprite.material.map?.dispose();
    this.sprite.material.dispose();
  }
}

function createTexture(): THREE.Texture | null {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 160;
  const g = c.getContext('2d')!;
  const dark = '#023047';
  // pointer
  g.fillStyle = '#fb8500';
  g.strokeStyle = dark;
  g.lineWidth = 8;
  g.lineJoin = 'round';
  g.beginPath();
  g.moveTo(40, 100);
  g.lineTo(64, 150);
  g.lineTo(88, 100);
  g.closePath();
  g.fill();
  g.stroke();
  // badge
  g.beginPath();
  g.arc(64, 62, 52, 0, Math.PI * 2);
  g.fill();
  g.stroke();
  g.fillStyle = '#ffb703';
  g.beginPath();
  g.arc(64, 62, 40, 0, Math.PI * 2);
  g.fill();
  // paw
  g.fillStyle = dark;
  g.beginPath();
  g.ellipse(64, 76, 17, 14, 0, 0, Math.PI * 2);
  g.fill();
  for (const [x, y] of [
    [42, 58],
    [55, 44],
    [73, 44],
    [86, 58],
  ]) {
    g.beginPath();
    g.ellipse(x, y, 8, 9.5, 0, 0, Math.PI * 2);
    g.fill();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}
