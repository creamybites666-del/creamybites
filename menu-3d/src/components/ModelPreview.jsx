import { useEffect, useRef, useState } from "react";
import { Rotate3D } from "lucide-react";

export default function ModelPreview({ info, thumbnail }) {
  const viewer = useRef(null);
  const [status, setStatus] = useState("loading");
  useEffect(() => {
    const el = viewer.current;
    const url = URL.createObjectURL(info.file);
    let active = true;
    function error() {
      if (active) {
        setStatus("failed");
        thumbnail.current = null;
      }
    }
    function loaded() {
      if (!active) return;
      setStatus("ready");
      thumbnail.current = async () => {
        const blob = await el.toBlob({ mimeType: "image/png" });
        if (!blob?.size) throw Error("Add a food photo to save this dish.");
        return new File([blob], "dish.png", { type: "image/png" });
      };
    }
    el.addEventListener("load", loaded);
    el.addEventListener("error", error);
    async function start() {
      if (!customElements.get("model-viewer"))
        await import("@google/model-viewer");
      if (active) el.src = url;
    }
    start().catch(error);
    return () => {
      active = false;
      thumbnail.current = null;
      el.removeEventListener("load", loaded);
      el.removeEventListener("error", error);
      URL.revokeObjectURL(url);
    };
  }, [info, thumbnail]);
  return (
    <section className="model-review">
      <model-viewer
        ref={viewer}
        camera-controls=""
        touch-action="pan-y"
        loading="eager"
        interaction-prompt="none"
        camera-orbit="28deg 62deg 100%"
        shadow-intensity="0.8"
        alt="Preview of the selected dish"
      />
      <div>
        <strong>{info.source || info.file.name}</strong>
        <p>
          {info.textures != null
            ? info.textures +
              " texture" +
              (info.textures === 1 ? "" : "s") +
              " · "
            : ""}
          {(info.file.size / 1048576).toFixed(2)} MB GLB
        </p>
        {status === "ready" ? (
          <p className="center">
            <Rotate3D size={18} />
            Drag to check the model
          </p>
        ) : status === "loading" ? (
          <p role="status">Opening preview…</p>
        ) : (
          <p role="alert">
            Preview unavailable. Add a food photo before saving.
          </p>
        )}
      </div>
    </section>
  );
}
