# Song Sword (demo)

Beat-saber style test game (three.js) for checking gyro/accelerometer drift,
using a phone as the controller before the ESP32 hardware is ready.

The phone only sends **raw** gyro + accelerometer data. Calibration and sensor
fusion run in the game (`src/fusion.js`), the same way they will for the MPU6050,
so the drift you see is the drift the real controller will have.

## Run

```sh
npm install
npm run dev
```

1. Open `https://localhost:5173` on the computer. Accept the self-signed certificate warning.
2. On the phone (same Wi-Fi), open the `https://<computer-ip>:5173/controller.html` address the game shows.
   Accept the certificate warning, then tap **Start sensors**. Phones only expose motion sensors over HTTPS.
3. Put the phone down. It calibrates after 3 s of stillness, and starts over if it moves.
4. Pick it up and slowly tilt it in every direction for a few seconds. Browsers disagree on which
   rotation value is which axis, so the game works it out from the accelerometer (`src/axes.js`).
   It only does this once per phone; press **X** to redo it.
5. Hold it like a hilt (the top of the phone is the blade), point it at the screen, and tap **Recenter**.

No phone? Press **M** in the game for a mouse simulation that has a fake gyro bias and noise.

## Keys

| Key | Action |
|---|---|
| Space | start / pause |
| C | calibrate (keep still 3 s) |
| R | recenter (point at screen) |
| D | 30 s drift test, reports yaw and tilt drift |
| B / A / F / L | toggle bias subtraction / accel tilt correction / bias refinement / yaw leak |
| M | mouse simulation on/off |
| H | show / hide the virtual arm |
| X | re-detect the phone's gyro axes (raw fusion mode) |
| K | webcam tracking on/off |
| G | switch grip: blade out of the top / out of the screen |
| O | switch between the phone's own orientation (default) and raw gyro+accel fusion |

## Two orientation modes

- **Phone (default):** uses the phone's built-in sensor fusion (`deviceorientation`) with the same
  conversion as three.js' old `DeviceOrientationControls`. Google's Lightsaber Escape and other
  phone-saber projects work this way. Reliable, but it also uses the magnetometer, so it hides drift.
- **Raw fusion (O):** integrates the raw gyro and corrects tilt with the accelerometer
  (`src/fusion.js`), exactly what the ESP32 will do. Needs calibration and axis detection. Use it to study drift.

## Webcam position tracking (glow marker)

This is the PlayStation Move idea, with the phone screen as the glowing ball (`src/tracker.js`).

1. On the phone, pick a color and tap **Glow on**. The screen turns solid magenta, cyan or green.
   Turn the phone's brightness all the way up.
2. The game starts the webcam automatically (or press **K**) and switches to the **glow grip**.
   Hold the phone with the **screen facing the monitor**: the blade comes out of the screen.
3. Check the panel's webcam preview. The glow should be circled. If it isn't, click on the glow
   in the preview to pick its exact color.
4. Hold it in front of you and **tap the glow** to recenter. That spot becomes the neutral hand position.
5. Set **Distance at recenter** to roughly how far the phone is from the webcam. This scales the movement.

The position comes from the blob's center (left/right/up/down) and its size (distance). The size is
corrected for screen tilt using the phone's orientation. Between camera frames, the phone's
acceleration predicts the movement. When the glow is lost, the hand falls back to the arm model.

Limits: the screen is only visible from the front (roughly ±60°), unlike PS Move's sphere. A bright
screen can overexpose the webcam to white, so lower the phone brightness if it isn't detected.
Avoid other objects of the same color in view.

In both modes, short hand movements come from the phone's linear acceleration (`src/phonepose.js`).
The hand then eases back to the arm-model position, because integrated acceleration drifts.

Turn **B** off to see raw gyro drift, and **A** off to see tilt drift.

## Files

- `src/fusion.js`: calibration, quaternion integration, accel tilt correction, recenter, yaw leak
- `src/arm.js`: arm model that turns orientation into a hand position (an IMU can't measure position)
- `src/sources.js`: phone (WebSocket) and mouse-sim inputs. An ESP32 source would go here.
- `src/controller.js`: phone page, which forwards `devicemotion` data
- `vite.config.js`: HTTPS dev server and the WebSocket relay (`/relay`)
