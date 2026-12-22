import { AutoBrightness } from "./autoBrightness.js";
import { tableControls } from "./tablePlacement.js";
import {
  Box3,
  Matrix4,
  Quaternion,
  Vector3,
  Group,
  Scene,
  PerspectiveCamera,
  WebGLRenderer,
  VideoTexture,
  PMREMGenerator,
  HemisphereLight,
  DirectionalLight,
  CanvasTexture,
  Mesh,
  MeshBasicMaterial,
  PlaneGeometry,
  SRGBColorSpace,
} from "three";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { matches, cm } from "./scale.js";
import { makePlane } from "./cameraPass.js";
import {
  PoseFusion,
  watchOrientation,
  predictTransform,
  cameraTurn,
} from "./poseFusion.js";

// Camera frames reach the page a little after they are taken. The same delay
// is applied to the gyroscope so the dish moves with the picture, not ahead of it.
const FRAME_DELAY = 0.045;
const seconds = () => performance.now() / 1000;

const runtime = import.meta.env.BASE_URL + "marker/mindar/mindar-image.prod.js";
const target = import.meta.env.BASE_URL + "marker/cupcake.mind";
export function placeDish(model, item, width, height) {
  const bounds = new Box3().setFromObject(model, true);
  const size = bounds.getSize(new Vector3());
  if (!matches(cm(size), item)) throw Error("Incorrect model scale");
  const center = bounds.getCenter(new Vector3());
  model.position.sub(center.setY(bounds.min.y));
  // MindAR measures the flat target in pixels. The printed image is 100 mm wide.
  const base = new Group();
  base.position.set(width / 2, height / 2, 0);
  base.rotation.x = Math.PI / 2;
  base.scale.setScalar(width / 0.1);
  base.add(model);
  base.userData.footprint = { x: size.x, z: size.z };
  return base;
}

/** A soft shadow on the table under the dish, so it sits on the sticker instead of floating. */
function contactShadow({ x, z }) {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 128;
  const g = canvas.getContext("2d");
  const fade = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  fade.addColorStop(0, "rgba(38, 18, 22, 0.5)");
  fade.addColorStop(0.5, "rgba(38, 18, 22, 0.26)");
  fade.addColorStop(1, "rgba(38, 18, 22, 0)");
  g.fillStyle = fade;
  g.fillRect(0, 0, 128, 128);
  const map = new CanvasTexture(canvas);
  map.colorSpace = SRGBColorSpace;
  const shadow = new Mesh(
    new PlaneGeometry(x * 1.45, z * 1.45),
    new MeshBasicMaterial({
      map,
      transparent: true,
      depthWrite: false,
      toneMapped: false,
    }),
  );
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.y = 0.0005;
  shadow.renderOrder = -1;
  shadow.raycast = () => {};
  return shadow;
}
function release(root) {
  const resources = new Set();
  root.traverse((node) => {
    if (node.geometry) resources.add(node.geometry);
    for (const mat of [node.material].flat().filter(Boolean)) {
      resources.add(mat);
      for (const prop of Object.values(mat))
        if (prop?.isTexture) resources.add(prop);
    }
  });
  for (const resource of resources) {
    resource.dispose();
    resource.image?.close?.();
  }
}
async function bytes(url, signal) {
  const r = await fetch(url, { signal });
  if (!r.ok) throw Error("Unable to load AR resource");
  return r.arrayBuffer();
}
export async function track({
  video,
  canvas,
  item,
  signal,
  failure,
  onTracking,
  setInspecting,
}) {
  const url = item.android_glb_url || item.model_glb_url;
  const [{ Controller }, buffer, glb] = await Promise.all([
    import(/* @vite-ignore */ runtime),
    bytes(target, signal),
    bytes(url, signal),
  ]);
  if (signal.aborted) return;
  const { scene: model } = await new GLTFLoader().parseAsync(
    glb,
    new URL(".", new URL(url, location.href)).href,
  );
  if (signal.aborted) {
    release(model);
    return;
  }
  const exposure = new AutoBrightness(video);
  const scene = new Scene(),
    camera = new PerspectiveCamera(),
    anchor = new Group();
  scene.add(anchor);
  anchor.visible = false;
  anchor.matrixAutoUpdate = false;
  let controls,
    renderer,
    controller,
    env,
    texture,
    fusion,
    lastTick = performance.now(),
    frameTime = seconds(),
    state = "hidden",
    watch;
  const motion = watchOrientation(signal);
  const measured = new Matrix4(),
    seen = new Quaternion(),
    facing = new Quaternion(),
    before = new Quaternion(),
    after = new Quaternion(),
    turn = new Quaternion(),
    still = new Quaternion();
  // The camera orientation at a moment, or null while the phone reports no motion.
  const orientation = (time, out) =>
    motion.ready ? motion.history.at(time - FRAME_DELAY, out) : null;
  signal.addEventListener(
    "abort",
    () => {
      clearInterval(watch);
      renderer?.setAnimationLoop(null);
      controller?.stopProcessVideo();
      controller?.worker?.terminate();
      // MindAR 1.2.5 retains the target tensors and pixel buffer after stop.
      for (const list of [
        "featurePointsListT",
        "imagePixelsListT",
        "imagePropertiesListT",
      ]) {
        controller?.tracker?.[list]?.forEach((tensor) => tensor.dispose());
      }
      const loader = controller?.inputLoader;
      if (loader?.tempPixelHandle)
        loader.backend?.disposeData(loader.tempPixelHandle.dataId);
      exposure.dispose();
      texture?.dispose();
      release(scene);
      if (!model.parent) release(model);
      env?.dispose();
      renderer?.dispose();
      renderer?.forceContextLoss();
    },
    { once: true },
  );
  renderer = new WebGLRenderer({ canvas, alpha: true, antialias: true });
  canvas.addEventListener("webglcontextlost", failure, { signal });
  const room = new RoomEnvironment(),
    pmrem = new PMREMGenerator(renderer);
  env = pmrem.fromScene(room);
  room.dispose();
  pmrem.dispose();
  scene.environment = env.texture;
  const key = new DirectionalLight(0xfff5e7, 1.45);
  key.position.set(1, 2, 3);
  scene.add(key, new HemisphereLight(0xfffaf6, 0xd8c9c4, 1));
  // Detection always receives the unmodified camera image.
  const background = makePlane();
  texture = new VideoTexture(video);
  background.material.uniforms.cameraFrame.value = texture;

  scene.add(background);
  function show(next) {
    if (next === state) return;
    state = next;
    anchor.visible = next !== "hidden";
    if (next === "hidden") controls?.lost();
    onTracking(next);
  }
  function loseCard() {
    fusion?.lose();
    show("hidden");
  }
  const track = video.srcObject?.getVideoTracks?.()[0];
  track?.addEventListener("mute", loseCard, { signal });
  const inputWidth = video.videoWidth,
    inputHeight = video.videoHeight;
  function resize() {
    video.width = video.videoWidth;
    video.height = video.videoHeight;
    renderer.setSize(video.width, video.height, false);
    if (controller) {
      const p = camera.projectionMatrix.fromArray(
        controller.getProjectionMatrix(),
      );
      if (video.width === inputHeight && video.height === inputWidth) {
        [p.elements[0], p.elements[5]] = [p.elements[5], p.elements[0]];
      }
      camera.projectionMatrixInverse.copy(p).invert();
    }
  }
  video.addEventListener("resize", resize, { signal });
  controller = new Controller({
    inputWidth,
    inputHeight,
    maxTrack: 1,
    warmupTolerance: 2,
    missTolerance: 2,
    // PoseFusion smooths the pose together with the gyroscope, so MindAR's own
    // filter is turned off: it would add lag that the gyroscope then can't undo.
    filterMinCF: 1000,
    filterBeta: 0,
    onUpdate: ({ type, worldMatrix }) => {
      if (signal.aborted) return;
      lastTick = performance.now();
      if (type !== "updateMatrix" || track?.muted || !worldMatrix || !fusion)
        return;
      // While MindAR rides out a few missed frames it repeats the old pose.
      // Only real sightings are fused; the gyroscope covers the gaps.
      if (!controller.trackingStates[0]?.isTracking) return;
      measured.fromArray(worldMatrix);
      fusion.measure(measured, orientation(frameTime, seen), frameTime, seconds());
    },
  });
  // Note when each camera frame is read, to pair it with the gyroscope, and
  // start MindAR's search from where the gyroscope says the sticker now is.
  const load = controller.inputLoader.loadInput.bind(controller.inputLoader);
  controller.inputLoader.loadInput = (input) => {
    const now = seconds();
    const target = controller.trackingStates?.[0];
    const sideways = video.width === inputHeight && video.height === inputWidth;
    if (target?.isTracking && target.currentModelViewTransform && !sideways) {
      const a = orientation(frameTime, before),
        b = orientation(now, after);
      if (a && b && cameraTurn(a, b, turn).angleTo(still) > 0.003)
        target.currentModelViewTransform = predictTransform(
          target.currentModelViewTransform,
          turn,
        );
    }
    frameTime = now;
    return load(input);
  };
  controller.worker.addEventListener("error", failure, { signal });
  resize();
  const {
    dimensions: [[width, height]],
  } = controller.addImageTargetsFromBuffer(buffer);
  const base = placeDish(model, item, width, height);
  const shadow = contactShadow(base.userData.footprint);
  base.add(shadow);
  // The printed sticker is 100 mm wide.
  fusion = new PoseFusion(width / 0.1);
  anchor.add(base);
  controls = tableControls(
    canvas,
    anchor,
    base,
    camera,
    signal,
    (side) => {
      // The shadow belongs on the table, not under a dish turned to face you.
      shadow.visible = !side;
      setInspecting(side);
    },
    { fixed: true },
  );
  controller.dummyRun(video);
  onTracking("hidden");
  lastTick = performance.now();
  watch = setInterval(() => {
    if (performance.now() - lastTick > 12000) failure();
  }, 2000);
  renderer.setAnimationLoop((time) => {
    if (signal.aborted) return;
    const now = seconds();
    show(fusion.pose(orientation(now, facing), now, anchor.matrix));
    if (anchor.visible) {
      anchor.matrixWorldNeedsUpdate = true;
      controls.update();
    }
    controls.tick(time);
    background.material.uniforms.gain.value = exposure.update(
      renderer,
      texture,
      "auto",
    );
    renderer.render(scene, camera);
  });
  controller.processVideo(video);
  return controls;
}
