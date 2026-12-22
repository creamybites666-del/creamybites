import { hasGLB } from "../services/ar";
import { lazy, Suspense, useCallback, useState } from "react";
import { Box, CircleHelp, Scan, ScanLine } from "lucide-react";
import LandingModel from "./LandingModel";
import Modal from "./Modal";
import { CardLink } from "./MarkerAR";
import { price } from "../services/menu";
import { canRender } from "../services/canRender";
const SoftwareDish = lazy(() => import("./SoftwareDish"));
import "./showcase.css";

const art = (name) => import.meta.env.BASE_URL + "featured/" + name + ".png";
export default function Showcase({ items }) {
  const slides = items.filter(hasGLB);
  const [chosen, choose] = useState(() =>
      new URLSearchParams(location.search).get("dish"),
    ),
    [panel, show] = useState(""),
    [zoom, setZoom] = useState(false);

  // QR links open the requested model in the same full-screen viewer.
  // Do not silently substitute another product for a missing model.
  const index = chosen ? slides.findIndex((x) => String(x.id) === chosen) : 0;
  const dish = slides[index];
  function select(n) {
    const id = String(slides[n].id);
    choose(id);
    const url = new URL(location.href);
    if (url.searchParams.has("dish")) {
      url.searchParams.set("dish", id);
      history.replaceState(history.state, "", url);
    }
    setZoom(false);
  }
  const strip = useCallback(
    (row) => {
      const node = row?.children[index];
      if (!node) return;
      row.scrollTo?.({
        left: node.offsetLeft + (node.offsetWidth - row.clientWidth) / 2,
        behavior: window.matchMedia?.("(prefers-reduced-motion: reduce)")
          .matches
          ? "instant"
          : "smooth",
      });
    },
    [index],
  );
  if (!dish)
    return (
      <main className="feature-start">
        <img src={art("wordmark")} alt="Creamy Bites" />
        <p role="status">3D not available</p>
        {slides.length > 0 && (
          <button className="pill" onClick={() => select(0)}>
            View available dishes
          </button>
        )}
      </main>
    );
  const Stage = canRender() ? LandingModel : SoftwareDish;
  const close = () => {
    show("");
    setZoom(false);
  };
  return (
    <main className="showcase">
      <div className="feature-shell">
        <div className="feature-page">
          <div className="feature-head">
            <button
              type="button"
              className="open-guide"
              aria-label="AR guide"
              onClick={() => show("guide")}
              aria-haspopup="dialog"
            >
              <CircleHelp />
              <span>AR guide</span>
            </button>
            <img
              className="featured-brand"
              src={art("wordmark")}
              alt="Creamy Bites"
            />
          </div>
          <div className="feature-copy" aria-live="polite">
            <h1 className={dish.name.length > 18 ? "long-name" : ""}>
              {dish.name}
            </h1>
            <div className="dish-meta">
              {dish.price != null && <strong>{price(dish.price)}</strong>}
              {dish.width_cm && <span>{dish.width_cm} cm wide</span>}
            </div>
          </div>
          <Suspense
            fallback={
              <div className="dessert-stage">
                <div className="stage-feedback" role="status">
                  Loading 3D…
                </div>
              </div>
            }
          >
            <Stage
              key={dish.id + ":" + dish.model_glb_url}
              dish={dish}
              onPhoto={() => show("photo")}
              paused={!!panel}
            >
              <div
                ref={strip}
                className="dish-strip"
                role="group"
                aria-label="Featured dishes"
              >
                {slides.map((option, i) => (
                  <button
                    key={option.id}
                    aria-label={option.name}
                    aria-pressed={i === index}
                    onClick={() => select(i)}
                  >
                    {option.image_url ? (
                      <img alt="" src={option.image_url} />
                    ) : (
                      <Box />
                    )}
                  </button>
                ))}
              </div>
            </Stage>
          </Suspense>
        </div>
      </div>
      {panel === "guide" && (
        <Modal title="AR guide" close={close}>
          <div className="ar-guide">
            <h2>AR guide</h2>
            <h3>
              <Scan /> AR View 1 · Tabletop
            </h3>
            <p>
              Aim down and move gently left and right. The preview follows your
              phone until the table is found. If scanning takes longer, pin the
              preview at an estimated distance or try Google AR.
            </p>
            <h3>
              <ScanLine /> AR View 2 · Cupcake sticker
            </h3>
            <img
              src={import.meta.env.BASE_URL + "marker/cupcake.webp"}
              alt="Cupcake table card"
              width="84"
              height="84"
            />
            <p>
              Lay the cupcake sticker flat and fit the whole image inside the
              scanner. Then walk all the way around: the dish stays on the
              sticker, even if the sticker slips out of view for a moment.
            </p>
            <CardLink />
            <p className="guide-note">
              Tap pause to stop the dish turning. Camera brightness adjusts
              automatically where supported.
            </p>
          </div>
        </Modal>
      )}
      {panel === "photo" && (
        <Modal title={dish.name + " photo"} close={close}>
          <div className="feature-photo">
            <h2>{dish.name}</h2>
            <button
              aria-label="Zoom photo"
              aria-pressed={zoom}
              onClick={() => setZoom(!zoom)}
            >
              <img alt={dish.name} src={dish.image_url} />
            </button>
            <button className="feature-zoom" onClick={() => setZoom(!zoom)}>
              {zoom ? "Zoom out" : "Zoom in"}
            </button>
          </div>
        </Modal>
      )}
    </main>
  );
}
