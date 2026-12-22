import { useEffect, useState } from "react";
import {
  MoveHorizontal,
  Scan,
  CheckCircle2,
  LocateFixed,
  Pin,
  Smartphone,
} from "lucide-react";
import SpinButton from "./SpinButton";
import { allowsMotion } from "../services/turntable";

const tips = {
  scan: ["Preview · Scanning table", "Aim down and move gently left and right"],
  help: [
    "Still scanning",
    "Try a textured spot or pin the preview at an estimated distance",
  ],
  steady: ["Hold steady", "Checking the tabletop"],
  near: ["Move back a little", "Keep the whole plate in view"],
  far: ["Move closer", "Aim away from the table edge"],
  level: ["Point down at the table", "Choose a flat, clear spot"],
  lost: ["Tracking paused", "Return to the same spot"],
};

export default function SurfaceGuide({ viewer, width }) {
  const [state, setState] = useState("");
  const [lost, setLost] = useState(false);
  const [help, setHelp] = useState(false);
  const [playing, setPlaying] = useState(allowsMotion);
  useEffect(() => {
    const el = viewer.current;
    let timer;
    const change = (e) => setState(e.detail);
    const tracking = (e) => setLost(e.detail.status === "not-tracking");
    function status(e) {
      clearTimeout(timer);
      setLost(false);
      setHelp(false);
      if (e.detail.status === "session-started") {
        setState("scan");
        timer = setTimeout(() => setHelp(true), 3500);
      } else if (e.detail.status === "object-placed") setState("placed");
      else {
        setState("");
        setPlaying(allowsMotion());
      }
    }
    el.addEventListener("ar-status", status);
    el.addEventListener("ar-tracking", tracking);
    el.addEventListener("tabletop-state", change);
    return () => {
      clearTimeout(timer);
      el.removeEventListener("ar-status", status);
      el.removeEventListener("ar-tracking", tracking);
      el.removeEventListener("tabletop-state", change);
    };
  }, [viewer]);
  if (!state) return null;
  const placed = (state === "placed" || state === "pinned") && !lost;
  const [title, tip] = placed
    ? state === "pinned"
      ? ["Preview pinned", "Estimated position · Reposition to scan again"]
      : ["Table found", Number(width).toFixed(2) + " cm wide · Drag to move"]
    : tips[lost ? "lost" : state === "scan" && help ? "help" : state] ||
      tips.scan;
  const Icon = placed ? CheckCircle2 : state === "scan" ? MoveHorizontal : Scan;
  return (
    <div className="surface-guide">
      {!placed && !lost && (
        <div
          className="surface-aim"
          data-steady={state === "steady"}
          aria-hidden="true"
        />
      )}
      <div className="camera-note" role="status" data-temporary={placed}>
        <Icon size={22} aria-hidden="true" />
        <div>
          <strong>{title}</strong>
          <span>{tip}</span>
        </div>
      </div>
      {!placed && (help || lost) && (
        <div className="lens-dock">
          {!lost && (
            <button
              type="button"
              className="spin-control interactive"
              onClick={() =>
                viewer.current.dispatchEvent(new CustomEvent("tabletop-pin"))
              }
            >
              <Pin size={18} aria-hidden="true" /> Pin preview
            </button>
          )}
          <button
            type="button"
            className="interactive"
            onClick={() =>
              viewer.current.dispatchEvent(new CustomEvent("tabletop-fallback"))
            }
          >
            <Smartphone size={18} aria-hidden="true" /> Try Google AR
          </button>
        </div>
      )}
      {placed && (
        <div className="lens-dock">
          <SpinButton
            playing={playing}
            toggle={() => {
              viewer.current.dispatchEvent(
                new CustomEvent("tabletop-spin", { detail: !playing }),
              );
              setPlaying(!playing);
            }}
          />
          <button
            type="button"
            className="surface-reposition interactive"
            onClick={() =>
              viewer.current.dispatchEvent(
                new CustomEvent("tabletop-reposition"),
              )
            }
          >
            <LocateFixed size={19} aria-hidden="true" /> Reposition
          </button>
        </div>
      )}
    </div>
  );
}
