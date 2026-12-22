import { useEffect, useRef, useState } from "react";
import { Image, RotateCcw } from "lucide-react";
import { createRenderer, readServing } from "../services/software.js";
import AndroidAR from "./AndroidAR.jsx";
import { PhoneAction } from "./Launch";
import { cm, matches } from "../services/scale.js";

const initial = () => ({ angle: 0.49, tilt: 0.485, zoom: 1 });
const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

function listen(canvas, draw) {
  const view = initial();
  const fingers = new Map();
  let frame;
  const paint = () => {
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(() =>
      draw(view.angle, view.tilt, view.zoom, fingers.size > 0),
    );
  };
  const gap = () => {
    const [a, b] = [...fingers.values()];
    return b ? Math.hypot(a.x - b.x, a.y - b.y) : 0;
  };
  const move = (x, y) => {
    view.angle -= x * 0.012;
    view.tilt = clamp(view.tilt + y * 0.009, 0.06, 1.55);
    paint();
  };
  const zoom = (by) => {
    view.zoom = clamp(view.zoom * by, 0.65, 2.5);
    paint();
  };
  const reset = () => {
    Object.assign(view, initial());
    paint();
  };
  const end = (e) => {
    fingers.delete(e.pointerId);
    paint();
  };
  const events = {
    pointerdown(e) {
      fingers.set(e.pointerId, e);
      canvas.setPointerCapture(e.pointerId);
    },
    pointermove(e) {
      const last = fingers.get(e.pointerId);
      if (!last) return;
      const before = gap();
      fingers.set(e.pointerId, e);
      if (before > 0) zoom(gap() / before);
      else move(e.x - last.x, e.y - last.y);
    },
    pointercancel: end,
    pointerup: end,
    lostpointercapture: end,
    wheel(e) {
      e.preventDefault();
      zoom(e.deltaY < 0 ? 1.1 : 1 / 1.1);
    },
    keydown(e) {
      const step = {
        ArrowRight: [12, 0],
        ArrowLeft: [-12, 0],
        ArrowUp: [0, -12],
        ArrowDown: [0, 12],
      }[e.key];
      if (step) move(...step);
      else if (e.key === "+" || e.key === "=") zoom(1.1);
      else if (e.key === "-") zoom(1 / 1.1);
      else if (e.key === "Home") reset();
      else return;
      e.preventDefault();
    },
  };
  for (const [name, handler] of Object.entries(events))
    canvas.addEventListener(name, handler, { passive: false });
  const observer = new ResizeObserver(paint);
  observer.observe(canvas);
  paint();
  return {
    reset,
    stop() {
      observer.disconnect();
      cancelAnimationFrame(frame);
      for (const [name, handler] of Object.entries(events))
        canvas.removeEventListener(name, handler);
    },
  };
}

export default function SoftwareDish({ dish: item, onPhoto, children }) {
  const canvas = useRef(null);
  const controls = useRef(null);
  const [state, setState] = useState("loading");
  const [verifiedUrl, setVerifiedUrl] = useState(null);
  const [attempt, retry] = useState(0);
  useEffect(() => {
    const abort = new AbortController();
    const { signal } = abort;
    const start = async () => {
      setState("loading");
      const models = [
        ...new Set([item.android_glb_url, item.model_glb_url].filter(Boolean)),
      ];
      for (const url of models) {
        try {
          const serving = await readServing(
            new URL(url, location.href).href,
            signal,
          );
          if (signal.aborted) return;
          controls.current = listen(
            canvas.current,
            createRenderer(canvas.current, serving),
          );
          setVerifiedUrl(url);
          setState(matches(cm(serving.size), item) ? "ready" : "unverified");
          return;
        } catch {
          if (signal.aborted) return;
        }
      }
      setState("error");
    };
    start();
    return () => {
      abort.abort();
      controls.current?.stop();
      controls.current = null;
    };
  }, [
    item.android_glb_url,
    item.model_glb_url,
    item.width_cm,
    item.height_cm,
    item.depth_cm,
    attempt,
  ]);

  const ready = state === "ready" || state === "unverified";
  // A blocked WebGL context prevents WebXR. On Android the reference
  // launcher can still verify the public GLB and open native Scene Viewer.
  const nativeAndroid =
    window.isSecureContext && /android/i.test(navigator.userAgent);
  const actions =
    state === "ready" ? (
      <div className="ar-choices canvas-actions">
        {nativeAndroid ? (
          <AndroidAR
            key={verifiedUrl}
            item={{ ...item, android_glb_url: verifiedUrl }}
            can={false}
            failed={false}
            retry={() => {}}
          />
        ) : (
          <PhoneAction item={item} />
        )}
        <span className="surface-label">
          {nativeAndroid ? "Tabletop" : "Tabletop · On phone"}
        </span>
        <section className="marker-ar">
          <PhoneAction item={item} card />
          <span className="marker-label">Cupcake sticker</span>
        </section>
        {children}
      </div>
    ) : state === "unverified" ? (
      <p>AR unavailable until the serving size is verified.</p>
    ) : null;
  return (
    <>
      <div className="dessert-stage cpu-stage">
        <canvas
          ref={canvas}
          tabIndex={0}
          role="img"
          aria-label={
            item.name +
            " in 3D. Drag or use arrow keys to rotate. Use plus and minus to zoom."
          }
        />
        {state === "loading" && (
          <div className="stage-feedback" role="status">
            Loading 3D…
          </div>
        )}
        {state === "error" && (
          <div className="stage-feedback" role="alert">
            3D not available
            <button onClick={() => retry((x) => x + 1)}>Try again</button>
          </div>
        )}
        {ready && (
          <span className="stage-gesture">Drag to rotate · Pinch to zoom</span>
        )}
        <section className="feature-tools">
          {onPhoto && item.image_url && (
            <button aria-label="Photo" onClick={onPhoto}>
              <span>
                <Image size={20} />
              </span>
            </button>
          )}
          <button
            aria-label="Reset"
            onClick={() => controls.current?.reset()}
            disabled={!ready}
          >
            <span>
              <RotateCcw size={20} />
            </span>
          </button>
        </section>
      </div>
      {actions}
      {state !== "ready" && (
        <div
          className={state === "loading" ? "stage-pending" : "stage-inactive"}
        >
          {children}
        </div>
      )}
    </>
  );
}
