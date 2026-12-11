// Phone side: read the raw motion sensors and forward them to the game over the
// WebSocket relay. All processing (calibration, fusion) happens on the PC, the
// same way it will with the ESP32 controller.

const $ = (id) => document.getElementById(id);
let ws;
let orient = null;    // [alpha, beta, gamma] from the phone's own sensor fusion (deviceorientation)
let samples = 0;
let lastRawUpdate = 0;

function connect() {
  ws = new WebSocket(`wss://${location.host}/relay`);
  ws.onopen = () => setLink(true, 'Connected to game');
  ws.onclose = () => {
    setLink(false, 'Disconnected — retrying…');
    setTimeout(connect, 1000);
  };
  ws.onmessage = (ev) => {
    let m;
    try { m = JSON.parse(ev.data); } catch { return; }
    if (m.type === 'status') showCalib(m);
  };
}

function setLink(ok, text) {
  $('c-link').classList.toggle('ok', ok);
  $('c-status').textContent = text;
}

function send(msg) {
  if (ws?.readyState === 1) ws.send(JSON.stringify(msg));
}

function showCalib(m) {
  const c = m.calib;
  const measuring = c.state === 'waiting' || c.state === 'measuring';
  $('c-calstate').textContent = measuring ? `${Math.round(c.progress * 100)} %` : m.calibrated ? `done · ${m.hz} Hz` : 'waiting for data';
  $('c-calbar').style.width = `${(measuring ? c.progress : m.calibrated ? 1 : 0) * 100}%`;
  if (c.message) $('c-calmsg').textContent = c.message;
}

function onMotion(e) {
  const r = e.rotationRate, a = e.accelerationIncludingGravity;
  if (!r || !a || r.alpha === null) return;
  samples++;
  // Raw [alpha, beta, gamma]: browsers disagree on which device axis each one is,
  // so the game figures out the mapping itself (src/axes.js).
  const la = e.acceleration; // gravity removed by the phone (may be null)
  send({
    type: 'imu', t: e.timeStamp,
    r: [r.alpha, r.beta, r.gamma],
    a: [a.x, a.y, a.z],
    la: la && la.x !== null ? [la.x, la.y, la.z] : null,
    o: orient,
  });

  if (e.timeStamp - lastRawUpdate > 200) {
    lastRawUpdate = e.timeStamp;
    $('c-raw').textContent =
      `rotation α β γ ${[r.alpha, r.beta, r.gamma].map((v) => v.toFixed(1)).join(' ')} · ` +
      `accel ${[a.x, a.y, a.z].map((v) => v.toFixed(2)).join(' ')} m/s²`;
  }
}

function onOrientation(e) {
  if (e.beta !== null) orient = [e.alpha ?? 0, e.beta, e.gamma];
}

async function start() {
  if (!window.isSecureContext) {
    $('c-calmsg').textContent = 'This page must be opened over https:// for the sensors to work.';
    return;
  }
  try {
    // iOS needs an explicit permission prompt, triggered by a tap.
    if (typeof DeviceMotionEvent?.requestPermission === 'function') {
      if ((await DeviceMotionEvent.requestPermission()) !== 'granted') throw new Error('Motion permission denied');
    }
    if (typeof DeviceOrientationEvent?.requestPermission === 'function') {
      await DeviceOrientationEvent.requestPermission().catch(() => {});
    }
  } catch (err) {
    $('c-calmsg').textContent = err.message;
    return;
  }

  addEventListener('devicemotion', onMotion);
  addEventListener('deviceorientation', onOrientation);
  navigator.wakeLock?.request('screen').catch(() => {});

  $('c-start').hidden = true;
  $('c-recenter').disabled = false;
  $('c-calibrate').disabled = false;
  $('c-marker').disabled = false;

  setTimeout(() => {
    if (!samples) $('c-calmsg').textContent = 'No sensor data — this browser/device may not expose a gyroscope.';
  }, 2000);
}

$('c-start').addEventListener('click', start);
$('c-recenter').addEventListener('click', () => {
  send({ type: 'cmd', cmd: 'recenter' });
  navigator.vibrate?.(30);
});
$('c-calibrate').addEventListener('click', () => send({ type: 'cmd', cmd: 'calibrate' }));

// ---- glow marker: the whole screen becomes one bright color for the webcam ----
let markerHue = 300;
for (const sw of document.querySelectorAll('.swatch')) {
  sw.classList.toggle('active', Number(sw.dataset.hue) === markerHue);
  sw.addEventListener('click', () => {
    markerHue = Number(sw.dataset.hue);
    for (const s of document.querySelectorAll('.swatch')) s.classList.toggle('active', s === sw);
  });
}

function setGlow(on) {
  $('c-glow').hidden = !on;
  $('c-glow').style.background = `hsl(${markerHue} 100% 50%)`;
  send({ type: 'marker', on, hue: markerHue });
}
$('c-marker').addEventListener('click', () => setGlow(true));
$('c-glow').addEventListener('click', (e) => {
  if (e.target.id === 'c-glow-exit') return setGlow(false);
  send({ type: 'cmd', cmd: 'recenter' });
  navigator.vibrate?.(30);
});
// Re-announce the marker periodically so a reloaded game page picks it up.
setInterval(() => { if (!$('c-glow').hidden) send({ type: 'marker', on: true, hue: markerHue }); }, 2000);

connect();
