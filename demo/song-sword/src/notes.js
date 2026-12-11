import * as THREE from 'three';
import { BLADE_START, BLADE_LENGTH } from './saber.js';

const SIZE = 0.4;
const SPAWN_Z = -24;
const SPEED = 6;          // m/s toward the player
const HIT_Z = [-1.5, 0.1]; // notes can only be cut inside this z window
const MISS_Z = 0.8;
const HIT_RADIUS = 0.27;  // blade-to-note-center distance that counts as a hit
const MIN_CUT_SPEED = 1.2; // m/s at the tip
const SWEEP_STEPS = 6;    // sub-steps between frames so fast swings don't tunnel

const LANES_X = [-0.5, 0, 0.5];
const LANES_Y = [0.9, 1.4];

// Cut direction = direction the blade must move through the note.
const DIRS = {
  up: new THREE.Vector2(0, 1),
  down: new THREE.Vector2(0, -1),
  left: new THREE.Vector2(-1, 0),
  right: new THREE.Vector2(1, 0),
  any: null,
};
const DIR_ROT = { up: 0, down: Math.PI, left: Math.PI / 2, right: -Math.PI / 2 };

export class Notes {
  constructor(scene, saber, { onHit, onMiss }) {
    this.scene = scene;
    this.saber = saber;
    this.onHit = onHit;
    this.onMiss = onMiss;
    this.notes = [];
    this.debris = [];
    this.bpm = 96;
    this._beatTimer = 0;

    this.boxGeo = new THREE.BoxGeometry(SIZE, SIZE, SIZE);
    this.halfGeo = new THREE.BoxGeometry(SIZE, SIZE / 2, SIZE);
    this.boxMat = new THREE.MeshStandardMaterial({ color: 0xd8304a, emissive: 0x40060f, roughness: 0.35, metalness: 0.2 });
    this.markMat = new THREE.MeshBasicMaterial({ color: 0xffffff });

    const arrow = new THREE.Shape();
    arrow.moveTo(0, 0.11); arrow.lineTo(0.12, -0.04); arrow.lineTo(-0.12, -0.04); arrow.closePath();
    this.arrowGeo = new THREE.ShapeGeometry(arrow);
    this.dotGeo = new THREE.CircleGeometry(0.06, 20);

    this._a = new THREE.Vector3();
    this._b = new THREE.Vector3();
    this._q = new THREE.Quaternion();
    this._p = new THREE.Vector3();
  }

  clear() {
    for (const n of this.notes) this.scene.remove(n.mesh);
    for (const d of this.debris) this.scene.remove(d.mesh);
    this.notes = [];
    this.debris = [];
  }

  spawn() {
    const dirName = Object.keys(DIRS)[Math.floor(Math.random() * 5)];
    const mesh = new THREE.Mesh(this.boxGeo, this.boxMat);
    const mark = new THREE.Mesh(dirName === 'any' ? this.dotGeo : this.arrowGeo, this.markMat);
    mark.position.z = SIZE / 2 + 0.001;
    mark.rotation.z = DIR_ROT[dirName] ?? 0;
    mesh.add(mark);
    mesh.position.set(
      LANES_X[Math.floor(Math.random() * LANES_X.length)],
      LANES_Y[Math.floor(Math.random() * LANES_Y.length)],
      SPAWN_Z,
    );
    this.scene.add(mesh);
    this.notes.push({ mesh, dir: DIRS[dirName] });
  }

  update(dt, playing, frameDt) {
    if (playing) {
      this._beatTimer += dt;
      const beat = 60 / this.bpm;
      while (this._beatTimer >= beat) {
        this._beatTimer -= beat;
        if (Math.random() < 0.7) this.spawn();
      }
    }

    const tipVel = this._tipVelocity(frameDt);

    for (let i = this.notes.length - 1; i >= 0; i--) {
      const n = this.notes[i];
      if (playing) n.mesh.position.z += SPEED * dt;
      const p = n.mesh.position;

      if (p.z > HIT_Z[0] && p.z < HIT_Z[1] && this._bladeTouches(p)) {
        const speed = Math.hypot(tipVel.x, tipVel.y);
        const goodDir = !n.dir || (speed > 0 && (tipVel.x * n.dir.x + tipVel.y * n.dir.y) / speed > 0.35);
        if (speed >= MIN_CUT_SPEED) {
          this._cut(n, tipVel);
          this.notes.splice(i, 1);
          if (goodDir) this.onHit(n, speed);
          else this.onMiss(n, 'wrong direction');
          continue;
        }
      }

      if (p.z > MISS_Z) {
        this.scene.remove(n.mesh);
        this.notes.splice(i, 1);
        this.onMiss(n, 'missed');
      }
    }

    for (let i = this.debris.length - 1; i >= 0; i--) {
      const d = this.debris[i];
      d.life -= dt;
      d.vel.y -= 9.8 * dt;
      d.mesh.position.addScaledVector(d.vel, dt);
      d.mesh.rotation.x += d.spin.x * dt;
      d.mesh.rotation.z += d.spin.z * dt;
      d.mesh.material.opacity = Math.max(0, d.life);
      if (d.life <= 0) {
        this.scene.remove(d.mesh);
        d.mesh.material.dispose();
        this.debris.splice(i, 1);
      }
    }
  }

  // Swept test: check the blade at several orientations between last frame and this one.
  _bladeTouches(p) {
    const s = this.saber;
    for (let k = 0; k <= SWEEP_STEPS; k++) {
      const f = k / SWEEP_STEPS;
      this._q.slerpQuaternions(s.prevQ, s.q, f);
      this._p.lerpVectors(s.prevPivot, s.pivot, f);
      s.pointAt(this._q, BLADE_START, this._a, this._p);
      s.pointAt(this._q, BLADE_LENGTH, this._b, this._p);
      if (distPointSegment(p, this._a, this._b) < HIT_RADIUS) return true;
    }
    return false;
  }

  _tipVelocity(frameDt) {
    const s = this.saber;
    if (!frameDt) return new THREE.Vector3();
    const now = s.pointAt(s.q, BLADE_LENGTH, new THREE.Vector3());
    const prev = s.pointAt(s.prevQ, BLADE_LENGTH, new THREE.Vector3(), s.prevPivot);
    return now.sub(prev).divideScalar(frameDt);
  }

  _cut(n, tipVel) {
    this.scene.remove(n.mesh);
    // Split perpendicular to the swing direction.
    const swing = new THREE.Vector2(tipVel.x, tipVel.y).normalize();
    const normal = new THREE.Vector3(-swing.y, swing.x, 0);
    const angle = Math.atan2(swing.y, swing.x) - Math.PI / 2;
    for (const side of [1, -1]) {
      const mesh = new THREE.Mesh(this.halfGeo, this.boxMat.clone());
      mesh.material.transparent = true;
      mesh.position.copy(n.mesh.position).addScaledVector(normal, side * SIZE / 4);
      mesh.rotation.z = angle + Math.PI / 2;
      this.scene.add(mesh);
      this.debris.push({
        mesh,
        life: 1,
        vel: normal.clone().multiplyScalar(side * 1.5).add(new THREE.Vector3(tipVel.x * 0.15, tipVel.y * 0.15, SPEED * 0.4)),
        spin: new THREE.Vector3(side * 4, 0, side * 6),
      });
    }
  }
}

function distPointSegment(p, a, b) {
  const abx = b.x - a.x, aby = b.y - a.y, abz = b.z - a.z;
  const t = Math.max(0, Math.min(1,
    ((p.x - a.x) * abx + (p.y - a.y) * aby + (p.z - a.z) * abz) / (abx * abx + aby * aby + abz * abz)));
  const dx = a.x + abx * t - p.x, dy = a.y + aby * t - p.y, dz = a.z + abz * t - p.z;
  return Math.hypot(dx, dy, dz);
}
