import { Euler, Matrix3, Matrix4, Quaternion, Vector3 } from "three";

// AR View 2 sees the sticker only through the camera, so on its own the dish
// jitters with every noisy measurement and vanishes when the sticker leaves the
// frame. PoseFusion adds the phone's gyroscope, the way Google AR does: the
// sticker's pose is kept in a gravity-aligned frame that does not turn with the
// phone. Turning the phone is then followed exactly by the gyroscope, noise from
// tracking is filtered where the sticker is (nearly) still, and when the
// sticker is out of view the dish stays where it was on the table.

const DEG = Math.PI / 180;
const zee = new Vector3(0, 0, 1);
// The back camera looks out of the back of the phone, not out of the top.
const toCamera = new Quaternion(-Math.sqrt(0.5), 0, 0, Math.sqrt(0.5));
const euler = new Euler();
const screenTurn = new Quaternion();

/** Back-camera orientation from a deviceorientation event, in a gravity-aligned frame. */
export function cameraQuaternion(
  alpha,
  beta,
  gamma,
  screenAngle = 0,
  out = new Quaternion(),
) {
  euler.set(beta * DEG, alpha * DEG, -gamma * DEG, "YXZ");
  return out
    .setFromEuler(euler)
    .multiply(toCamera)
    .multiply(screenTurn.setFromAxisAngle(zee, -screenAngle * DEG));
}

/** Recent camera orientations, so a camera frame can be paired with the orientation it was taken at. */
export class OrientationHistory {
  constructor(seconds = 1.2) {
    this.span = seconds * 1000;
    this.samples = [];
  }
  get size() {
    return this.samples.length;
  }
  get latest() {
    return this.samples[this.samples.length - 1] ?? null;
  }
  push(time, q) {
    const list = this.samples;
    const last = list[list.length - 1];
    // Keep quaternions on one hemisphere so interpolation takes the short way.
    const copy = q.clone();
    if (last && last.q.dot(copy) < 0) copy.set(-copy.x, -copy.y, -copy.z, -copy.w);
    if (last && time <= last.time) list[list.length - 1] = { time, q: copy };
    else list.push({ time, q: copy });
    while (list.length > 2 && list[0].time < time - this.span) list.shift();
  }
  /** Orientation at `time`, interpolated; the nearest sample outside the recorded span. */
  at(time, out = new Quaternion()) {
    const list = this.samples;
    if (!list.length) return null;
    if (time <= list[0].time) return out.copy(list[0].q);
    const last = list[list.length - 1];
    if (time >= last.time) return out.copy(last.q);
    let hi = list.length - 1;
    while (hi > 0 && list[hi - 1].time > time) hi--;
    const a = list[hi - 1],
      b = list[hi];
    return out.slerpQuaternions(a.q, b.q, (time - a.time) / (b.time - a.time));
  }
}

const smoothing = (dt, cutoff) => {
  const r = 2 * Math.PI * cutoff * dt;
  return r / (r + 1);
};

/** One Euro filter for a position: heavy smoothing when still, little lag when moving. */
class PositionFilter {
  constructor(minCutoff, beta, speedCutoff = 1.2) {
    Object.assign(this, { minCutoff, beta, speedCutoff });
    this.value = new Vector3();
    this.speed = new Vector3();
    this.step = new Vector3();
  }
  reset(value) {
    this.value.copy(value);
    this.speed.set(0, 0, 0);
  }
  filter(value, dt) {
    this.step.subVectors(value, this.value).divideScalar(dt);
    this.speed.lerp(this.step, smoothing(dt, this.speedCutoff));
    const cutoff = this.minCutoff + this.beta * this.speed.length();
    return this.value.lerp(value, smoothing(dt, cutoff));
  }
}

/** One Euro filter for a rotation. */
class RotationFilter {
  constructor(minCutoff, beta, speedCutoff = 1.2) {
    Object.assign(this, { minCutoff, beta, speedCutoff });
    this.value = new Quaternion();
    this.speed = 0;
  }
  reset(value) {
    this.value.copy(value);
    this.speed = 0;
  }
  filter(value, dt) {
    const turn = this.value.angleTo(value) / dt;
    this.speed += (turn - this.speed) * smoothing(dt, this.speedCutoff);
    const cutoff = this.minCutoff + this.beta * this.speed;
    return this.value.slerp(value, smoothing(dt, cutoff));
  }
}

const ease = (k) => 1 - (1 - k) ** 3;

export const TUNING = {
  // A measurement older than this means the sticker is out of view.
  trackedFor: 0.35,
  // Brief dropouts are common; only say the sticker is out of view after this.
  notice: 1,
  // Without a gyroscope the dish can only stay put while the phone is still.
  holdWithoutGyro: 0.6,
  // Moving from a held pose to a new sighting, so the dish never jumps.
  relock: 0.28,
};

/**
 * Fuses MindAR sticker poses (camera space) with the camera orientation.
 * `unitsPerMeter` converts MindAR's target pixels to metres for the filters.
 */
export class PoseFusion {
  constructor(unitsPerMeter = 1, tuning = TUNING) {
    this.unit = unitsPerMeter;
    this.tuning = tuning;
    // Metres and m/s; radians and rad/s.
    this.gyroPosition = new PositionFilter(0.9, 9);
    this.gyroRotation = new RotationFilter(0.7, 1.6);
    // Without a gyroscope the pose follows every turn of the phone, so it
    // must react faster.
    this.plainPosition = new PositionFilter(2.2, 14);
    this.plainRotation = new RotationFilter(2.2, 3);
    this.reset();
    this._p = new Vector3();
    this._q = new Quaternion();
    this._s = new Vector3();
    this._inv = new Quaternion();
  }
  reset() {
    this.has = false;
    this.gyro = false;
    this.lastSeen = -Infinity;
    this.lastArrived = -Infinity;
    this.position = new Vector3();
    this.rotation = new Quaternion();
    this.scale = new Vector3(1, 1, 1);
    this.from = null;
  }
  /** Where the dish is drawn now, in the gravity-aligned frame. */
  shown(now, p = new Vector3(), q = new Quaternion()) {
    p.copy(this.position);
    q.copy(this.rotation);
    if (this.from) {
      const k = (now - this.from.time) / this.tuning.relock;
      if (k >= 1) this.from = null;
      else {
        p.lerpVectors(this.from.position, this.position, ease(k));
        q.slerpQuaternions(this.from.rotation, this.rotation, ease(k));
      }
    }
    return { p, q };
  }
  /**
   * A fresh sticker pose. `orientation` is the camera orientation when the frame
   * was taken, or null without a gyroscope. Times are in seconds: `now` is when
   * the frame was taken, `arrived` when tracking finished with it.
   */
  measure(matrix, orientation, now, arrived = now) {
    const p = this._p,
      q = this._q;
    matrix.decompose(p, q, this._s);
    const gyro = !!orientation;
    if (gyro) {
      p.applyQuaternion(orientation);
      q.premultiply(orientation);
    }
    p.divideScalar(this.unit);
    const positions = gyro ? this.gyroPosition : this.plainPosition,
      rotations = gyro ? this.gyroRotation : this.plainRotation;
    const gap = now - this.lastSeen;
    if (!this.has || gyro !== this.gyro || gap > this.tuning.trackedFor) {
      // First sighting, or the sticker is back after being out of view.
      if (this.has && gyro === this.gyro) {
        const { p: fp, q: fq } = this.shown(now);
        this.from = { time: now, position: fp, rotation: fq };
      } else this.from = null;
      positions.reset(p);
      rotations.reset(q);
    } else {
      positions.filter(p, Math.max(gap, 1 / 120));
      rotations.filter(q, Math.max(gap, 1 / 120));
    }
    this.position.copy(positions.value);
    this.rotation.copy(rotations.value);
    this.scale.copy(this._s);
    this.has = true;
    this.gyro = gyro;
    this.lastSeen = now;
    this.lastArrived = arrived;
  }
  /** Forget the pose straight away, for example when the camera stops. */
  lose() {
    this.reset();
  }
  /**
   * Writes the sticker pose for the current camera orientation into `out`.
   * Returns "tracking", "holding" (sticker out of view, dish kept in place) or
   * "hidden".
   */
  pose(orientation, now, out) {
    if (!this.has) return "hidden";
    const unseen = now - this.lastSeen;
    if (
      !(this.gyro && orientation) &&
      unseen > this.tuning.holdWithoutGyro
    ) {
      this.reset();
      return "hidden";
    }
    // Finding the sticker again can take a while, so the note counts from
    // when the latest sighting arrived, not from when its frame was taken.
    const state =
      now - this.lastArrived <= this.tuning.notice ? "tracking" : "holding";
    const { p, q } = this.shown(now, this._p, this._q);
    p.multiplyScalar(this.unit);
    if (this.gyro && orientation) {
      this._inv.copy(orientation).invert();
      p.applyQuaternion(this._inv);
      q.premultiply(this._inv);
    }
    out.compose(p, q, this.scale);
    return state;
  }
}

/** Listens to the gyroscope; `ready` is false until the phone reports motion. */
export function watchOrientation(signal, history = new OrientationHistory()) {
  const q = new Quaternion();
  const state = { history, ready: false };
  const angle = () =>
    screen.orientation?.angle ?? (typeof window.orientation === "number" ? window.orientation : 0);
  const read = (e) => {
    if (e.alpha === null || e.beta === null || e.gamma === null) return;
    cameraQuaternion(e.alpha, e.beta, e.gamma, angle(), q);
    history.push(performance.now() / 1000, q);
    state.ready = history.size > 2;
  };
  window.addEventListener("deviceorientation", read, { signal });
  return state;
}

/** iPhone asks for motion access; it must be requested from a tap. */
export function askForMotion() {
  const ask = globalThis.DeviceOrientationEvent?.requestPermission;
  if (typeof ask !== "function") return Promise.resolve("granted");
  return ask.call(DeviceOrientationEvent).catch(() => "denied");
}


/**
 * MindAR tracks the sticker frame to frame, starting each search from the last
 * pose. When the phone turns quickly that guess is far off and tracking drops
 * back to the slow full search. This turns MindAR's last pose (a 3×4 matrix in
 * OpenCV camera axes: x right, y down, z forward) by the camera's own turn
 * since that frame, `turn` (three.js camera axes), so the search starts where
 * the sticker now is.
 */
export function predictTransform(transform, turn) {
  const m = new Matrix3().setFromMatrix4(new Matrix4().makeRotationFromQuaternion(turn)).elements;
  // Column-major three.js elements → row r, column c; flip y and z axes.
  const flip = [1, -1, -1];
  const d = (r, c) => m[c * 3 + r] * flip[r] * flip[c];
  return [0, 1, 2].map((r) =>
    [0, 1, 2, 3].map(
      (c) =>
        d(r, 0) * transform[0][c] +
        d(r, 1) * transform[1][c] +
        d(r, 2) * transform[2][c],
    ),
  );
}

/** How far the camera turned from `before` to `after`, in the camera's own axes. */
export function cameraTurn(before, after, out = new Quaternion()) {
  return out.copy(after).invert().multiply(before);
}
