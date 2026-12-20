import {
  Mesh,
  OrthographicCamera,
  PlaneGeometry,
  Scene,
  ShaderMaterial,
  Vector4,
  WebGLRenderTarget,
} from "three";

// Reduce the original camera texture to a single non-image reading on the GPU.
// Weight the center a little more than the perimeter. A small window or lamp
// should not prevent the rest of a dark room from being lifted.
export const meterShader = `
uniform sampler2D cameraFrame;
void main() {
  float sum = 0.0;
  float highlights = 0.0;
  float weight = 0.0;
  for (int y=0; y<8; y++) {
    for (int x=0; x<10; x++) {
      vec2 uv = (vec2(float(x),float(y))+0.5)/vec2(10.0,8.0);
      vec3 rgb = texture2D(cameraFrame,uv).rgb;
      float luminance = dot(rgb,vec3(0.2126,0.7152,0.0722));
      vec2 center = uv-0.5;
      float w = 1.0 - 1.6*dot(center,center);
      sum += w * min(luminance,0.76);
      highlights += w * smoothstep(0.72,0.95,max(rgb.r,max(rgb.g,rgb.b)));
      weight += w;
    }
  }
  gl_FragColor = vec4(sum/weight,highlights/weight,0.0,1.0);
}`;

export function clampGain(n) {
  return Math.max(1, Math.min(8, Number(n) || 1));
}

// Invert the background shader's highlight-preserving gain curve for a
// midtone. Never darken a bright scene. Back off when highlights fill the view.
export function targetGain(luminance, highlights) {
  const midtone = 0.48 - Math.min(0.1, highlights * 0.24);
  const level = Math.max(0.01, luminance);
  return clampGain((midtone * (1 - level)) / (level * (1 - midtone)));
}

export function smoothGain(current, target, milliseconds) {
  // Ease in exposure stops. Respond faster when walking into bright light.
  const delta = Math.log2(target / current);
  if (Math.abs(delta) < 0.025) return target === 1 ? 1 : current;
  const t = Math.min(150, Math.max(0, milliseconds));
  const mix = 1 - Math.exp(-t / (delta > 0 ? 320 : 155));
  return clampGain(current * 2 ** (delta * mix));
}

function createMeter() {
  const scene = new Scene();
  const quad = new Mesh(
    new PlaneGeometry(2, 2),
    new ShaderMaterial({
      uniforms: { cameraFrame: { value: null } },
      vertexShader: "void main(){gl_Position=vec4(position.xy,0.0,1.0);}",
      fragmentShader: meterShader,
      depthTest: false,
      depthWrite: false,
      toneMapped: false,
    }),
  );
  quad.frustumCulled = false;
  scene.add(quad);
  return {
    scene,
    quad,
    camera: new OrthographicCamera(-1, 1, 1, -1, 0, 1),
    target: new WebGLRenderTarget(1, 1, {
      depthBuffer: false,
      stencilBuffer: false,
    }),
    viewport: new Vector4(),
    reading: new Uint8Array(4),
  };
}

function measure(renderer, texture, meter) {
  const previous = renderer.getRenderTarget();
  const xr = renderer.xr.enabled;
  renderer.getViewport(meter.viewport);
  try {
    // Offscreen pass has its own 1x1 viewport. Issue the texture sample
    // synchronously, while the XR camera texture is still valid.
    renderer.xr.enabled = false;
    meter.quad.material.uniforms.cameraFrame.value = texture;
    renderer.setRenderTarget(meter.target);
    renderer.render(meter.scene, meter.camera);
    return renderer.readRenderTargetPixelsAsync(
      meter.target,
      0,
      0,
      1,
      1,
      meter.reading,
    );
  } finally {
    meter.quad.material.uniforms.cameraFrame.value = null;
    renderer.xr.enabled = xr;
    renderer.setRenderTarget(previous);
    renderer.setViewport(meter.viewport);
  }
}

export class AutoBrightness {
  constructor(source) {
    this.source = source;
    this.current = this.target = 1;
    this.nextSample = this.nextReport = 0;
    this.generation = 0;
    this.busy = false;
    this.failed = false;
  }

  sample(renderer, texture, time) {
    const token = this.generation;
    this.busy = true;
    this.nextSample = time + 160;
    const failure = () => {
      if (this.generation === token) {
        this.failed = true;
        this.nextReport = 0;
      }
      this.busy = false;
    };
    try {
      this.meter ??= createMeter();
      // Only weighted luminance and highlight coverage come back to JS.
      // Never retain the camera texture in a pending async callback.
      measure(renderer, texture, this.meter).then((reading) => {
        this.busy = false;
        if (this.generation !== token) return;
        if (!reading || reading[3] !== 255) return failure();
        this.target = targetGain(reading[0] / 255, reading[1] / 255);
      }, failure);
    } catch {
      failure();
    }
  }

  update(renderer, texture, setting, time = performance.now()) {
    const elapsed = time - (this.lastTime ?? time);
    this.lastTime = time;
    if (setting !== "auto") {
      if (this.automatic) {
        this.generation++;
        this.nextReport = this.nextSample = 0;
      }
      this.automatic = false;
      this.current = this.target = clampGain(setting);
      return this.current;
    }
    this.automatic = true;
    if (!this.failed && !this.busy && time >= this.nextSample)
      this.sample(renderer, texture, time);
    if (!this.failed)
      this.current = smoothGain(this.current, this.target, elapsed);
    if (time >= this.nextReport) {
      const value = this.current.toFixed(2);
      if (
        this.source.dataset.meterGain !== value ||
        this.failed !== this.wasFailed
      ) {
        this.source.dataset.meterGain = value;
        this.source.dataset.meterState = this.failed ? "unavailable" : "ready";
        this.source.dispatchEvent(new CustomEvent("meter-change"));
        this.wasFailed = this.failed;
      }
      this.nextReport = time + 180;
    }
    return this.current;
  }

  dispose() {
    this.generation++;
    this.meter?.target.dispose();
    this.meter?.quad.material.dispose();
    this.meter?.quad.geometry.dispose();
    delete this.source.dataset.meterGain;
    delete this.source.dataset.meterState;
  }
}
