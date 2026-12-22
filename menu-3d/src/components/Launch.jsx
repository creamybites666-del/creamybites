import "./camera.css";
import { useEffect, useState } from "react";
import { dishLink, support } from "../services/ar";
import MarkerAR, { CardLink, StickerPrompt } from "./MarkerAR";
import Modal from "./Modal";
import { supportsCameraPass } from "../services/cameraPass";
import { imageARAvailable } from "../services/ar";
import AndroidAR from "./AndroidAR";
import { Scan, ScanLine } from "lucide-react";
export const android = /android/i.test(navigator.userAgent);
function PhoneHelp({ item, message, card }) {
  const link = dishLink(location.origin, item.id);
  const [qr, show] = useState("");
  const [copy, setCopy] = useState("");
  useEffect(() => {
    let active = true;
    import("qrcode")
      .then((q) =>
        q.default.toDataURL(link, {
          width: 420,
          margin: 4,
          errorCorrectionLevel: "M",
        }),
      )
      .then((data) => {
        if (active) show(data);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [link]);
  async function copyLink() {
    try {
      await navigator.clipboard.writeText(link);
      setCopy("Copied");
    } catch {
      setCopy("Select and copy the link below.");
    }
  }
  return (
    <section className="phone-help">
      {card ? <StickerPrompt example /> : <h3>Try AR on your phone</h3>}
      <p role="status">{message}</p>
      <div className="phone-row">
        {qr && (
          <img src={qr} alt={"Scan to open " + item.name + " on your phone"} />
        )}
        <div>
          <p>
            Scan the QR code with your phone, then tap{" "}
            <b>{card ? "AR View 2" : "AR View 1"}</b> to{" "}
            {card ? "scan the printed sticker." : "place the dish on a table."}
          </p>
          {card && (
            <div>
              <CardLink />
            </div>
          )}
          <button className="outlineBtn" onClick={copyLink}>
            {copy === "Copied" ? "Link copied" : "Copy dish link"}
          </button>
        </div>
      </div>
      {copy && copy !== "Copied" && (
        <label>
          {copy}
          <input readOnly value={link} onFocus={(e) => e.target.select()} />
        </label>
      )}
    </section>
  );
}
export function PhoneAction({ item, card = false }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        aria-haspopup="dialog"
        className={card ? "pill marker-button" : "pill surface-button"}
        onClick={() => setOpen(true)}
      >
        {card ? <ScanLine /> : <Scan />} {card ? "AR View 2" : "AR View 1"}
      </button>
      {open && (
        <Modal title="Open on your phone" close={() => setOpen(false)}>
          <PhoneHelp item={item} card={card} />
        </Modal>
      )}
    </>
  );
}

export default function Launch({ viewer, item, startCamera, children }) {
  const [tracking, setTracking] = useState(false);
  const [can, set] = useState(null),
    [failed, fail] = useState(false);
  useEffect(() => {
    const m = viewer.current;
    const check = () => set(m.canActivateAR);
    function status(e) {
      if (e.detail.status === "failed") fail(true);
      check();
    }
    const unavailable = () => fail(true);
    m.addEventListener("tabletop-error", unavailable);
    m.addEventListener("ar-status", status);
    check();
    const t = setInterval(check, 750);
    return () => {
      clearInterval(t);
      m.removeEventListener("tabletop-error", unavailable);
      m.removeEventListener("ar-status", status);
    };
  }, [viewer]);
  const secure = window.isSecureContext;
  const marker = imageARAvailable(window);
  const onAndroid = android && secure;
  const surface = secure && can;
  const ios =
    /iPad|iPhone|iPod/.test(navigator.userAgent) ||
    (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  const desktop = !android && !ios && secure;
  async function launch(bright) {
    fail(false);
    startCamera(bright);
    try {
      await viewer.current.activateAR();
    } catch {
      fail(true);
    }
  }
  return (
    <>
      <div className="ar-choices">
        {onAndroid && can !== null ? (
          <AndroidAR
            item={item}
            can={can}
            failed={failed}
            retry={() => fail(false)}
            onLaunch={launch}
          />
        ) : desktop && can === false ? (
          <PhoneAction item={item} />
        ) : (
          <button
            className="pill surface-button"
            disabled={!surface}
            onClick={() => launch(false)}
          >
            <Scan /> AR View 1
          </button>
        )}
        <span className="surface-label">
          {!secure
            ? "HTTPS required"
            : can === null
              ? "Checking…"
              : onAndroid || surface
                ? "Tabletop"
                : desktop
                  ? "Tabletop · On phone"
                  : "Surface unavailable"}
        </span>
        {desktop && !marker ? (
          <section className="marker-ar">
            <PhoneAction item={item} card />
            <span className="marker-label">Cupcake sticker · On phone</span>
          </section>
        ) : (
          <MarkerAR
            item={item}
            active={tracking}
            setActive={setTracking}
            available={marker}
            onSurface={
              surface && !failed
                ? () =>
                    launch(
                      onAndroid &&
                        supportsCameraPass(window) &&
                        window.self === window.top,
                    )
                : null
            }
          />
        )}
        {children}
        {!onAndroid && failed && (
          <p role="status">
            Surface placement couldn’t start. Check camera access or try the
            cupcake card.
          </p>
        )}
      </div>
      {!desktop && !onAndroid && !surface && !marker && can !== null && (
        <PhoneHelp item={item} message={support(secure, can, failed)} />
      )}
    </>
  );
}
