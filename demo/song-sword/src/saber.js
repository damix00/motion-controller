import * as THREE from 'three';

export const BLADE_START = 0.18; // hilt length (m)
export const BLADE_LENGTH = 1.1; // tip distance from pivot (m)

const TRAIL_FRAMES = 12;

// Saber pivots around a fixed hand position. Orientation only — an IMU can't
// give position (see the position discussion).
export class Saber {
  constructor(scene, pivot, color = 0x35d0ff) {
    this.pivot = pivot.clone();
    this.group = new THREE.Group();
    this.group.position.copy(this.pivot);
    scene.add(this.group);

    const hilt = new THREE.Mesh(
      new THREE.CylinderGeometry(0.025, 0.03, BLADE_START, 16),
      new THREE.MeshStandardMaterial({ color: 0x777b85, metalness: 0.8, roughness: 0.3 }),
    );
    hilt.position.y = BLADE_START / 2;
    this.group.add(hilt);

    const bladeLen = BLADE_LENGTH - BLADE_START;
    const core = new THREE.Mesh(
      new THREE.CylinderGeometry(0.012, 0.016, bladeLen, 12),
      new THREE.MeshBasicMaterial({ color: 0xffffff }),
    );
    core.position.y = BLADE_START + bladeLen / 2;
    this.group.add(core);

    const glow = new THREE.Mesh(
      new THREE.CylinderGeometry(0.035, 0.04, bladeLen, 16),
      new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.55, blending: THREE.AdditiveBlending, depthWrite: false }),
    );
    glow.position.y = core.position.y;
    this.group.add(glow);

    this.light = new THREE.PointLight(color, 2, 3);
    this.light.position.y = 0.7;
    this.group.add(this.light);

    // Trail ribbon: a strip between blade-base and tip positions of recent frames.
    this._trail = [];
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(TRAIL_FRAMES * 2 * 3), 3));
    const colors = new Float32Array(TRAIL_FRAMES * 2 * 3);
    const c = new THREE.Color(color);
    for (let i = 0; i < TRAIL_FRAMES; i++) {
      const f = 1 - i / (TRAIL_FRAMES - 1);
      for (let k = 0; k < 2; k++) colors.set([c.r * f, c.g * f, c.b * f], (i * 2 + k) * 3);
    }
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    const idx = [];
    for (let i = 0; i < TRAIL_FRAMES - 1; i++) {
      const a = i * 2, b = a + 1, c2 = a + 2, d = a + 3;
      idx.push(a, b, c2, b, d, c2);
    }
    geo.setIndex(idx);
    this.trailMesh = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({
      vertexColors: true, transparent: true, opacity: 0.6, side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending, depthWrite: false,
    }));
    this.trailMesh.frustumCulled = false;
    scene.add(this.trailMesh);

    this.prevQ = new THREE.Quaternion();
    this.q = new THREE.Quaternion();
    this.prevPivot = this.pivot.clone();
  }

  // pivot = hand position (from the arm model), q = controller orientation.
  setPose(pivot, q) {
    this.prevQ.copy(this.q);
    this.prevPivot.copy(this.pivot);
    this.q.copy(q);
    this.pivot.copy(pivot);
    this.group.quaternion.copy(q);
    this.group.position.copy(pivot);
    this._updateTrail();
  }

  pointAt(q, dist, out = new THREE.Vector3(), pivot = this.pivot) {
    return out.set(0, dist, 0).applyQuaternion(q).add(pivot);
  }

  _updateTrail() {
    this._trail.unshift([this.pointAt(this.q, BLADE_START + 0.25), this.pointAt(this.q, BLADE_LENGTH)]);
    if (this._trail.length > TRAIL_FRAMES) this._trail.pop();
    const pos = this.trailMesh.geometry.attributes.position;
    for (let i = 0; i < TRAIL_FRAMES; i++) {
      const [base, tip] = this._trail[Math.min(i, this._trail.length - 1)];
      pos.setXYZ(i * 2, base.x, base.y, base.z);
      pos.setXYZ(i * 2 + 1, tip.x, tip.y, tip.z);
    }
    pos.needsUpdate = true;
  }
}
