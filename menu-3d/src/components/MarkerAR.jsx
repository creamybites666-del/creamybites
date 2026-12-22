import { flushSync } from "react-dom";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  ScanLine,
  X,
  RotateCcw,
  Box,
  Layers,
  Scan,
  CircleCheck,
} from "lucide-react";
import SpinButton from "./SpinButton";
import { allowsMotion } from "../services/turntable";
import { askForMotion } from "../services/poseFusion";

export function CardLink() {
  return (
    <a
      className="card-link"
      href={import.meta.env.BASE_URL + "marker/Creamy-Bites-Table-Card.pdf"}
      target="_blank"
      rel="noopener noreferrer"
    >
      Print table card (PDF)
    </a>
  );
}

function ScanFrame({ starting = false, children }) {
  return (
    <div className="card-frame" aria-hidden="true">
      <i />
      <i />
      <i />
      <i />
      {children}
      {!starting && <span className="scan-line" />}
    </div>
  );
}

export function StickerPrompt({ starting = false, example = false }) {
  const sticker = (
    <img
      src={import.meta.env.BASE_URL + "marker/cupcake.webp"}
      width="54"
      height="54"
      alt="Creamy Bites cupcake sticker"
    />
  );
  return (
    <div className="sticker-prompt">
      {example ? <ScanFrame>{sticker}</ScanFrame> : sticker}
      <div>
        <strong>Scan Creamy Bites</strong>
        <span>
          {example
            ? "Look for this cupcake sticker on your table."
            : starting
              ? "Starting scanner…"
              : "Fit the cupcake sticker inside the frame"}
        </span>
      </div>
    </div>
  );
}

function StickerScanner({ starting }) {
  return (
    <div className="sticker-scanner" role="status" aria-atomic="true">
      <StickerPrompt starting={starting} />
      <ScanFrame starting={starting} />
    </div>
  );
}

function Camera({ item, close, onSurface }) {
  // A periodic menu refresh should not restart a live camera session.
  const sessionItem = useRef(item);
  const controls = useRef(null);
  const [inspecting, setInspecting] = useState(false);
  const [playing, setPlaying] = useState(allowsMotion);
  const [phase, setPhase] = useState("permission");
  const [holding, setHolding] = useState(false);
  const found = phase === "found";
  const modal = useRef(),
    video = useRef(),
    canvas = useRef();
  useEffect(() => {
    const dialog = modal.current,
      feed = video.current;
    const abort = new AbortController(),
      { signal } = abort;
    let stream;
    dialog.showModal();
    const end = () => close("");
    const hide = () => {
      if (document.hidden) end();
    };
    const failure = (error) => {
      if (signal.aborted) return;
      close(
        error?.name === "NotAllowedError"
          ? "Allow camera access in your browser settings to try again. You can still rotate the dish in 3D."
          : "Image tracking couldn’t start. Try your phone’s browser or explore the dish in 3D.",
      );
    };
    const stop = (capture) => capture?.getTracks().forEach((t) => t.stop());
    document.addEventListener("visibilitychange", hide);
    window.addEventListener("pagehide", end);
    async function start() {
      const capture = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: {
          facingMode: { ideal: "environment" },
          width: { ideal: 960 },
          height: { ideal: 720 },
          frameRate: { ideal: 30 },
        },
      });
      if (signal.aborted) {
        stop(capture);
        return;
      }
      stream = capture;
      // A sharp sticker is found faster and from further away.
      const camera = capture.getVideoTracks()[0];
      if (camera?.getCapabilities?.().focusMode?.includes("continuous"))
        camera
          .applyConstraints({ advanced: [{ focusMode: "continuous" }] })
          .catch(() => {});
      stream.getVideoTracks()[0].addEventListener("ended", failure, { signal });
      feed.srcObject = stream;
      setPhase("starting");
      const timer = setTimeout(failure, 40000);
      signal.addEventListener("abort", () => clearTimeout(timer));
      const [, tracker] = await Promise.all([
        feed.play(),
        import("../services/markerTracker.js"),
      ]);
      if (signal.aborted) return;
      controls.current = await tracker.track({
        video: feed,
        canvas: canvas.current,
        item: sessionItem.current,
        signal,
        failure,
        onTracking(state) {
          if (signal.aborted) return;
          setPhase(state === "hidden" ? "scanning" : "found");
          setHolding(state === "holding");
        },
        setInspecting,
      });
      clearTimeout(timer);
    }
    start().catch(failure);
    return () => {
      abort.abort();
      stop(stream);
      feed.srcObject = null;
      document.removeEventListener("visibilitychange", hide);
      window.removeEventListener("pagehide", end);
      dialog.close();
    };
  }, [close]);
  return (
    <dialog
      className="marker-camera"
      ref={modal}
      aria-label={"Image AR for " + item.name}
      onCancel={(e) => {
        e.preventDefault();
        close("");
      }}
    >
      <video autoPlay playsInline muted ref={video} />
      <canvas ref={canvas} />
      <button
        className="camera-exit"
        type="button"
        aria-label="Return to 3D"
        onClick={() => close("")}
      >
        <X size={22} />
      </button>
      {phase === "permission" ? (
        <div className="camera-note" role="status">
          <ScanLine size={21} aria-hidden="true" />
          <strong>Allow camera access</strong>
        </div>
      ) : found && holding && !inspecting ? (
        <div className="camera-note" role="status">
          <ScanLine size={21} aria-hidden="true" />
          <div>
            <strong>Sticker out of view</strong>
            <span>The dish stays put. Point back at the sticker to lock it.</span>
          </div>
        </div>
      ) : found ? (
        <div
          className="camera-note"
          role="status"
          data-temporary="true"
          key={String(inspecting)}
        >
          <CircleCheck size={21} aria-hidden="true" />
          <div>
            <strong>{inspecting ? "Side view" : "Sticker found"}</strong>
            <span>
              {inspecting
                ? "Drag to tilt or turn"
                : "Walk around it, or drag to turn the dish"}
            </span>
          </div>
        </div>
      ) : (
        <StickerScanner starting={phase === "starting"} />
      )}
      <div className="table-actions">
        {found && (
          <div className="lens-dock">
            <SpinButton
              playing={playing}
              toggle={() => {
                controls.current?.setPlaying(!playing);
                setPlaying(!playing);
              }}
            />
            <button
              type="button"
              className="inspect-control"
              onClick={() =>
                controls.current?.mode(inspecting ? "table" : "side")
              }
            >
              {inspecting ? <Layers size={19} /> : <Box size={19} />}
              {inspecting ? "On table" : "Side view"}
            </button>
            <button
              type="button"
              aria-label="Reset dish"
              title="Reset dish"
              onClick={() => controls.current?.mode("reset")}
            >
              <RotateCcw size={19} />
            </button>
          </div>
        )}
        {onSurface && (
          <button
            type="button"
            className="surface-switch"
            title="Scan surface"
            aria-label="Scan surface"
            onClick={() => {
              flushSync(() => close(""));
              onSurface();
            }}
          >
            <Scan size={19} />
            <span className="switch-copy">Switch to tabletop</span>
          </button>
        )}
      </div>
    </dialog>
  );
}

export default function MarkerAR({
  item,
  active,
  setActive,
  available,
  onSurface,
}) {
  const [error, setError] = useState("");
  const close = useCallback(
    (message) => {
      setActive(false);
      setError(message);
    },
    [setActive],
  );
  return (
    <section className="marker-ar">
      <button
        className="pill marker-button"
        disabled={!available}
        onClick={() => {
          // iPhone only shares motion when asked from a tap.
          askForMotion();
          setError("");
          setActive(true);
        }}
      >
        <ScanLine /> AR View 2
      </button>
      <span className="marker-label">
        {available ? "Cupcake sticker" : "Camera unavailable"}
      </span>
      {error && <p role="alert">{error}</p>}
      {active && <Camera item={item} close={close} onSurface={onSurface} />}
    </section>
  );
}
