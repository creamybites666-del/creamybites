import { Turntable } from "./turntable.js";
import { Vector3 } from "three";

// WebXR local-space units are metres. Lock to a nearby upward-facing plane
// only after consistent samples. Some Android devices return hits on alternate frames.
export class TableScan {
  constructor() {
    this.last = new Vector3();
    this.clear();
  }
  clear() {
    this.count = 0;
    this.hint = "scan";
  }
  sample(results, space, camera, time) {
    let hint = "scan";
    for (const result of results) {
      let pose;
      try {
        pose = result.getPose(space);
      } catch {
        // A space can become unavailable between two camera frames.
        continue;
      }
      const m = pose?.transform?.matrix;
      if (!m || pose.emulatedPosition) continue;
      // Column 1 is the surface's local up vector.
      const x = m[12],
        y = m[13],
        z = m[14];
      if (![m[5], x, y, z].every(Number.isFinite)) continue;
      if (m[5] < Math.cos(Math.PI / 10) || camera.y - y < 0.1) {
        hint = "level";
        continue;
      }
      const distance = Math.hypot(x - camera.x, y - camera.y, z - camera.z);
      if (distance < 0.2 || distance > 1.35 || camera.y - y > 1) {
        hint = distance < 0.2 ? "near" : "far";
        // Do not look through a closer horizontal surface.
        break;
      }
      if (
        !this.count ||
        time < this.time ||
        time - this.time > 250 ||
        Math.abs(y - this.last.y) > 0.02 ||
        Math.hypot(x - this.last.x, z - this.last.z) > 0.085
      ) {
        this.count = 0;
      }
      this.time = time;
      this.last.set(x, (this.last.y * this.count + y) / (this.count + 1), z);
      this.count++;
      this.hint = "steady";
      return this.count >= 3 ? result : null;
    }
    // Brief gaps in an otherwise consistent sequence are normal on mobile.
    // Never preserve a candidate across a wall, a far floor or a long gap.
    if (hint !== "scan" || time - this.time > 250) this.clear();
    this.hint = this.count ? "steady" : hint;
    return null;
  }
}

// A per-session adapter for the pinned Model Viewer phone renderer. Leave
// Three's frame loop, camera pass, fixed scale, touch rotation and exit intact.
export class SurfacePlacement {
  constructor(renderer, viewerSpace, shadow) {
    this.renderer = renderer;
    this.scene = renderer.presentedScene;
    this.element = this.scene.element;
    this.session = renderer.currentSession;
    this.viewerSpace = viewerSpace;
    this.shadow = shadow;
    this.scan = new TableScan();
    this.lowerScan = new TableScan();
    this.eye = new Vector3();
    this.forward = new Vector3();
    this.preview = new Vector3();
    this.origin = new Vector3();
    this.center = new Vector3();
    this.generation = 0;
    this.reposition = () => {
      if (!this.placed) return;
      this.search();
      renderer.dispatchEvent({ type: "status", status: "session-started" });
    };
    this.element.addEventListener("tabletop-reposition", this.reposition);
    this.turntable = new Turntable();
    this.spinChange = (event) => this.turntable.setPlaying(event.detail);
    this.element.addEventListener("tabletop-spin", this.spinChange);
    this.pin = () => {
      if (!this.placed && !this.stopping && this.renderer.tracking !== false)
        this.pinRequested = true;
    };
    this.fallback = () => {
      if (this.stopping) return;
      this.stopping = true;
      this.release();
      this.element.dispatchEvent(new CustomEvent("tabletop-error"));
      renderer.stopPresenting();
    };
    this.element.addEventListener("tabletop-pin", this.pin);
    this.element.addEventListener("tabletop-fallback", this.fallback);
    this.lastDraw = performance.now();
    this.watch = setInterval(() => this.checkFrames(performance.now()), 1000);
    this.watch.unref?.();
    this.search();
  }
  // Runs independently of XR animation frames. A missing viewer pose, a
  // failed camera texture or a stalled render loop must not strand the guest.
  checkFrames(now) {
    if (this.session.visibilityState === "hidden") {
      this.lastDraw = now;
      this.started = now;
      return;
    }
    if (
      now - this.lastDraw > 10000 ||
      (!this.placed &&
        !this.session.domOverlayState &&
        now - this.started > 14000)
    ) {
      this.fallback();
    }
  }
  drawn() {
    this.lastDraw = performance.now();
  }
  notify(state) {
    if (this.state === state) return;
    this.state = state;
    this.element.dispatchEvent(
      new CustomEvent("tabletop-state", { detail: state }),
    );
  }
  release() {
    this.generation++;
    this.cancelSources();
    try {
      this.anchor?.delete();
    } catch {
      /* The session may have ended. */
    }
    this.anchor = null;
  }
  cancelSources() {
    for (const source of [this.source, this.lowerSource]) {
      try {
        source?.cancel();
      } catch {
        /* Already cancelled by the runtime. */
      }
    }
    this.source = this.lowerSource = null;
  }
  async search() {
    this.release();
    const token = this.generation;
    this.placed = false;
    this.started = performance.now();
    this.pinRequested = this.prepared = this.lowerRequested = false;
    this.firstFrame = null;
    this.lowerScan.clear();
    this.turntable.hold();
    this.scan.clear();
    this.notify("scan");
    const r = this.renderer;
    // Preserve the real GLB while scanning, including on Reposition.
    this.scene.scenePivot.visible = true;
    this.scene.setShadowIntensity(0.01);
    r.placementComplete = false;
    r.placementBox.show = false;
    r.isTranslating =
      r.isRotating =
      r.isTwoHandInteraction =
      r.wasTwoFingering =
        false;
    r.inputSource = null;
    r.firstRatio = 0;
    try {
      // The default ray points through the reticle at the center of the screen.
      const source = await this.session.requestHitTestSource({
        space: this.viewerSpace,
      });
      if (token !== this.generation || this.placed || this.stopping) {
        source?.cancel();
        return;
      }
      if (!source) throw Error("No surface hit test");
      this.source = source;
    } catch {
      if (token === this.generation && !this.placed) this.fallback();
    }
  }
  async requestLowerRay() {
    // A second, slightly lower ray can reach a small tabletop when the
    // screen center looks just beyond the edge. Never mix the two histories.
    this.lowerRequested = true;
    if (typeof XRRay !== "function") return;
    const token = this.generation;
    try {
      const angle = Math.PI / 18;
      const offsetRay = new XRRay(
        {},
        { x: 0, y: -Math.sin(angle), z: -Math.cos(angle) },
      );
      const source = await this.session.requestHitTestSource({
        space: this.viewerSpace,
        offsetRay,
      });
      if (this.placed || token !== this.generation) source?.cancel();
      else this.lowerSource = source;
    } catch {
      /* Optional. Continue with the center ray. */
    }
  }
  hits(frame, source) {
    if (!source) return [];
    try {
      return frame.getHitTestResults(source) || [];
    } catch {
      return [];
    }
  }
  preparePreview(camera) {
    const { boundingBox, scenePivot, size } = this.scene;
    if (!this.prepared) {
      boundingBox.getCenter(this.center);
      this.scene.setTarget(this.center.x, boundingBox.min.y, this.center.z);
      this.scene.jumpToGoal();
      scenePivot.scale.setScalar(1);
      this.prepared = true;
    }
    // The XR camera and hit poses use the same local reference space.
    // Follow the actual camera until we have a measured plane. Fit the
    // preview by distance, never by resizing the real-world serving.
    if (camera.matrixWorld) {
      this.eye.setFromMatrixPosition(camera.matrixWorld);
      this.forward.set(0, 0, -1).transformDirection(camera.matrixWorld);
    } else {
      this.eye.copy(camera.position);
      this.forward.set(0, 0, -1).applyQuaternion(camera.quaternion);
    }
    const projection = camera.projectionMatrix?.elements;
    const focal = projection
      ? Math.max(Math.abs(projection[0]), Math.abs(projection[5]))
      : 2.5;
    const radius = 0.5 * Math.hypot(size.x, size.y, size.z);
    const distance = Math.max(0.42, radius * Math.hypot(1, focal / 0.72));
    this.preview.copy(this.eye).addScaledVector(this.forward, distance);
    this.preview.y -= size.y / 2;
    scenePivot.position.copy(this.preview);
    scenePivot.visible = true;
    this.renderer.goalPosition.copy(this.preview);
  }
  update(frame, time) {
    if (this.stopping) return;
    const r = this.renderer;
    const space = r.threeRenderer.xr.getReferenceSpace();
    if (
      !space ||
      r.tracking === false ||
      this.session.visibilityState === "hidden"
    ) {
      this.turntable.hold();
      this.scan.clear();
      this.lowerScan.clear();
      this.pinRequested = false;
      return;
    }
    if (this.placed) {
      // Model Viewer owns the pivot, shadow and drag. Only turn its yaw goal.
      const touching =
        r.isTranslating || r.isRotating || r.isTwoHandInteraction;
      const turn = this.turntable.step(time, touching);
      if (turn) r.goalYaw += turn;
      // An optional WebXR anchor follows corrections to the device's map.
      // Keep the guest's drag offset, and stay put if tracking is interrupted.
      if (
        this.anchor &&
        !r.isTranslating &&
        frame.trackedAnchors?.has(this.anchor)
      ) {
        let pose;
        try {
          pose = frame.getPose(this.anchor.anchorSpace, space);
        } catch {
          // An anchor may be invalidated on the frame that tracking returns.
          return;
        }
        if (pose && !pose.emulatedPosition) {
          const point = pose.transform.position;
          const correction = this.origin.distanceToSquared(point);
          if (correction > 0.00000225 && correction < 0.25 * 0.25) {
            r.goalPosition.sub(this.origin).add(point);
            this.origin.copy(point);
          }
        }
      }
      return;
    }
    this.preparePreview(this.scene.getCamera());
    this.firstFrame ??= time;
    const elapsed = time - this.firstFrame;
    const hit = this.scan.sample(
      this.hits(frame, this.source),
      space,
      this.eye,
      time,
    );
    if (hit) return this.place(this.scan.last, hit);
    if (!this.lowerRequested && elapsed >= 600) this.requestLowerRay();
    if (this.lowerSource) {
      const lower = this.lowerScan.sample(
        this.hits(frame, this.lowerSource),
        space,
        this.eye,
        time,
      );
      // Prefer the center when both rays are about to lock. A lower ray
      // should never place through a closer out-of-range horizontal plane.
      if (lower && !this.scan.count && this.scan.hint !== "near")
        return this.place(this.lowerScan.last, lower);
    }
    if (this.pinRequested) {
      // Explicit fallback only. Freeze the visible preview in XR world
      // space without reporting a measured plane or manufacturing a hit.
      this.pinRequested = false;
      return this.place(this.preview, null);
    }
    this.notify(this.scan.hint);
  }
  place(point, result) {
    const r = this.renderer;
    this.origin.copy(point);
    const { scenePivot } = this.scene;
    // Set the pivot and goal together. No interpolation from the provisional
    // one-metre preview or carry-over from a panned 3D camera.
    r.goalPosition.copy(this.origin);
    scenePivot.position.copy(this.origin);
    scenePivot.visible = true;
    r.placementComplete = this.placed = true;
    r.placementBox.offsetHeight = 0;
    r.placementBox.show = false;
    this.scene.setShadowOffset(0);
    this.scene.setShadowIntensity(this.shadow);
    this.scene.queueShadowRender();
    if (result) this.attachAnchor(result);
    this.cancelSources();
    r.dispatchEvent({ type: "status", status: "object-placed" });
    this.notify(result ? "placed" : "pinned");
  }
  async attachAnchor(result) {
    if (!result.createAnchor) return;
    const token = this.generation;
    try {
      const anchor = await result.createAnchor();
      if (token === this.generation) this.anchor = anchor;
      else anchor.delete();
    } catch {
      // Anchors are optional. The local WebXR reference space remains valid.
    }
  }
  fitOutline(box) {
    // The stock box adds ~21 cm to both sides of the footprint in total.
    // Size the drag outline and its hit plane to the actual plate + 1 cm rim.
    const geometry = box.geometry;
    if (this.version !== geometry.attributes.position) {
      geometry.computeBoundingBox();
      const { min, max } = geometry.boundingBox;
      this.outlineScale = new Vector3(
        (this.scene.size.x + 0.02) / (max.x - min.x),
        (this.scene.size.z + 0.02) / (max.y - min.y),
        1,
      );
      this.version = geometry.attributes.position;
    }
    box.scale.copy(this.outlineScale);
  }
  drag(point) {
    if (!point || !this.placed) return;
    const { goalPosition, lastDragPosition } = this.renderer;
    const x = goalPosition.x + point.x - lastDragPosition.x;
    const z = goalPosition.z + point.z - lastDragPosition.z;
    if (Math.hypot(x - this.origin.x, z - this.origin.z) > 0.45) return;
    // Project onto the established tabletop, never snap down to the floor.
    goalPosition.set(x, this.origin.y, z);
    lastDragPosition.copy(point);
  }
  dispose() {
    this.stopping = true;
    clearInterval(this.watch);
    this.element.removeEventListener("tabletop-pin", this.pin);
    this.element.removeEventListener("tabletop-fallback", this.fallback);
    this.element.removeEventListener("tabletop-reposition", this.reposition);
    this.element.removeEventListener("tabletop-spin", this.spinChange);
    this.turntable.setPlaying(false);
    this.release();
    this.scene.scenePivot.visible = true;
    this.scene.queueShadowRender();
  }
}
