// Run Model Viewer's installed, production-patched phone renderer against the
// actual mobile meshes. Only the browser, XR sensors and WebGL draw are fakes.
import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { registerHooks } from "node:module";
import { pathToFileURL } from "node:url";
import {
  Box3,
  Frustum,
  Group,
  Matrix4,
  PerspectiveCamera,
  Raycaster,
  Scene,
  Vector2,
  Vector3,
} from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { injectCameraPass } from "../camera-plugin.mjs";

async function phoneRenderer() {
  // Load the same patched renderer as Vite, with only DOM dependencies stubbed.
  const entry = pathToFileURL(
    resolve(
      "node_modules/@google/model-viewer/lib/three-components/ARRenderer.js",
    ),
  ).href;
  const hooks = registerHooks({
    resolve(specifier, context, next) {
      if (context.parentURL === entry && specifier.startsWith("/src/"))
        return next(pathToFileURL(resolve("." + specifier)).href, context);
      return next(specifier, context);
    },
    load(url, context, next) {
      if (url === entry)
        return {
          format: "module",
          source: injectCameraPass(readFileSync(new URL(url), "utf8")),
          shortCircuit: true,
        };
      if (
        url.includes("/@google/model-viewer/lib/") &&
        /\/(environment|utilities|SmoothControls|XRMenuPanel)\.js$/.test(url)
      )
        return {
          format: "module",
          source:
            "export const $currentBackground=Symbol(),$currentEnvironmentMap=Symbol(),ChangeSource={},XRMenuPanel=class{},assertIsArCandidate=()=>{};",
          shortCircuit: true,
        };
      return next(url, context);
    },
  });
  try {
    return (await import(entry)).ARRenderer;
  } finally {
    hooks.deregister();
  }
}
const blank = () => {};
globalThis.requestAnimationFrame = (fn) => queueMicrotask(fn);
globalThis.self = globalThis;
globalThis.Image = class {};
globalThis.createImageBitmap = async () => ({
  width: 1,
  height: 1,
  close() {},
});
const items = JSON.parse(readFileSync("src/dishes.json")).items.filter(
  (x) => x.android_glb_url,
);
const ARRenderer = await phoneRenderer();
for (const item of items)
  test(
    "Phone render loop shows " +
      item.name +
      " before, during and after intermittent table detection",
    async () => {
      const { scene: dish } = await new GLTFLoader().parseAsync(
        Uint8Array.from(
          readFileSync(item.android_glb_url.replace(/^\/menu\//, "public/")),
        ).buffer,
        "",
      );
      const phone = new PerspectiveCamera(62, 390 / 820, 0.01, 100);
      phone.position.set(0, 0.36, 0.36);
      phone.lookAt(0, 0, 0);
      const overlay = Object.assign(new EventTarget(), {
        getBoundingClientRect: () => ({ width: 390, height: 820 }),
        classList: { add: blank, remove: blank },
      });
      const element = Object.assign(new EventTarget(), {
        loaded: true,
        shadowRoot: { querySelector: () => overlay },
        getCameraOrbit: () => ({ theta: 0.25 }),
        getBoundingClientRect: overlay.getBoundingClientRect,
        hasAttribute: (name) => name === "data-tabletop",
        dataset: { brightAr: "on", cameraGain: "2" },
      });
      const scene = Object.assign(new Scene(), {
        element,
        scenePivot: new Group(),
        target: new Group(),
        boundingBox: new Box3().setFromObject(dish, true),
        getCamera: () => phone,
        getTarget: () => scene.target.position.clone().negate(),
        setTarget: (x, y, z) => scene.target.position.set(-x, -y, -z),
        updateTarget: blank,
        jumpToGoal: blank,
        setShadowIntensity: blank,
        setShadowOffset: blank,
        queueShadowRender: blank,
        renderShadow: blank,
        setHotspotsVisibility: blank,
        queueRender: blank,
        setEnvironmentAndSkybox: blank,
        setSize: blank,
        setBackground: blank,
        orientHotspots: blank,
        yaw: 0,
      });
      scene.size = scene.boundingBox.getSize(new Vector3());
      scene.boundingSphere = { radius: scene.size.length() / 2 };
      scene.add(scene.scenePivot);
      scene.scenePivot.add(scene.target);
      scene.target.add(dish);
      const session = Object.assign(new EventTarget(), {
        interactionMode: "screen-space",
        visibilityState: "visible",
        requestReferenceSpace: async () => ({}),
        requestHitTestSource: async () => ({ cancel: blank }),
        end: async () => session.dispatchEvent(new Event("end")),
      });
      let frameCount = 0;
      const renderer = new ARRenderer({
        preRender: blank,
        threeRenderer: {
          xr: {
            getReferenceSpace: () => ({}),
            updateCamera: () => phone.updateMatrixWorld(),
            getCamera: () => phone,
            getBaseLayer: () => null,
            getCameraTexture: () => ({ sourceTexture: {} }),
          },
          render(frameScene, camera) {
            frameScene.updateMatrixWorld(true);
            const frustum = new Frustum().setFromProjectionMatrix(
              new Matrix4().multiplyMatrices(
                camera.projectionMatrix,
                camera.matrixWorldInverse,
              ),
            );
            let meshes = 0;
            frameScene.traverseVisible((obj) => {
              if (
                obj.isMesh &&
                obj.material?.isMeshStandardMaterial &&
                frustum.intersectsObject(obj)
              )
                meshes++;
            });
            assert(meshes > 0, "no food geometry in frame " + frameCount);
            if ([0, 40, 100, 299, 304, 305].includes(frameCount)) {
              const ray = new Raycaster();
              ray.setFromCamera(new Vector2(0, 0), camera);
              assert(
                ray.intersectObject(dish, true).length,
                "camera center misses the actual food mesh",
              );
            }
            frameCount++;
          },
        },
      });
      renderer.resolveARSession = async () => session;
      const hit = {
        getPose: () => ({ transform: { matrix: new Matrix4().elements } }),
      };
      const frame = {
        session,
        getViewerPose: () => ({ views: [{ camera: {} }] }),
        getHitTestResults: () => [],
      };
      await renderer.present(scene);
      try {
        for (let i = 0; i < 300; i++) {
          phone.position.x = 0.06 * Math.sin(i / 20);
          renderer.onWebXRFrame(i * 33, frame);
        }
        assert.equal(frameCount, 300);
        assert(!renderer.placementComplete);
        phone.position.x = 0;
        for (let i = 0; i < 5; i++) {
          frame.getHitTestResults = () => (i % 2 ? [] : [hit]);
          renderer.onWebXRFrame((300 + i) * 33, frame);
        }
        assert(renderer.placementComplete);
        assert(scene.scenePivot.position.length() < 1e-6);
        assert(Math.abs(new Box3().setFromObject(dish, true).min.y) < 0.0001);
        assert.deepEqual(scene.scenePivot.scale.toArray(), [1, 1, 1]);
        phone.position.x = 0.03;
        renderer.onWebXRFrame(305 * 33, frame);
        assert(scene.scenePivot.position.length() < 1e-6);
        element.dispatchEvent(new Event("tabletop-reposition"));
        frame.getHitTestResults = () => [];
        renderer.onWebXRFrame(306 * 33, frame);
        assert(!renderer.placementComplete && scene.scenePivot.visible);
        assert.equal(frameCount, 307);
      } finally {
        await renderer.stopPresenting();
      }
      assert.equal(renderer.tabletop, null);
      assert.equal(scene.scenePivot.visible, true);
    },
  );
