import { Turntable } from "./turntable.js";
import { Matrix4, Vector3, Ray, Quaternion, Euler, MathUtils } from "three";

// The video and overlay both use object-fit:cover. Undo its crop before
// unprojecting a touch into the card's local coordinate system.
export function tablePoint(x, y, rect, aspect, camera, cardMatrix) {
  const w = Math.max(rect.width, rect.height * aspect),
    h = w / aspect;
  const point = new Vector3(
    (2 * (x - rect.left - rect.width / 2)) / w,
    (-2 * (y - rect.top - rect.height / 2)) / h,
    0.5,
  ).unproject(camera);
  const origin = camera.getWorldPosition(new Vector3());
  const ray = new Ray(origin, point.sub(origin).normalize()).applyMatrix4(
    new Matrix4().copy(cardMatrix).invert(),
  );
  if (ray.direction.z >= -0.04 || ray.origin.z <= 0) return null;
  return ray.at(-ray.origin.z / ray.direction.z, new Vector3()).setZ(0);
}

export function tableControls(
  canvas,
  anchor,
  base,
  camera,
  signal,
  notify,
  { fixed = false } = {},
) {
  const turntable = new Turntable();
  const center = base.position.clone(),
    flat = base.quaternion.clone();
  const pitchRotation = new Quaternion(),
    view = new Quaternion(),
    orientation = new Euler();
  const position = new Vector3(),
    up = new Vector3(0, 1, 0),
    origin = new Vector3(),
    facing = new Matrix4();
  let yaw = 0,
    elevation = null,
    drag = null;
  function update() {
    if (!anchor.visible) return;
    if (elevation === null) base.quaternion.copy(flat);
    else {
      // In inspection mode the dish stays at the tracked spot but turns to
      // the requested viewing angle even when the camera points straight down.
      position.copy(base.position).applyMatrix4(anchor.matrix);
      facing.lookAt(origin, position, up);
      view.setFromRotationMatrix(facing);
      anchor.getWorldQuaternion(base.quaternion).invert().multiply(view);
      base.quaternion.multiply(
        pitchRotation.setFromEuler(orientation.set(elevation, 0, 0)),
      );
    }
    base.rotateY(yaw);
  }
  function mode(action) {
    turntable.hold();
    drag = null;
    elevation = action === "side" ? Math.PI / 9 : null;
    if (action === "reset") {
      base.position.copy(center);
      yaw = 0;
    }
    notify(elevation !== null);
    update();
  }
  function start(e) {
    if (!anchor.visible || drag || e.button !== 0) return;
    turntable.hold(1800);
    canvas.setPointerCapture(e.pointerId);
    drag = {
      id: e.pointerId,
      x: e.clientX,
      y: e.clientY,
      yaw,
      elevation,
      moved: false,
    };
  }
  function move(e) {
    if (!drag || drag.id !== e.pointerId || !anchor.visible) return;
    const dx = e.clientX - drag.x,
      dy = e.clientY - drag.y;
    if (!drag.moved && Math.hypot(dx, dy) < 7) return;
    drag.moved = true;
    yaw = drag.yaw + dx * 0.014;
    if (drag.elevation !== null)
      elevation = MathUtils.clamp(drag.elevation + dy * 0.009, 0, Math.PI / 2);
    update();
  }
  function end(e) {
    if (!drag || drag.id !== e.pointerId) return;
    move(e);
    if (!fixed && !drag.moved && anchor.visible && elevation === null) {
      const point = tablePoint(
        e.clientX,
        e.clientY,
        canvas.getBoundingClientRect(),
        canvas.width / canvas.height,
        camera,
        anchor.matrix,
      );
      // Keep extrapolated placements near the reference, within 40 cm.
      if (point && point.distanceTo(center) <= 4 * base.scale.x * 0.1)
        base.position.copy(point);
    }
    drag = null;
  }
  canvas.addEventListener("pointerdown", start, { signal });
  canvas.addEventListener("pointermove", move, { signal });
  canvas.addEventListener("pointerup", end, { signal });
  canvas.addEventListener(
    "pointercancel",
    () => {
      drag = null;
    },
    { signal },
  );
  canvas.addEventListener(
    "lostpointercapture",
    () => {
      drag = null;
    },
    { signal },
  );
  return {
    update,
    mode,
    setPlaying: (value) => turntable.setPlaying(value),
    tick(now) {
      if (!anchor.visible || signal.aborted) return;
      const turn = turntable.step(now, !!drag);
      if (turn) {
        yaw = (yaw + turn) % (Math.PI * 2);
        update();
      }
    },
    lost: () => {
      turntable.hold();
      drag = null;
    },
  };
}
