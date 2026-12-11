// Arm model: turns controller ORIENTATION into a believable hand POSITION.
//
// An IMU can't measure position (double-integrating the accelerometer drifts
// within seconds), so instead we assume the controller is held in a hand at
// the end of an arm. The elbow follows part of the rotation, the wrist follows
// all of it — the same trick phone-VR controllers use. Pointing up raises the
// hand, swinging down brings it down and in, like a real arm.

import * as THREE from 'three';

// Neutral pose: blade (device +Y) pointing at the screen, phone screen facing up.
const NEUTRAL = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), -Math.PI / 2);
const NEUTRAL_INV = NEUTRAL.clone().invert();
const IDENTITY = new THREE.Quaternion();

export class ArmModel {
  constructor({ shoulder, upperArm = 0.3, forearm = 0.3, elbowFollow = 0.45 }) {
    this.shoulder = shoulder.clone();
    // In the neutral pose the upper arm hangs down and slightly forward,
    // the forearm points straight at the screen.
    this.upperArm = new THREE.Vector3(0, -0.9, -0.45).normalize().multiplyScalar(upperArm);
    this.forearm = new THREE.Vector3(0, 0, -forearm);
    this.elbowFollow = elbowFollow; // 0 = elbow fixed, 1 = whole arm rigid

    this.elbow = new THREE.Vector3();
    this.wrist = new THREE.Vector3();
    this._rel = new THREE.Quaternion();
    this._part = new THREE.Quaternion();
    this._v = new THREE.Vector3();
  }

  // q: controller orientation (device -> world). Returns wrist position (= saber pivot).
  update(q) {
    // Rotation away from the neutral pose, in world frame.
    this._rel.copy(q).multiply(NEUTRAL_INV);
    this._part.slerpQuaternions(IDENTITY, this._rel, this.elbowFollow);

    this.elbow.copy(this.shoulder).add(this._v.copy(this.upperArm).applyQuaternion(this._part));
    this.wrist.copy(this.elbow).add(this._v.copy(this.forearm).applyQuaternion(this._rel));
    return this.wrist;
  }
}

// Faint arm segments so you can see what the model is doing.
export class ArmView {
  constructor(scene) {
    const mat = new THREE.MeshStandardMaterial({ color: 0x9aa3c7, transparent: true, opacity: 0.35, roughness: 0.6 });
    const seg = () => {
      const m = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 1, 10), mat);
      scene.add(m);
      return m;
    };
    this.upper = seg();
    this.fore = seg();
    this.visible = true;
  }

  update(arm) {
    place(this.upper, arm.shoulder, arm.elbow);
    place(this.fore, arm.elbow, arm.wrist);
  }

  setVisible(v) {
    this.visible = v;
    this.upper.visible = this.fore.visible = v;
  }
}

const Y = new THREE.Vector3(0, 1, 0);
function place(mesh, a, b) {
  const d = new THREE.Vector3().subVectors(b, a);
  mesh.position.copy(a).addScaledVector(d, 0.5);
  mesh.scale.set(1, d.length(), 1);
  mesh.quaternion.setFromUnitVectors(Y, d.normalize());
}
