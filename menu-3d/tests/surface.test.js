import test from "node:test";
import assert from "node:assert/strict";
import { Box3, Group, Vector3, PlaneGeometry, PerspectiveCamera } from "three";
import {
  TableScan,
  SurfacePlacement,
} from "../src/services/surfacePlacement.js";

const point = (x = 0.12, y = 0, z = -0.45, up = 1) => ({
  getPose: () => ({
    transform: { matrix: [1, 0, 0, 0, 0, up, 0, 0, 0, 0, 1, 0, x, y, z, 1] },
  }),
});
const camera = new Vector3(0, 0.4, 0);
const tick = () => new Promise((resolve) => setImmediate(resolve));

test("Scanning rejects walls, distant floors, invalid poses, noisy depth and gaps", () => {
  const s = new TableScan();
  const sample = (h, t) => s.sample(h, {}, camera, t);
  for (const bad of [
    [],
    [{ getPose: () => null }],
    [point(0, 0, -0.4, 0)],
    [point(0, -1, -0.5)],
    [point(0, 0.28, -0.01)],
    [point(NaN)],
    [point(0, 0.6)],
  ]) {
    for (let i = 0; i < 4; i++) assert.equal(sample(bad, 16 * i), null);
  }
  const good = point();
  for (const [h, t] of [
    [good, 100],
    [point(0.12, 0.03), 116],
    [good, 132],
    [good, 410],
    [point(0.23), 426],
    [good, 442],
    [point(0.13, -0.003), 458],
  ]) {
    assert.equal(sample([h], t), null);
  }
  assert.equal(sample([point(0, 0, -0.4, 0), good], 474), good);
  assert.deepEqual(s.last.toArray(), [0.12, -0.001, -0.45]);
});

function fixture(requestHitTestSource) {
  const element = new EventTarget();
  const phone = new PerspectiveCamera(60, 0.5, 0.01, 20);
  phone.position.copy(camera);
  phone.rotation.x = -Math.PI / 4;
  phone.updateMatrixWorld();
  const scene = {
    scenePivot: new Group(),
    element,
    size: new Vector3(0.1521, 0.0376, 0.1521),
    boundingBox: new Box3(
      new Vector3(-0.07, -0.003, -0.05),
      new Vector3(0.09, 0.0346, 0.15),
    ),
    getCamera: () => phone,
    setTarget(...args) {
      this.target = new Vector3(...args);
    },
    jumpToGoal() {},
    setShadowOffset() {},
    setShadowIntensity(n) {
      this.shadow = n;
    },
    queueShadowRender() {},
  };
  const r = {
    presentedScene: scene,
    currentSession: { requestHitTestSource },
    goalPosition: new Vector3(0, 0, -1),
    lastDragPosition: new Vector3(),
    threeRenderer: { xr: { getReferenceSpace: () => ({}) } },
    placementBox: {},
    dispatchEvent(e) {
      this.status = e.status;
    },
    stopPresenting() {
      this.stopped = true;
    },
  };
  const placement = new SurfacePlacement(r, "viewer", 0.8);
  const feed = async (hit) => {
    await tick();
    for (let i = 0; i < 3; i++)
      placement.update({ getHitTestResults: () => [hit] }, i * 33);
    await tick();
  };
  return { scene, r, element, placement, feed };
}

test("Center-ray hits set all three coordinates at full scale, preserve drag height and allow a fresh scan", async () => {
  let starts = 0,
    cancels = 0,
    deleted = 0;
  const { scene, r, element, placement, feed } = fixture(async (options) => {
    assert.deepEqual(options, { space: "viewer" });
    starts++;
    return {
      cancel() {
        cancels++;
      },
    };
  });
  assert(scene.scenePivot.visible && !placement.placed);
  const anchor = {
    anchorSpace: {},
    delete() {
      deleted++;
    },
  };
  await feed({ ...point(), createAnchor: async () => anchor });
  assert.equal(r.status, "object-placed");
  assert.equal(scene.shadow, 0.8);
  assert.equal(cancels, 1);
  assert(scene.target.distanceTo(new Vector3(0.01, -0.003, 0.05)) < 1e-8);
  assert(scene.scenePivot.visible);
  assert.deepEqual(scene.scenePivot.scale.toArray(), [1, 1, 1]);
  assert.deepEqual(scene.scenePivot.position.toArray(), [0.12, 0, -0.45]);
  assert(scene.scenePivot.position.equals(r.goalPosition));
  const box = {
    geometry: new PlaneGeometry(0.3621, 0.3621),
    scale: new Vector3(),
  };
  placement.fitOutline(box);
  assert(Math.abs(box.scale.x * 0.3621 - 0.1721) < 0.00001);
  placement.drag(new Vector3(0.05, -1.2, 0.05));
  assert(r.goalPosition.distanceTo(new Vector3(0.17, 0, -0.4)) < 1e-8);
  placement.drag(new Vector3(3, -2, 0));
  assert(r.goalPosition.distanceTo(new Vector3(0.17, 0, -0.4)) < 1e-8);
  placement.update(
    {
      trackedAnchors: new Set([anchor]),
      getPose: () => ({
        transform: { position: new Vector3(0.13, 0.002, -0.45) },
      }),
    },
    150,
  );
  assert(r.goalPosition.distanceTo(new Vector3(0.18, 0.002, -0.4)) < 1e-8);
  element.dispatchEvent(new Event("tabletop-reposition"));
  assert.equal(deleted, 1);
  assert(scene.scenePivot.visible && !placement.placed);
  assert.equal(r.status, "session-started");
  await feed({
    ...point(-0.2, 0.07, -0.32),
    createAnchor: async () => {
      throw Error("Unavailable");
    },
  });
  assert.equal(starts, 2);
  assert.equal(cancels, 2);
  assert.deepEqual(r.goalPosition.toArray(), [-0.2, 0.07, -0.32]);
  placement.dispose();
  element.dispatchEvent(new Event("tabletop-reposition"));
  assert.equal(starts, 2);
});

test("An ended session cannot leak a hit source or anchor into the next one", async () => {
  let cancelled = 0;
  const first = fixture(async () => ({
    cancel() {
      cancelled++;
    },
  }));
  first.placement.dispose();
  await tick();
  assert.equal(cancelled, 1);
  assert(first.scene.scenePivot.visible);
  let finish;
  const second = fixture(async () => ({ cancel() {} }));
  await second.feed({
    ...point(),
    createAnchor: () => new Promise((resolve) => (finish = resolve)),
  });
  second.placement.dispose();
  finish({
    delete() {
      cancelled++;
    },
  });
  await tick();
  assert.equal(cancelled, 2);
});
test("A blocked hit-test API exits WebXR and signals the native fallback", async () => {
  const { element, placement, r } = fixture(async () => {
    throw Error("Denied");
  });
  let error = false;
  element.addEventListener("tabletop-error", () => (error = true));
  await tick();
  assert(error && r.stopped);
  placement.dispose();
});

test("WebXR turns about the placed center, pauses on touch, respects pause across a rescan", async () => {
  const { r, placement, element, feed } = fixture(async () => ({
    cancel() {},
  }));
  r.goalYaw = 0.7;
  await feed(point());
  const origin = r.goalPosition.clone();
  const advance = (start, duration) => {
    for (let t = start; t < start + duration; t += 20) placement.update({}, t);
  };
  advance(80, 500);
  assert.equal(r.goalYaw, 0.7);
  advance(580, 4000);
  const yaw = r.goalYaw;
  assert(yaw > 1.4 && yaw < 1.8);
  assert(origin.equals(r.goalPosition));
  r.isRotating = true;
  advance(4580, 400);
  r.isRotating = false;
  advance(4980, 1300);
  assert.equal(r.goalYaw, yaw);
  advance(6280, 1000);
  assert(r.goalYaw > yaw);
  const setPlaying = (detail) =>
    element.dispatchEvent(new CustomEvent("tabletop-spin", { detail }));
  setPlaying(false);
  const frozen = r.goalYaw;
  advance(7280, 4000);
  assert.equal(r.goalYaw, frozen);
  element.dispatchEvent(new Event("tabletop-reposition"));
  await feed(point());
  advance(80, 3000);
  assert.equal(r.goalYaw, frozen);
  setPlaying(true);
  advance(3080, 900);
  assert(r.goalYaw > frozen);
  placement.dispose();
});

test("An estimated pin stays in world space, can be reset, and never claims a measured surface", async () => {
  const { scene, r, placement, element, feed } = fixture(async () => ({
    cancel() {},
  }));
  await tick();
  const frame = { getHitTestResults: () => [] };
  placement.update(frame, 0);
  const first = scene.scenePivot.position.clone();
  const phone = scene.getCamera();
  phone.position.x = 0.06;
  phone.updateMatrixWorld();
  placement.update(frame, 33);
  assert(Math.abs(scene.scenePivot.position.x - first.x - 0.06) < 1e-6);
  assert(!placement.placed);
  element.dispatchEvent(new Event("tabletop-pin"));
  placement.update(frame, 66);
  assert(placement.placed && placement.state === "pinned");
  const pinned = scene.scenePivot.position.clone();
  phone.position.x += 0.1;
  phone.updateMatrixWorld();
  placement.update(frame, 99);
  assert(
    scene.scenePivot.position.equals(pinned) && r.goalPosition.equals(pinned),
  );
  element.dispatchEvent(new Event("tabletop-reposition"));
  assert(!placement.placed && scene.scenePivot.visible);
  await feed(point());
  assert.equal(placement.state, "placed");
  assert(r.goalPosition.equals(new Vector3(0.12, 0, -0.45)));
  placement.dispose();
});

test("A second ray recovers a table just below an empty center, and both sources close", async (t) => {
  t.after(() => {
    delete globalThis.XRRay;
  });
  globalThis.XRRay = class {
    constructor(_, direction) {
      this.direction = direction;
    }
  };
  const cancelled = [];
  const { r, placement } = fixture(async ({ offsetRay }) => ({
    lower: offsetRay?.direction.y < 0,
    cancel() {
      cancelled.push(this.lower);
    },
  }));
  await tick();
  const frame = {
    getHitTestResults: (source) =>
      source.lower ? [point(0.01, 0.06, -0.37)] : [],
  };
  placement.update(frame, 0);
  placement.update(frame, 650);
  await tick();
  for (const n of [683, 716, 749]) placement.update(frame, n);
  assert.equal(placement.state, "placed");
  assert(r.goalPosition.distanceTo(new Vector3(0.01, 0.06, -0.37)) < 1e-6);
  assert.deepEqual(cancelled, [false, true]);
  placement.dispose();
});

test("Lost tracking, exceptions and stale readings do not place a dish at the wrong spot", async () => {
  const { r, placement, scene } = fixture(async () => ({ cancel() {} }));
  await tick();
  const hit = { getHitTestResults: () => [point()] };
  placement.update(hit, 0);
  placement.update(hit, 30);
  placement.update(
    {
      getHitTestResults() {
        throw Error("temporarily unavailable");
      },
    },
    60,
  );
  placement.update(
    {
      getHitTestResults: () => [
        {
          getPose() {
            throw Error("invalid pose");
          },
        },
      ],
    },
    120,
  );
  r.tracking = false;
  placement.update(hit, 150);
  r.tracking = true;
  placement.update(hit, 600);
  assert(!placement.placed && scene.scenePivot.visible);
  placement.update({ getHitTestResults: () => [point(0, 0, 0, 0.1)] }, 630);
  placement.update(hit, 660);
  placement.update(hit, 693);
  assert(!placement.placed);
  placement.dispose();
});

test("A stalled XR camera hands off once to the Android fallback, but a healthy preview stays active", async () => {
  let stopped = 0;
  const { element, r, placement } = fixture(async () => ({ cancel() {} }));
  r.stopPresenting = () => stopped++;
  let failures = 0;
  element.addEventListener("tabletop-error", () => failures++);
  await tick();
  placement.drawn();
  placement.checkFrames(placement.lastDraw + 3999);
  assert.equal(stopped, 0);
  placement.checkFrames(placement.lastDraw + 10001);
  placement.checkFrames(placement.lastDraw + 12001);
  assert.equal(failures, 1);
  assert.equal(stopped, 1);
  placement.dispose();
  element.dispatchEvent(new Event("tabletop-fallback"));
  assert.equal(stopped, 1);
});
