// Webcam tracking of a glowing colored marker (the phone screen showing a solid
// color) — the PlayStation Move idea. Gives the hand's POSITION, which the IMU
// can't. Orientation still comes from the phone's sensors.
//
// Per frame: downscale the webcam image, keep pixels whose hue is close to the
// marker color (and that are saturated + bright), and take their centroid and
// area. Centroid -> left/right/up/down, area -> distance (area ∝ 1/distance²).

import * as THREE from 'three';

const W = 320, H = 240;
const DEG = Math.PI / 180;

export class CameraTracker {
  constructor(previewCanvas) {
    this.preview = previewCanvas;
    this.pctx = previewCanvas.getContext('2d');
    this.work = document.createElement('canvas');
    this.work.width = W;
    this.work.height = H;
    this.wctx = this.work.getContext('2d', { willReadFrequently: true });
    this.video = document.createElement('video');
    this.video.playsInline = true;
    this.video.muted = true;

    this.running = false;
    this.hue = 300;        // target hue (magenta); click the preview to pick another
    this.hueTol = 22;      // degrees
    this.minSat = 0.35;
    this.minVal = 0.35;

    // Latest detection, in normalized image coords (0..1), area as a fraction of the frame.
    this.found = false;
    this.u = 0.5; this.v = 0.5; this.area = 0;
    this.lastFoundAt = 0;
    this.fps = 0;
    this._lastFrameAt = 0;

    previewCanvas.addEventListener('click', (e) => this._pickColor(e));
  }

  async start() {
    const stream = await navigator.mediaDevices.getUserMedia({
      video: { width: { ideal: 640 }, height: { ideal: 480 }, frameRate: { ideal: 60 } },
      audio: false,
    });
    this.stream = stream;
    // A bright screen tends to blow out to white. Lower exposure where the browser allows it.
    const track = stream.getVideoTracks()[0];
    const caps = track.getCapabilities?.() ?? {};
    if (caps.exposureMode?.includes('manual') && caps.exposureTime) {
      const t = caps.exposureTime.min + (caps.exposureTime.max - caps.exposureTime.min) * 0.1;
      track.applyConstraints({ advanced: [{ exposureMode: 'manual', exposureTime: t }] }).catch(() => {});
    }
    this.video.srcObject = stream;
    await this.video.play();
    this.running = true;
    const loop = () => {
      if (!this.running) return;
      this._process();
      this.video.requestVideoFrameCallback ? this.video.requestVideoFrameCallback(loop) : requestAnimationFrame(loop);
    };
    loop();
  }

  stop() {
    this.running = false;
    this.stream?.getTracks().forEach((t) => t.stop());
    this.found = false;
  }

  get aspect() {
    return this.video.videoWidth && this.video.videoHeight ? this.video.videoWidth / this.video.videoHeight : 4 / 3;
  }

  get tracking() {
    return this.found && performance.now() - this.lastFoundAt < 250;
  }

  _process() {
    const now = performance.now();
    if (this._lastFrameAt) this.fps = this.fps * 0.9 + (1000 / (now - this._lastFrameAt)) * 0.1;
    this._lastFrameAt = now;

    this.wctx.drawImage(this.video, 0, 0, W, H);
    const img = this.wctx.getImageData(0, 0, W, H);
    const d = img.data;

    // Search near the last position first (faster, ignores look-alike colors elsewhere).
    const roi = this.found ? Math.max(40, Math.sqrt(this.area * W * H) * 2.5) : Infinity;
    const cx0 = this.u * W, cy0 = this.v * H;

    let n = 0, sx = 0, sy = 0;
    for (let y = 0; y < H; y++) {
      if (Math.abs(y - cy0) > roi) continue;
      for (let x = 0; x < W; x++) {
        if (Math.abs(x - cx0) > roi) continue;
        const i = (y * W + x) * 4;
        if (this._match(d[i], d[i + 1], d[i + 2])) {
          n++; sx += x; sy += y;
          d[i] = 0; d[i + 1] = 255; d[i + 2] = 120; // tint matches for the preview
        }
      }
    }

    const minPixels = 12;
    if (n >= minPixels) {
      this.found = true;
      this.lastFoundAt = now;
      this.u = sx / n / W;
      this.v = sy / n / H;
      this.area = n / (W * H);
    } else if (roi !== Infinity) {
      this.found = false; // lost it; next frame searches the whole image
    }

    this._drawPreview(img);
  }

  _match(r, g, b) {
    const max = Math.max(r, g, b), min = Math.min(r, g, b);
    if (max < this.minVal * 255) return false;
    const c = max - min;
    if (c < this.minSat * max) return false;
    let h;
    if (max === r) h = ((g - b) / c) % 6;
    else if (max === g) h = (b - r) / c + 2;
    else h = (r - g) / c + 4;
    h *= 60;
    if (h < 0) h += 360;
    const dh = Math.abs(h - this.hue);
    return Math.min(dh, 360 - dh) <= this.hueTol;
  }

  _drawPreview(img) {
    const p = this.pctx, pw = this.preview.width, ph = this.preview.height;
    this.wctx.putImageData(img, 0, 0);
    p.save();
    // Mirror so it behaves like a mirror (move right -> dot moves right).
    p.translate(pw, 0);
    p.scale(-1, 1);
    p.drawImage(this.work, 0, 0, pw, ph);
    p.restore();
    if (this.tracking) {
      const x = (1 - this.u) * pw, y = this.v * ph, r = Math.max(6, Math.sqrt(this.area) * pw * 0.6);
      p.strokeStyle = '#ffffff';
      p.lineWidth = 2;
      p.beginPath();
      p.arc(x, y, r, 0, Math.PI * 2);
      p.stroke();
    }
    p.fillStyle = `hsl(${this.hue} 100% 50%)`;
    p.fillRect(pw - 16, 6, 10, 10);
  }

  // Click the phone in the preview to use its exact color.
  _pickColor(e) {
    const rect = this.preview.getBoundingClientRect();
    const u = 1 - (e.clientX - rect.left) / rect.width; // preview is mirrored
    const v = (e.clientY - rect.top) / rect.height;
    this.wctx.drawImage(this.video, 0, 0, W, H);
    const x0 = Math.round(u * W), y0 = Math.round(v * H);
    const d = this.wctx.getImageData(Math.max(0, x0 - 3), Math.max(0, y0 - 3), 7, 7).data;
    let r = 0, g = 0, b = 0;
    for (let i = 0; i < d.length; i += 4) { r += d[i]; g += d[i + 1]; b += d[i + 2]; }
    const c = new THREE.Color(r / 255 / 49, g / 255 / 49, b / 255 / 49);
    const hsl = {};
    c.getHSL(hsl);
    if (hsl.s < 0.15) return; // clicked something grey/white: ignore
    this.hue = hsl.h * 360;
    this.found = false;
  }
}

const clampFacing = (f) => Math.max(0.3, Math.min(1, f));

// Converts marker image position into a world-space hand position.
// Recenter stores where the marker was while the hand was in its neutral spot.
export class CameraHand {
  constructor({ hfov = 65, distance = 1.5 } = {}) {
    this.hfov = hfov;          // webcam horizontal field of view (deg), typical laptop cams 60–75
    this.distance = distance;  // phone-to-webcam distance at recenter (m)
    this.ref = null;           // { u, v, area, hand: Vector3 }
    this.pos = new THREE.Vector3();
  }

  // facing: cos of the angle between the phone screen and the direction to the
  // webcam (1 = screen faces the webcam). A tilted screen looks smaller, which
  // would read as "farther away", so the area is corrected by it.
  calibrate(tracker, neutralHand, facing = 1) {
    if (!tracker.tracking) return false;
    this.ref = { u: tracker.u, v: tracker.v, area: tracker.area / clampFacing(facing), hand: neutralHand.clone() };
    return true;
  }

  // World position of the hand, or null if not tracked / not calibrated.
  update(tracker, facing = 1) {
    if (!this.ref || !tracker.tracking) return null;
    const r = this.ref;
    const area = tracker.area / clampFacing(facing);
    const dist = this.distance * Math.sqrt(r.area / area); // bigger blob = closer
    const tanX = Math.tan((this.hfov * DEG) / 2);
    const tanY = tanX / tracker.aspect;
    // Camera faces the player: the player's right shows up on the image's LEFT,
    // and image v grows downward.
    const dx = -((tracker.u - 0.5) * 2 * tanX * dist - (r.u - 0.5) * 2 * tanX * this.distance);
    const dy = -((tracker.v - 0.5) * 2 * tanY * dist - (r.v - 0.5) * 2 * tanY * this.distance);
    // The webcam sits at the screen: getting closer to it = moving forward (-Z) in the game.
    const dz = this.distance - dist;
    this.pos.set(r.hand.x + dx, r.hand.y + dy, r.hand.z - dz);
    return this.pos;
  }
}
