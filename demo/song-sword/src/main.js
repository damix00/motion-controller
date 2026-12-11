import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';

import { Fusion } from './fusion.js';
import { PhoneSource, SimSource } from './sources.js';
import { Saber } from './saber.js';
import { Notes } from './notes.js';
import { Panel } from './panel.js';
import { ArmModel, ArmView } from './arm.js';
import { AxisDetector } from './axes.js';
import { PhonePose, MotionOffset } from './phonepose.js';
import { CameraTracker, CameraHand } from './tracker.js';

// ---- scene ------------------------------------------------------------------

const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.setSize(innerWidth, innerHeight);
document.getElementById('app').appendChild(renderer.domElement);

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x05060c);
scene.fog = new THREE.Fog(0x05060c, 8, 26);

const camera = new THREE.PerspectiveCamera(70, innerWidth / innerHeight, 0.05, 100);
// First person: camera = head, the arm hangs from a shoulder next to it.
const HEAD = new THREE.Vector3(0, 1.6, 0.35);
camera.position.copy(HEAD);
camera.lookAt(0, 1.2, -4);

scene.add(new THREE.HemisphereLight(0x8899ff, 0x101018, 0.6));
const key = new THREE.DirectionalLight(0xffffff, 1.2);
key.position.set(2, 4, 3);
scene.add(key);

const grid = new THREE.GridHelper(60, 60, 0x2a3c8a, 0x141a38);
grid.position.z = -20;
scene.add(grid);

// Neon lane rails
const railMat = new THREE.MeshBasicMaterial({ color: 0x7a3cff });
for (const x of [-0.95, 0.95]) {
  const rail = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.03, 40), railMat);
  rail.position.set(x, 0.02, -19);
  scene.add(rail);
}

const composer = new EffectComposer(renderer);
composer.addPass(new RenderPass(scene, camera));
composer.addPass(new UnrealBloomPass(new THREE.Vector2(innerWidth, innerHeight), 0.9, 0.4, 0.2));
composer.addPass(new OutputPass());

addEventListener('resize', () => {
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight);
  composer.setSize(innerWidth, innerHeight);
});

// ---- sensors ------------------------------------------------------------------

const fusion = new Fusion();
let sim = null;

// Which rotationRate value is which axis differs between browsers: detect it.
const axes = new AxisDetector('song-sword-axes:' + navigator.userAgent);

// Two ways to get the phone's orientation:
//   'phone'  — the phone's own sensor fusion (deviceorientation). Reliable; default.
//   'fusion' — our own gyro+accel fusion from raw data (src/fusion.js). Mirrors the
//              ESP32 firmware; use it to study drift.
let mode = 'phone';
const phonePose = new PhonePose();
const motion = new MotionOffset();

function currentQ() {
  if (sim || mode === 'fusion' || !phonePose.valid) return fusion.q;
  return phonePose.q;
}

// Grip = where the blade comes out of the phone.
//   'top'    — out of the top edge (device +Y). Default.
//   'screen' — out of the screen (device +Z). Used with the glow marker, so the
//              screen faces the webcam while you aim at the monitor.
let grip = 'top';
const BLADE_AXIS = { top: new THREE.Vector3(0, 1, 0), screen: new THREE.Vector3(0, 0, 1) };
const GRIP_SCREEN = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), Math.PI / 2); // saber +Y -> device +Z
const _saberQ = new THREE.Quaternion();
const _n = new THREE.Vector3();

// Orientation of the saber (blade = its local +Y).
function saberQ() {
  const q = currentQ();
  return grip === 'screen' ? _saberQ.copy(q).multiply(GRIP_SCREEN) : q;
}

// 1 when the phone screen faces the webcam (which sits at the monitor, toward -Z).
function screenFacing() {
  return -_n.set(0, 0, 1).applyQuaternion(currentQ()).z;
}

function setGrip(g) {
  grip = g;
  toast(g === 'screen'
    ? 'Glow grip: screen facing the monitor, blade comes out of the screen — then Recenter'
    : 'Normal grip: blade comes out of the top of the phone — then Recenter');
}

const phone = new PhoneSource({
  onSample: (s) => {
    if (sim) return; // mouse sim active: ignore the phone
    if (s.orient) phonePose.update(s.orient);
    motion.update(s.t, currentQ(), s.linAccel, s.accel);

    // Raw fusion always runs too, so the drift panel works in either mode.
    const oldMapping = axes.mapping;
    const newMapping = axes.observe(s.t, s.rawRotation, s.accel);
    if (newMapping) {
      // Bias was measured with the old mapping: carry it over to the new axes.
      fusion.bias.fromArray(axes.map(axes.unmap(fusion.bias.toArray(), oldMapping)));
      toast(`Gyro axes detected (${axes.describe()}) — press Recenter`);
    }
    if (!fusion.calibrated && fusion.calib.state === 'idle') fusion.startCalibration();
    fusion.push({ t: s.t, gyro: axes.map(s.rawRotation), accel: s.accel, tilt: s.tilt });
  },
  onCommand: (cmd) => actions[cmd]?.(),
  onMarker: (m) => {
    // Phone turned its glow on: switch to the glow grip, start the webcam, look for that color.
    if (m.on) {
      tracker.hue = m.hue;
      if (grip !== 'screen') setGrip('screen');
      if (!tracker.running) actions.toggleCamera();
    } else if (grip !== 'top') {
      setGrip('top');
    }
  },
});

let controllerUrl = `https://<this computer's IP>:${location.port}/controller.html`;
fetch('/lan').then((r) => r.json()).then((ips) => {
  if (ips.length) controllerUrl = ips.map((ip) => `https://${ip}:${location.port}/controller.html`).join('  or  ');
}).catch(() => {});

// Tell the phone how calibration is going so it can show it too.
setInterval(() => {
  phone.send({ type: 'status', calib: fusion.calib, calibrated: fusion.calibrated, hz: Math.round(fusion.rate) });
}, 250);

// ---- game ---------------------------------------------------------------------

const arm = new ArmModel({ shoulder: new THREE.Vector3(0.2, 1.42, HEAD.z) }); // right arm
const armView = new ArmView(scene);
const saber = new Saber(scene, arm.update(fusion.q));
const hud = {
  score: document.getElementById('score'),
  combo: document.getElementById('combo'),
  acc: document.getElementById('accuracy'),
  msg: document.getElementById('message'),
  overlay: document.getElementById('overlay'),
  toast: document.getElementById('toast'),
};
const stats = { score: 0, combo: 0, hits: 0, total: 0 };
let playing = false;

const notes = new Notes(scene, saber, {
  onHit: (n, speed) => {
    stats.hits++; stats.total++; stats.combo++;
    stats.score += Math.round((50 + Math.min(speed, 8) * 10) * (1 + Math.min(stats.combo, 32) / 8));
    beep(660 + Math.min(stats.combo, 12) * 40, 0.06);
  },
  onMiss: (n, why) => {
    stats.total++; stats.combo = 0;
    toast(why);
    beep(140, 0.12);
  },
});

const actions = {
  calibrate: () => { fusion.startCalibration(); toast('Calibrating — keep still'); },
  recenter: () => {
    const axis = BLADE_AXIS[grip];
    const ok = currentQ() === phonePose.q ? phonePose.recenter(axis) : fusion.recenter(axis);
    motion.pos.set(0, 0, 0);
    motion.vel.set(0, 0, 0);
    // Webcam: wherever the marker is right now = the arm model's neutral hand spot.
    const camOk = ok && camHand.calibrate(tracker, arm.update(saberQ()), screenFacing());
    if (camOk) handEst.copy(arm.wrist);
    toast(!ok ? 'Point the top of the phone at the screen first'
      : tracker.running && !camOk ? 'Recentered (webcam can’t see the glow)'
      : camOk ? 'Recentered + webcam position set' : 'Recentered');
  },
  toggleCamera: async () => {
    if (tracker.running) { tracker.stop(); toast('Webcam off'); return; }
    try {
      await tracker.start();
      toast('Webcam on — turn on the glow on the phone, then Recenter');
    } catch (err) {
      toast(`Webcam error: ${err.message}`);
    }
  },
  toggleMode: () => {
    mode = mode === 'phone' ? 'fusion' : 'phone';
    toast(mode === 'phone' ? "Using the phone's own orientation" : 'Using raw gyro+accel fusion (drift test) — press R');
  },
  driftTest: () => { panel.startDriftTest(); toast('Drift test: keep still'); },
  toggleSim: () => {
    if (sim) { sim.stop(); sim = null; fusion.reset(); toast('Mouse sim off — using phone'); return; }
    fusion.reset();
    sim = new SimSource({ onSample: (s) => fusion.push(s) });
    sim.start();
    fusion.startCalibration();
    toast('Mouse sim on (fake bias + noise) — hold mouse still to calibrate');
  },
  togglePlay: () => {
    playing = !playing;
    hud.overlay.hidden = playing;
    ensureAudio();
  },
};

const panel = new Panel(document.getElementById('panel'), fusion, actions);

// Webcam tracking of the phone's glowing screen -> real hand position.
const tracker = new CameraTracker(panel.$('p-cam'));
const camHand = new CameraHand({ distance: 1.5 });
const handEst = new THREE.Vector3();   // fused hand position (camera + IMU prediction)
let camWeight = 0;                      // 0 = arm model, 1 = camera; blends when tracking comes and goes
panel.$('p-camdist').addEventListener('input', (e) => {
  camHand.distance = Number(e.target.value);
  panel.$('p-camdistv').textContent = `${camHand.distance.toFixed(1)} m`;
});

const optKeys = { b: 'useBias', a: 'accelCorrection', f: 'refineBias', l: 'yawLeak' };
addEventListener('keydown', (e) => {
  const k = e.key.toLowerCase();
  if (k === ' ') { e.preventDefault(); actions.togglePlay(); }
  else if (k === 'c') actions.calibrate();
  else if (k === 'r') actions.recenter();
  else if (k === 'd') actions.driftTest();
  else if (k === 'm') actions.toggleSim();
  else if (k === 'o') actions.toggleMode();
  else if (k === 'k') actions.toggleCamera();
  else if (k === 'g') setGrip(grip === 'top' ? 'screen' : 'top');
  else if (k === 'x') { axes.reset(); toast('Re-detecting gyro axes — tilt the phone around'); }
  else if (k === 'h') { armView.setVisible(!armView.visible); toast(`Arm ${armView.visible ? 'shown' : 'hidden'}`); }
  else if (optKeys[k]) {
    fusion.opts[optKeys[k]] = !fusion.opts[optKeys[k]];
    panel.syncCheckboxes();
    toast(`${optKeys[k]}: ${fusion.opts[optKeys[k]] ? 'on' : 'off'}`);
  }
});
hud.overlay.addEventListener('click', () => actions.togglePlay());

// ---- loop ---------------------------------------------------------------------

const timer = new THREE.Timer();
function frame(time) {
  timer.update(time);
  const dt = Math.min(timer.getDelta(), 0.05);

  const q = saberQ();
  const hand = arm.update(q);
  if (!sim) hand.add(motion.pos); // short-term movement from the phone's linear acceleration

  // Webcam position: predict with the IMU's velocity, correct toward the camera.
  const camPos = camHand.update(tracker, screenFacing());
  if (camPos) {
    if (camWeight === 0) handEst.copy(camPos);
    handEst.addScaledVector(motion.vel, dt).lerp(camPos, 0.35);
    camWeight = Math.min(1, camWeight + dt / 0.2);
  } else {
    camWeight = Math.max(0, camWeight - dt / 0.4);
  }
  if (camWeight > 0) hand.lerp(handEst, camWeight);

  saber.setPose(hand, q);
  armView.update(arm);
  notes.update(dt, playing, dt);

  hud.score.textContent = stats.score;
  hud.combo.textContent = stats.combo > 1 ? `${stats.combo}× combo` : '';
  hud.acc.textContent = stats.total ? `${Math.round((stats.hits / stats.total) * 100)} %` : '';

  const usingPhonePose = currentQ() === phonePose.q;
  const source = sim ? 'mouse sim'
    : phone.receiving ? (usingPhonePose ? "phone (own orientation)" : 'phone (raw fusion)')
    : phone.connected ? 'waiting for phone…' : 'relay offline';
  hud.msg.textContent = !sim && !phone.receiving
    ? `On your phone (same Wi-Fi) open ${controllerUrl} — press M for mouse sim`
    : usingPhonePose ? 'Point the top of the phone at the screen and press Recenter · O = raw fusion mode'
    : !fusion.calibrated ? 'Calibrating — put the phone down and keep it still'
    : !sim && !axes.locked ? `Detecting gyro axes — slowly tilt the phone in every direction (${Math.round(axes.progress * 100)} %)`
    : '';
  const axesLabel = sim ? 'sim' : axes.locked ? axes.describe() : `detecting ${Math.round(axes.progress * 100)} %`;
  const camLabel = !tracker.running ? 'off'
    : !tracker.tracking ? `searching… (${tracker.fps.toFixed(0)} fps)`
    : !camHand.ref ? 'sees glow — press Recenter'
    : `tracking (${tracker.fps.toFixed(0)} fps)`;
  panel.update(source, axesLabel, camLabel);

  composer.render();
  requestAnimationFrame(frame);
}
frame();

// ---- small helpers --------------------------------------------------------------

let toastTimer;
function toast(text) {
  hud.toast.textContent = text;
  hud.toast.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => hud.toast.classList.remove('show'), 1400);
}

let audio;
function ensureAudio() {
  audio ??= new AudioContext();
  if (audio.state === 'suspended') audio.resume();
}
function beep(freq, dur) {
  if (!audio) return;
  const o = audio.createOscillator(), g = audio.createGain();
  o.type = 'triangle';
  o.frequency.value = freq;
  g.gain.setValueAtTime(0.15, audio.currentTime);
  g.gain.exponentialRampToValueAtTime(0.001, audio.currentTime + dur);
  o.connect(g).connect(audio.destination);
  o.start();
  o.stop(audio.currentTime + dur);
}
