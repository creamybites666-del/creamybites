import { useEffect, useState } from "react";
import { supportsCameraPass } from "../services/cameraPass";
import { Scan } from "lucide-react";
import { nativeLink, publicGlb } from "../services/ar";

const issue = {
  restricted:
    "Scene Viewer received a sign-in page or access denial instead of the model. The café needs to publish this file at a public model URL.",
  unreachable:
    "Couldn’t verify the model download for Scene Viewer. Check your connection and try again.",
  invalid:
    "The download did not return a valid GLB file. The café needs to check the model URL.",
};
export default function AndroidAR({ item, can, failed, onLaunch, retry }) {
  const [state, setState] = useState("checking");
  const [returned, setReturned] = useState(location.hash === "#ar-unavailable");
  const [attempt, setAttempt] = useState(0);
  const [launched, setLaunched] = useState(false);
  const link = nativeLink(location.origin, item);
  const web = can && !failed;
  const embedded =
    /; wv\)|FBAN|Instagram|Line\//i.test(navigator.userAgent) ||
    window.self !== window.top;
  const bright = supportsCameraPass(window) && !embedded;
  useEffect(() => {
    if (web) return;
    let live = true;
    const hash = () => setReturned(location.hash === "#ar-unavailable");
    window.addEventListener("hashchange", hash);
    if (link && !embedded) {
      setState("checking");
      publicGlb(item.android_glb_url || item.model_glb_url).then((status) => {
        if (live) setState(status);
      });
    } else setState("unreachable");
    return () => {
      live = false;
      window.removeEventListener("hashchange", hash);
    };
  }, [item.android_glb_url, item.model_glb_url, attempt, embedded, link, web]);
  function check() {
    if (location.hash === "#ar-unavailable")
      history.replaceState(null, "", location.pathname + location.search);
    setReturned(false);
    setLaunched(false);
    setAttempt((n) => n + 1);
    retry();
  }
  if (embedded && !web)
    return (
      <>
        <button className="pill surface-button" disabled>
          <Scan /> AR View 1
        </button>
        <p role="status">
          Open this page in Chrome using your app’s menu. Embedded browsers can
          block camera placement.
        </p>
      </>
    );
  return (
    <section className="android-ar">
      {!web && (state !== "ready" || returned) && (
        <button className="pill surface-button" disabled>
          <Scan /> AR View 1
        </button>
      )}
      {web && (
        <>
          <button
            className="pill surface-button"
            onClick={() => onLaunch(bright)}
          >
            <Scan /> AR View 1
          </button>
          {bright && <p>Camera frames stay on your phone and aren’t saved.</p>}
        </>
      )}
      {(web || (state === "ready" && !returned)) && (
        <p className="surface-help">
          Aim at a clear spot on the table and move your phone slowly from side
          to side.
        </p>
      )}
      {!web && failed && state === "ready" && !returned && (
        <p role="status">
          Tap AR View 1 to open Google Scene Viewer.
          {can && (
            <button className="retry-browser" type="button" onClick={check}>
              Retry in browser
            </button>
          )}
        </p>
      )}
      {!web && state === "checking" && (
        <p role="status">Checking the Android model download…</p>
      )}
      {!web && state === "ready" && !returned && !embedded && (
        <a
          className="pill surface-button"
          href={link}
          onClick={() => setLaunched(true)}
        >
          <Scan />
          AR View 1
        </a>
      )}
      {!web && returned && (
        <p role="status">
          Google Play Services for AR didn’t open. Check for updates and confirm
          your device is supported.
        </p>
      )}
      {!web && issue[state] && (
        <p role="status">{issue[state]} You can still rotate the dish in 3D.</p>
      )}
      {!web && (launched || returned || issue[state]) && (
        <div className="mt-3">
          <p>
            {launched && !returned
              ? "If the blue cube keeps spinning, return to Chrome and check Google Play Services for AR. "
              : ""}
          </p>
          <div className="flex flex-wrap gap-3 mt-3">
            <button className="outlineBtn" onClick={check}>
              Check again
            </button>
            <a
              className="outlineBtn"
              href="https://play.google.com/store/apps/details?id=com.google.ar.core"
              target="_blank"
              rel="noreferrer"
            >
              Check AR services
            </a>
          </div>
        </div>
      )}
      {!web && (
        <details className="mt-3">
          <summary>AR diagnostics</summary>
          <p>
            Chrome WebXR ·{" "}
            {web ? "Available" : failed ? "Launch failed" : "Unavailable"}
            <br />
            Scene Viewer file · {state}
            <br />
            Android AR services · {returned ? "Did not launch" : "Not verified"}
          </p>
        </details>
      )}
    </section>
  );
}
