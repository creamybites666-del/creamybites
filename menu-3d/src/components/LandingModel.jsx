import SurfaceGuide from "./SurfaceGuide";
import useDishAsset from "./useDishAsset";
import Launch, { android } from "./Launch";
import { modes } from "../services/ar";
import { cm, matches } from "../services/scale";
import { useEffect, useRef, useState } from "react";
import { Box, Image as Picture, RotateCcw } from "lucide-react";

const orbit = "28deg 62deg 100%";

export default function LandingModel({ dish, onPhoto, paused, children }) {
  const viewer = useRef(null);
  const [bounds, measure] = useState(null);
  const [attempt, retry] = useState(0);
  const [status, setStatus] = useState("loading");
  const [percent, setPercent] = useState(0);
  const [turn, setTurn] = useState(
    () => !window.matchMedia?.("(prefers-reduced-motion: reduce)").matches,
  );

  const { src, arItem, onMobileError } = useDishAsset(dish, android);
  useEffect(() => {
    const el = viewer.current;
    let active = true;
    const error = () => {
      if (!active) return;
      if (onMobileError) {
        setStatus("loading");
        setPercent(0);
        onMobileError(src);
      } else setStatus("error");
    };
    const timeout = setTimeout(error, 90000);
    function loaded() {
      clearTimeout(timeout);
      measure(cm(el.getDimensions()));
      setStatus("ready");
    }
    function progress(e) {
      setPercent(Math.round(e.detail.totalProgress * 100));
    }
    function interaction(e) {
      if (e.detail?.source === "user-interaction") setTurn(false);
    }
    el.addEventListener("load", loaded);
    el.addEventListener("progress", progress);
    el.addEventListener("error", error);
    el.addEventListener("camera-change", interaction);
    async function start() {
      if (!window.customElements.get("model-viewer"))
        await import("@google/model-viewer");
      if (active) el.src = src;
    }
    start().catch(error);
    return () => {
      active = false;
      clearTimeout(timeout);
      el.removeEventListener("load", loaded);
      el.removeEventListener("progress", progress);
      el.removeEventListener("error", error);
      el.removeEventListener("camera-change", interaction);
    };
  }, [src, onMobileError, attempt]);

  function reset() {
    const el = viewer.current;
    setTurn(false);
    el.resetTurntableRotation();
    el.cameraOrbit = orbit;
    el.cameraTarget = "auto auto auto";
    el.fieldOfView = "auto";
    el.jumpCameraToGoal();
  }
  return (
    <>
      <div className="dessert-stage">
        <model-viewer
          key={src + ":" + attempt}
          ref={viewer}
          ar={true}
          ar-modes={android ? "webxr" : modes(dish)}
          ios-src={android ? undefined : dish.model_usdz_url || undefined}
          data-tabletop={android ? "" : undefined}
          ar-placement="floor"
          ar-scale="fixed"
          data-camera-gain="auto"
          alt={dish.name + " in 3D. Drag to rotate, pinch to zoom."}
          camera-controls=""
          touch-action="pan-y"
          loading="eager"
          reveal="auto"
          interaction-prompt="none"
          camera-orbit={orbit}
          min-camera-orbit="auto 5deg auto"
          max-camera-orbit="auto 90deg auto"
          environment-image="neutral"
          shadow-intensity="1"
          shadow-softness="0.9"
          auto-rotate={turn && !paused ? "" : undefined}
          rotation-per-second="12deg"
          auto-rotate-delay="500"
          onPointerDown={() => setTurn(false)}
        >
          <span slot="progress-bar" />
          <span slot="ar-button" hidden />
          {android && <SurfaceGuide viewer={viewer} width={dish.width_cm} />}
        </model-viewer>
        {status === "loading" && (
          <div className="stage-feedback" role="status">
            <Box />
            Loading 3D · {percent}%<progress max="100" value={percent} />
          </div>
        )}
        {status === "error" && (
          <div className="stage-feedback" role="alert">
            3D not available
            <button
              onClick={() => {
                setStatus("loading");
                setPercent(0);
                retry((n) => n + 1);
              }}
            >
              Try again
            </button>
          </div>
        )}
        {status === "ready" && (
          <span className="stage-gesture">Drag to rotate · Pinch to zoom</span>
        )}
        <div className="feature-tools">
          {dish.image_url && (
            <button aria-label="Photo" title="View photo" onClick={onPhoto}>
              <span>
                <Picture />
              </span>
              Photo
            </button>
          )}
          <button
            aria-label="Reset"
            title="Reset view"
            onClick={reset}
            disabled={status !== "ready"}
          >
            <span>
              <RotateCcw />
            </span>
            Reset
          </button>
        </div>
      </div>
      {status === "ready" && bounds && matches(bounds, dish) ? (
        <Launch
          item={arItem}
          viewer={viewer}
          startCamera={(bright) => {
            setTurn(false);
            viewer.current.dataset.brightAr = bright ? "on" : "off";
          }}
        >
          {children}
        </Launch>
      ) : (
        <>
          {status === "ready" && (
            <p>AR unavailable until the serving size is verified.</p>
          )}
          <div
            className={
              status === "loading" ? "stage-pending" : "stage-inactive"
            }
          >
            {children}
          </div>
        </>
      )}
    </>
  );
}
