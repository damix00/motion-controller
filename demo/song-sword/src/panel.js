// Debug / drift-test panel on the right side of the game screen.

import * as THREE from 'three';

const CHART_SECONDS = 60;
export const DRIFT_TEST_SECONDS = 30;

export class Panel {
  constructor(root, fusion, actions) {
    this.fusion = fusion;
    root.innerHTML = `
      <h2>Sensor / drift</h2>
      <div class="row"><span>Source</span><b id="p-src">–</b></div>
      <div class="row"><span>Rate</span><b id="p-hz">–</b></div>
      <div class="row"><span>Calibration</span><b id="p-cal">–</b></div>
      <div class="bar"><div id="p-calbar"></div></div>
      <div class="small" id="p-calmsg"></div>
      <div class="row"><span>Gyro axes <kbd>X</kbd></span><b id="p-axes">–</b></div>

      <h3>Webcam position tracking</h3>
      <canvas class="cam" id="p-cam" width="280" height="210" title="Click the phone's glow to pick its color"></canvas>
      <div class="row"><span>Status</span><b id="p-camstat">off</b></div>
      <div class="row"><span>Distance at recenter</span><b id="p-camdistv">1.5 m</b></div>
      <input type="range" id="p-camdist" min="0.5" max="3" step="0.1" value="1.5" style="width:100%">
      <div class="buttons"><button data-act="toggleCamera">Webcam <kbd>K</kbd></button></div>

      <h3>Raw (bias removed)</h3>
      <div class="row"><span>Gyro °/s</span><code id="p-gyro">–</code></div>
      <div class="row"><span>Accel g</span><code id="p-acc">–</code></div>
      <div class="row"><span>|accel|</span><code id="p-amag">–</code></div>
      <div class="row"><span>Bias °/s</span><code id="p-bias">–</code></div>
      <div class="row"><span>Still</span><b id="p-still">–</b></div>

      <h3>Yaw (rotation about vertical)</h3>
      <div class="row"><span>Yaw</span><code id="p-yaw">–</code></div>
      <div class="row"><span>Yaw rate</span><code id="p-yawrate">–</code></div>
      <canvas id="p-chart" width="280" height="90"></canvas>

      <h3>Filter</h3>
      <label><input type="checkbox" data-opt="useBias"> Subtract gyro bias <kbd>B</kbd></label>
      <label><input type="checkbox" data-opt="accelCorrection"> Accel tilt correction <kbd>A</kbd></label>
      <label><input type="checkbox" data-opt="refineBias"> Refine bias when still <kbd>F</kbd></label>
      <label><input type="checkbox" data-opt="yawLeak"> Yaw leak to center <kbd>L</kbd></label>

      <div class="buttons">
        <button data-act="calibrate">Calibrate <kbd>C</kbd></button>
        <button data-act="recenter">Recenter <kbd>R</kbd></button>
        <button data-act="driftTest">Drift test <kbd>D</kbd></button>
        <button data-act="toggleSim">Mouse sim <kbd>M</kbd></button>
      </div>
      <div id="p-drift" class="small"></div>
    `;
    this.$ = (id) => root.querySelector('#' + id);

    for (const cb of root.querySelectorAll('input[data-opt]')) {
      cb.checked = fusion.opts[cb.dataset.opt];
      cb.addEventListener('change', () => (fusion.opts[cb.dataset.opt] = cb.checked));
    }
    for (const btn of root.querySelectorAll('button[data-act]')) {
      btn.addEventListener('click', () => { actions[btn.dataset.act](); btn.blur(); });
    }
    this._checkboxes = root.querySelectorAll('input[data-opt]');

    this.chart = this.$('p-chart').getContext('2d');
    this.history = []; // [t, yaw]
    this.drift = null;
  }

  syncCheckboxes() {
    for (const cb of this._checkboxes) cb.checked = this.fusion.opts[cb.dataset.opt];
  }

  startDriftTest() {
    const f = this.fusion;
    this.drift = { t0: performance.now() / 1000, yaw0: f.yaw, up0: f.upInDevice(), result: null };
  }

  update(sourceLabel, axesLabel, camLabel) {
    const f = this.fusion;
    const now = performance.now() / 1000;
    const v3 = (v, d = 2) => `${v.x.toFixed(d).padStart(7)} ${v.y.toFixed(d).padStart(7)} ${v.z.toFixed(d).padStart(7)}`;

    this.$('p-src').textContent = sourceLabel;
    this.$('p-axes').textContent = axesLabel;
    this.$('p-camstat').textContent = camLabel;
    this.$('p-hz').textContent = f.rate ? `${f.rate.toFixed(0)} Hz` : '–';
    const c = f.calib;
    this.$('p-cal').textContent = c.state === 'done' ? 'done' : c.state === 'idle' ? (f.calibrated ? 'done' : 'not calibrated') : `${Math.round(c.progress * 100)} %`;
    this.$('p-calbar').style.width = `${(c.state === 'idle' && !f.calibrated ? 0 : c.state === 'done' ? 1 : c.progress) * 100}%`;
    this.$('p-calmsg').textContent = c.message;

    this.$('p-gyro').textContent = v3(f.gyro);
    this.$('p-acc').textContent = v3(f.accel, 3);
    this.$('p-amag').textContent = f.accel.length().toFixed(3);
    this.$('p-bias').textContent = v3(f.bias, 3);
    this.$('p-still').textContent = f.still ? 'yes' : 'no';
    this.$('p-yaw').textContent = `${f.yaw.toFixed(2)}°`;
    this.$('p-yawrate').textContent = `${f.yawRate.toFixed(3)} °/s  (${(f.yawRate * 60).toFixed(1)} °/min)`;

    this.history.push([now, f.yaw]);
    while (this.history.length && now - this.history[0][0] > CHART_SECONDS) this.history.shift();
    this._drawChart(now);

    // Drift test
    const d = this.drift;
    const el = this.$('p-drift');
    if (d && !d.result) {
      const elapsed = now - d.t0;
      const yaw = f.yaw - d.yaw0;
      const tilt = THREE.MathUtils.radToDeg(d.up0.angleTo(f.upInDevice()));
      if (elapsed >= DRIFT_TEST_SECONDS) {
        d.result = { yaw, tilt, perMin: (yaw / elapsed) * 60 };
      } else {
        el.innerHTML = `Drift test — keep still… ${Math.ceil(DRIFT_TEST_SECONDS - elapsed)} s<br>yaw Δ ${yaw.toFixed(2)}° · tilt Δ ${tilt.toFixed(2)}°`;
      }
    }
    if (d?.result) {
      const r = d.result;
      el.innerHTML = `<b>Drift over ${DRIFT_TEST_SECONDS} s:</b> yaw ${r.yaw.toFixed(2)}° (${r.perMin.toFixed(1)} °/min) · tilt ${r.tilt.toFixed(2)}°`;
    }
  }

  _drawChart(now) {
    const g = this.chart, W = g.canvas.width, H = g.canvas.height;
    g.clearRect(0, 0, W, H);
    g.fillStyle = 'rgba(255,255,255,0.04)';
    g.fillRect(0, 0, W, H);
    if (this.history.length < 2) return;

    let min = Infinity, max = -Infinity;
    for (const [, y] of this.history) { min = Math.min(min, y); max = Math.max(max, y); }
    const span = Math.max(max - min, 2); // at least ±1°
    const mid = (max + min) / 2;
    const yOf = (v) => H / 2 - ((v - mid) / span) * (H - 16);

    g.strokeStyle = '#35d0ff';
    g.lineWidth = 1.5;
    g.beginPath();
    this.history.forEach(([t, v], i) => {
      const x = W - ((now - t) / CHART_SECONDS) * W;
      i ? g.lineTo(x, yOf(v)) : g.moveTo(x, yOf(v));
    });
    g.stroke();

    g.fillStyle = 'rgba(255,255,255,0.55)';
    g.font = '10px ui-monospace, monospace';
    g.fillText(`${(mid + span / 2).toFixed(1)}°`, 4, 11);
    g.fillText(`${(mid - span / 2).toFixed(1)}°`, 4, H - 4);
    g.fillText(`${CHART_SECONDS}s`, W - 24, H - 4);
  }
}
