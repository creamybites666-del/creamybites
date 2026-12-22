import { AutoBrightness } from "./autoBrightness.js";
import { Mesh, PlaneGeometry, ShaderMaterial } from "three";

// Keep the device-provided texture on the GPU and use it only in its XR frame.
// The camera plane is drawn behind all geometry, without modifying depth,
// scene lighting, hit testing, the mobile GLB or the native AR viewers.
const passes = new WeakMap();
export function supportsCameraPass(host) {
  return (
    typeof host.XRWebGLBinding?.prototype?.getCameraImage === "function" &&
    !!host.XRView?.prototype &&
    "camera" in host.XRView.prototype
  );
}
export function cameraFeatures(element, original) {
  return element.dataset.brightAr === "on"
    ? [...original, "camera-access"]
    : original;
}
export const vertexShader = `
varying vec2 screenUV;
void main(){
  screenUV=uv;
  gl_Position=vec4(position.xy, 0.999, 1.0);
}`;
export const fragmentShader = `
uniform sampler2D cameraFrame;
uniform float gain;
varying vec2 screenUV;
void main(){
  vec3 color=texture2D(cameraFrame,screenUV).rgb;
  // Raise shadows with a smooth highlight rolloff. 1 is identity.
  float peak=max(color.r,max(color.g,color.b));
  float scale=gain/(1.0+(gain-1.0)*peak);
  gl_FragColor=vec4(color*scale,1.0);
}`;
export function makePlane() {
  const mesh = new Mesh(
    new PlaneGeometry(2, 2),
    new ShaderMaterial({
      vertexShader,
      fragmentShader,
      uniforms: { cameraFrame: { value: null }, gain: { value: 1 } },
      depthWrite: false,
      depthTest: false,
      toneMapped: false,
    }),
  );
  mesh.frustumCulled = false;
  mesh.renderOrder = -1000000;
  mesh.raycast = () => {};
  return mesh;
}
function notify(el, pass, status) {
  if (pass.status === status) return;
  pass.status = status;
  el.dispatchEvent(new CustomEvent("camera-brightness", { detail: status }));
}
export function clearCameraPass(scene) {
  if (!scene) return;
  const pass = passes.get(scene);
  if (!pass) return;
  pass.exposure?.dispose();
  pass.mesh?.geometry.dispose();
  pass.mesh?.material.dispose();
  passes.delete(scene);
  notify(scene.element, pass, "idle");
}
export function renderCameraFrame(renderer, scene, view, viewCount) {
  const el = scene.element;
  const draw = () => renderer.render(scene, scene.getCamera());
  if (el.dataset.brightAr !== "on") return draw();
  let pass = passes.get(scene);
  if (!pass) {
    pass = { missing: 0 };
    passes.set(scene, pass);
  }
  let texture;
  try {
    const camera = viewCount === 1 ? view.camera : null;
    if (camera) texture = renderer.xr.getCameraTexture(camera);
  } catch {
    texture = null;
  }
  if (!texture?.sourceTexture) {
    if (++pass.missing >= 25) notify(el, pass, "unavailable");
    return draw();
  }
  pass.missing = 0;
  notify(el, pass, "ready");
  const exposure = (pass.exposure ??= new AutoBrightness(el));
  const gain = exposure.update(renderer, texture, el.dataset.cameraGain);
  if (gain <= 1) return draw();
  const plane = (pass.mesh ??= makePlane());
  // Also honor existing dish depth if a device sorts the camera quad last.
  plane.material.depthTest = true;
  plane.material.uniforms.cameraFrame.value = texture;
  plane.material.uniforms.gain.value = gain;
  scene.add(plane);
  try {
    draw();
  } finally {
    scene.remove(plane);
    plane.material.uniforms.cameraFrame.value = null;
  }
}
