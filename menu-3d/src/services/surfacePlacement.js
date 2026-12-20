import { Turntable } from "./turntable.js";
import { Vector3 } from "three";

// WebXR local-space units are metres. Lock to a nearby upward-facing plane
// only after three consistent samples. Follow the latest aim, smoothing Y.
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
      const pose = result.getPose(space);
      if (!pose || pose.emulatedPosition) continue;
      const m = pose.transform.matrix;
      // Column 1 is the surface's local up vector.
      const x = m[12],
        y = m[13],
        z = m[14];
      if (![m[5], x, y, z].every(Number.isFinite)) continue;
      if (m[5] < Math.cos(Math.PI / 15) || camera.y - y < 0.1) {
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
        time - this.time > 250 ||
        Math.abs(y - this.last.y) > 0.012 ||
        Math.hypot(x - this.last.x, z - this.last.z) > 0.05
      ) {
        this.count = 0;
      }
      this.time = time;
      this.last.set(x, (this.last.y * this.count + y) / (this.count + 1), z);
      this.count++;
      this.hint = "steady";
      return this.count >= 3 ? result : null;
    }
    this.clear();
    this.hint = hint;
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
    this.search();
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
    this.source?.cancel();
    this.source = null;
    this.anchor?.delete();
    this.anchor = null;
  }
  async search() {
    this.release();
    const token = this.generation;
    this.placed = false;
    this.turntable.hold();
    this.scan.clear();
    this.notify("scan");
    const r = this.renderer;
    this.scene.scenePivot.visible = false;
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
      if (token !== this.generation) {
        source?.cancel();
        return;
      }
      if (!source) throw Error("No surface hit test");
      this.source = source;
    } catch {
      if (token !== this.generation) return;
      this.element.dispatchEvent(new CustomEvent("tabletop-error"));
      r.stopPresenting();
    }
  }
  update(frame, time) {
    const r = this.renderer;
    const space = r.threeRenderer.xr.getReferenceSpace();
    if (
      !space ||
      r.tracking === false ||
      this.session.visibilityState === "hidden"
    ) {
      this.turntable.hold();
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
        const pose = frame.getPose(this.anchor.anchorSpace, space);
        if (pose && !pose.emulatedPosition) {
          const point = pose.transform.position;
          if (this.origin.distanceToSquared(point) > 0.00000225) {
            r.goalPosition.sub(this.origin).add(point);
            this.origin.copy(point);
          }
        }
      }
      return;
    }
    if (!this.source) return;
    const result = this.scan.sample(
      frame.getHitTestResults(this.source),
      space,
      this.scene.getCamera().position,
      time,
    );
    if (!result) return this.notify(this.scan.hint);
    this.origin.copy(this.scan.last);
    const { boundingBox, scenePivot } = this.scene;
    boundingBox.getCenter(this.center);
    this.scene.setTarget(this.center.x, boundingBox.min.y, this.center.z);
    this.scene.jumpToGoal();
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
    this.attachAnchor(result);
    this.source.cancel();
    this.source = null;
    r.dispatchEvent({ type: "status", status: "object-placed" });
    this.notify("placed");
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
    this.element.removeEventListener("tabletop-reposition", this.reposition);
    this.element.removeEventListener("tabletop-spin", this.spinChange);
    this.turntable.setPlaying(false);
    this.release();
    this.scene.scenePivot.visible = true;
    this.scene.queueShadowRender();
  }
}
