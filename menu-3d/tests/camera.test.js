import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { Scene } from "three";
import {
  cameraFeatures,
  renderCameraFrame,
  clearCameraPass,
  supportsCameraPass,
} from "../src/services/cameraPass.js";
import { injectCameraPass } from "../camera-plugin.mjs";

test("WebXR integration targets installed viewer and only requests frame access on opt-in", () => {
  const source = fs.readFileSync(
    "node_modules/@google/model-viewer/lib/three-components/ARRenderer.js",
    "utf8",
  );
  const patched = injectCameraPass(source);
  assert.match(patched, /renderCameraFrame\(this.threeRenderer/);
  assert.match(patched, /clearCameraPass\(this.presentedScene\)/);
  assert.throws(() => injectCameraPass(""));
  const base = ["dom-overlay", "hit-test"];
  assert.deepEqual(cameraFeatures({ dataset: {} }, base), base);
  assert.deepEqual(cameraFeatures({ dataset: { brightAr: "on" } }, base), [
    ...base,
    "camera-access",
  ]);
  assert.equal(supportsCameraPass({}), false);
  assert(
    supportsCameraPass({
      XRWebGLBinding: { prototype: { getCameraImage() {} } },
      XRView: { prototype: { camera: null } },
    }),
  );
});
test("frame adjustment stays behind geometry, never retains a camera frame and recovers from missing data", () => {
  const scene = new Scene(),
    el = new EventTarget(),
    states = [];
  el.dataset = { brightAr: "on", cameraGain: "4" };
  el.addEventListener("camera-brightness", (e) => states.push(e.detail));
  scene.element = el;
  scene.getCamera = () => null;
  let plane,
    draws = 0;
  const texture = { sourceTexture: {} };
  const renderer = {
    xr: { getCameraTexture: () => texture },
    render(s) {
      draws++;
      if (s.children.length) {
        plane = s.children[0];
        assert.equal(plane.material.uniforms.cameraFrame.value, texture);
        assert.equal(plane.material.depthWrite, false);
        assert.equal(plane.material.depthTest, true);
        assert(plane.renderOrder < 0);
      }
    },
  };
  const view = { camera: {} };
  for (let i = 0; i < 30; i++) renderCameraFrame(renderer, scene, {}, 1);
  assert.deepEqual(states, ["unavailable"]);
  renderCameraFrame(renderer, scene, view, 1);
  assert.equal(plane.material.uniforms.gain.value, 4);
  assert.equal(plane.material.uniforms.cameraFrame.value, null);
  assert.equal(scene.children.length, 0);
  el.dataset.cameraGain = "8";
  renderCameraFrame(renderer, scene, view, 1);
  assert.equal(plane.material.uniforms.gain.value, 8);
  renderer.render = (s) => {
    assert.equal(s.children.length, 0);
  };
  el.dataset.cameraGain = "1";
  renderCameraFrame(renderer, scene, view, 1);
  clearCameraPass(scene);
  assert.deepEqual(states, ["unavailable", "ready", "idle"]);
  assert.equal(draws, 32);
  el.dataset.brightAr = "off";
  renderCameraFrame(renderer, scene, view, 1);
});
