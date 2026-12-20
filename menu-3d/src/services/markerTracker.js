import { AutoBrightness } from "./autoBrightness.js";
import { tableControls } from "./tablePlacement.js";
import {
  Box3,
  Vector3,
  Group,
  Scene,
  PerspectiveCamera,
  WebGLRenderer,
  VideoTexture,
  PMREMGenerator,
  HemisphereLight,
  DirectionalLight,
} from "three";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { matches, cm } from "./scale.js";
import { makePlane } from "./cameraPass.js";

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
  return base;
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
    lastTick = performance.now(),
    watch;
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
  let lastPose = 0;
  function loseCard() {
    anchor.visible = false;
    controls?.lost();
    onTracking(false);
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
    missTolerance: 4,
    onUpdate: ({ type, worldMatrix }) => {
      if (signal.aborted) return;
      lastTick = performance.now();
      if (type !== "updateMatrix" || track?.muted) return;
      if (anchor.visible !== !!worldMatrix) onTracking(!!worldMatrix);
      anchor.visible = !!worldMatrix;
      if (worldMatrix) {
        lastPose = lastTick;
        anchor.matrix.fromArray(worldMatrix);
        anchor.matrixWorldNeedsUpdate = true;
        controls?.update();
      } else controls?.lost();
    },
  });
  controller.worker.addEventListener("error", failure, { signal });
  resize();
  const {
    dimensions: [[width, height]],
  } = controller.addImageTargetsFromBuffer(buffer);
  const base = placeDish(model, item, width, height);
  anchor.add(base);
  controls = tableControls(
    canvas,
    anchor,
    base,
    camera,
    signal,
    setInspecting,
    { fixed: true },
  );
  controller.dummyRun(video);
  onTracking(false);
  lastTick = performance.now();
  watch = setInterval(() => {
    if (performance.now() - lastTick > 12000) failure();
  }, 2000);
  renderer.setAnimationLoop((time) => {
    if (signal.aborted) return;
    if (anchor.visible && performance.now() - lastPose > 600) loseCard();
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
