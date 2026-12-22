import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { Euler, Matrix4, Quaternion, Vector3 } from "three";
import {
  PoseFusion,
  OrientationHistory,
  cameraQuaternion,
} from "../src/services/poseFusion.js";

// MindAR units: the 100 mm sticker is 1000 target pixels wide.
const UNIT = 1000 / 0.1;
const sticker = new Matrix4().compose(
  new Vector3(0.05, -0.32, -0.12).multiplyScalar(UNIT),
  new Quaternion().setFromEuler(new Euler(-Math.PI / 2, 0, 0.4)),
  new Vector3(1, 1, 1),
);

// Phone orientation over time: looking down at the table, turning and tilting.
const phone = (t) =>
  new Quaternion().setFromEuler(
    new Euler(-0.9 + 0.25 * Math.sin(t * 1.7), 1.4 * t, 0.1 * Math.sin(t * 3), "YXZ"),
  );

function seenFrom(q, world = sticker) {
  return world.clone().premultiply(new Matrix4().makeRotationFromQuaternion(q.clone().invert()));
}

let seed = 7;
const noise = () => {
  seed = (seed * 16807) % 2147483647;
  return seed / 2147483647 - 0.5;
};
function jitter(m, mm = 4, deg = 1.2) {
  const p = new Vector3(),
    q = new Quaternion(),
    s = new Vector3();
  m.decompose(p, q, s);
  p.add(new Vector3(noise(), noise(), noise() * 3).multiplyScalar((mm / 1000) * UNIT));
  q.multiply(
    new Quaternion().setFromEuler(
      new Euler(noise() * deg * 0.035, noise() * deg * 0.035, noise() * deg * 0.035),
    ),
  );
  return new Matrix4().compose(p, q, s);
}

function error(a, b) {
  const pa = new Vector3(),
    pb = new Vector3(),
    qa = new Quaternion(),
    qb = new Quaternion(),
    s = new Vector3();
  a.decompose(pa, qa, s);
  b.decompose(pb, qb, s);
  return { mm: (pa.distanceTo(pb) / UNIT) * 1000, deg: (qa.angleTo(qb) * 180) / Math.PI };
}

test("the back camera looks down when the phone lies flat and ahead when upright", () => {
  const ahead = new Vector3(0, 0, -1);
  const flat = ahead.clone().applyQuaternion(cameraQuaternion(0, 0, 0, 0));
  assert(flat.distanceTo(new Vector3(0, -1, 0)) < 1e-6);
  const upright = ahead.clone().applyQuaternion(cameraQuaternion(0, 90, 0, 0));
  assert(upright.distanceTo(new Vector3(0, 0, -1)) < 1e-6);
  // Turning the screen sideways keeps the camera direction, only rolls the picture.
  const landscape = ahead.clone().applyQuaternion(cameraQuaternion(0, 0, 0, 90));
  assert(landscape.distanceTo(new Vector3(0, -1, 0)) < 1e-6);
});

test("orientation history interpolates between gyroscope samples", () => {
  const h = new OrientationHistory();
  h.push(1, new Quaternion());
  h.push(2, new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), 1));
  const mid = h.at(1.5);
  assert(Math.abs(mid.angleTo(new Quaternion()) - 0.5) < 1e-6);
  assert.equal(h.at(0).angleTo(new Quaternion()), 0);
  assert(Math.abs(h.at(9).angleTo(new Quaternion()) - 1) < 1e-6);
});

test("with the gyroscope the dish stays on the sticker while the phone turns, with less jitter", () => {
  const fusion = new PoseFusion(UNIT);
  const out = new Matrix4();
  let raw = 0,
    fused = 0,
    n = 0;
  for (let frame = 0; frame < 120; frame++) {
    const t = frame / 30;
    const measuredAt = phone(t);
    fusion.measure(jitter(seenFrom(measuredAt)), measuredAt, t);
    // Render twice per camera frame, as the screen runs at 60 Hz.
    for (const dt of [0.004, 0.02]) {
      const q = phone(t + dt);
      assert.equal(fusion.pose(q, t + dt, out), "tracking");
      if (frame > 30) {
        fused += error(out, seenFrom(q)).mm;
        raw += error(jitter(seenFrom(q)), seenFrom(q)).mm;
        n++;
      }
    }
  }
  assert(fused / n < 2.5, `fused error ${(fused / n).toFixed(2)} mm`);
  assert(fused < raw * 0.6, "fusion should remove most of the tracking jitter");
});

test("when the sticker leaves the view the dish is held in place by the gyroscope", () => {
  const fusion = new PoseFusion(UNIT);
  const out = new Matrix4();
  for (let frame = 0; frame < 30; frame++) {
    const t = frame / 30;
    fusion.measure(seenFrom(phone(t)), phone(t), t);
  }
  // Keep turning for 8 seconds with no sightings at all.
  for (let t = 2; t < 9; t += 0.25) {
    const q = phone(t);
    assert.equal(fusion.pose(q, t, out), "holding");
    const e = error(out, seenFrom(q));
    assert(e.mm < 1 && e.deg < 0.2, `held pose drifted ${e.mm.toFixed(2)} mm`);
  }
});

test("seeing the sticker again glides to the new pose instead of jumping", () => {
  const fusion = new PoseFusion(UNIT);
  const out = new Matrix4();
  const q = phone(0);
  for (let frame = 0; frame < 20; frame++) fusion.measure(seenFrom(q), q, frame / 30);
  // The phone moved 6 cm while the sticker was out of view.
  const moved = sticker.clone().premultiply(new Matrix4().makeTranslation(0.06 * UNIT, 0, 0));
  fusion.measure(seenFrom(q, moved), q, 2);
  fusion.pose(q, 2, out);
  assert(error(out, seenFrom(q)).mm < 1, "first frame starts from the held pose");
  fusion.pose(q, 2.14, out);
  const half = error(out, seenFrom(q)).mm;
  assert(half > 5 && half < 55, `half-way ${half.toFixed(1)} mm`);
  fusion.measure(seenFrom(q, moved), q, 2.3);
  fusion.pose(q, 2.32, out);
  assert(error(out, seenFrom(q, moved)).mm < 1, "settles on the new pose");
});

test("brief dropouts don't flash the out-of-view note", () => {
  const fusion = new PoseFusion(UNIT);
  const out = new Matrix4();
  const q = phone(0);
  fusion.measure(seenFrom(q), q, 0);
  assert.equal(fusion.pose(q, 0.6, out), "tracking");
  assert.equal(fusion.pose(q, 1.2, out), "holding");
  fusion.measure(seenFrom(q), q, 1.3);
  assert.equal(fusion.pose(q, 1.31, out), "tracking");
  // A sighting of a frame taken 0.8 s ago, after a slow re-detection.
  fusion.measure(seenFrom(q), q, 2.2, 3);
  assert.equal(fusion.pose(q, 3.5, out), "tracking");
});

test("without a gyroscope the dish is only kept for a moment", () => {
  const fusion = new PoseFusion(UNIT);
  const out = new Matrix4();
  for (let frame = 0; frame < 10; frame++) fusion.measure(sticker, null, frame / 30);
  assert.equal(fusion.pose(null, 0.4, out), "tracking");
  assert.equal(fusion.pose(null, 0.8, out), "tracking");
  assert(error(out, sticker).mm < 1);
  assert.equal(fusion.pose(null, 1.2, out), "hidden");
  assert.equal(fusion.pose(null, 1.3, out), "hidden");
});

test("AR View 2 fuses real sightings only and turns off MindAR's own smoothing", () => {
  const source = fs.readFileSync("src/services/markerTracker.js", "utf8");
  assert.match(source, /trackingStates\[0\]\?\.isTracking/);
  assert.match(source, /filterMinCF: 1000/);
  assert.match(source, /new PoseFusion\(width \/ 0\.1\)/);
  assert.doesNotMatch(source, /lastPose/);
  const ui = fs.readFileSync("src/components/MarkerAR.jsx", "utf8");
  assert.match(ui, /askForMotion\(\);\s*setError/);
  assert.match(ui, /Sticker out of view/);
});

// MindAR's own conversion from its tracking pose to the three.js pose.
function glFromCv(t, s) {
  return new Matrix4().fromArray([
    t[0][0], -t[1][0], -t[2][0], 0,
    -t[0][1], t[1][1], t[2][1], 0,
    -t[0][2], t[1][2], t[2][2], 0,
    t[0][1] * s + t[0][3], -(t[1][1] * s + t[1][3]), -(t[2][1] * s + t[2][3]), 1,
  ]);
}

test("the gyroscope turns MindAR's tracking guess exactly as the camera turned", async () => {
  const { predictTransform, cameraTurn } = await import("../src/services/poseFusion.js");
  const cv = [
    [0.96, -0.05, 0.27, 40],
    [0.12, -0.83, -0.55, -220],
    [0.25, 0.56, -0.79, 3100],
  ];
  const before = phone(0.2),
    after = phone(0.45);
  const turn = cameraTurn(before, after);
  assert(turn.angleTo(new Quaternion()) > 0.2, "a real turn of the phone");
  const predicted = glFromCv(predictTransform(cv, turn), 750);
  // Expected: the same sticker, seen from the turned camera.
  const expected = glFromCv(cv, 750).premultiply(new Matrix4().makeRotationFromQuaternion(turn));
  predicted.elements.forEach((v, i) => assert(Math.abs(v - expected.elements[i]) < 1e-6, `element ${i}`));
  // No turn leaves the guess alone.
  assert.deepEqual(predictTransform(cv, new Quaternion()), cv);
});

test("AR View 2 seeds tracking with the gyroscope and draws a shadow on the table", () => {
  const source = fs.readFileSync("src/services/markerTracker.js", "utf8");
  assert.match(source, /target\.currentModelViewTransform = predictTransform\(/);
  assert.match(source, /!sideways/);
  assert.match(source, /contactShadow\(base\.userData\.footprint\)/);
  assert.match(source, /shadow\.visible = !side/);
});
