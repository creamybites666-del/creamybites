import { createRoot } from "react-dom/client";
import { useState, useEffect } from "react";
import "./style.css";
import Dashboard from "./components/Dashboard";
import { request } from "./services/hosted";

function Admin() {
  const [staff, setStaff] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    request("admin/me").then(data => setStaff(!!data.admin)).catch(e => {
      setStaff(false);
      setError(e.message);
    });
  }, []);
  async function authenticate(event) {
    event.preventDefault();
    const body = staff ? {} : Object.fromEntries(new FormData(event.currentTarget));
    setBusy(true);
    setError("");
    try {
      const data = await request(staff ? "admin/logout" : "admin/login", body);
      setStaff(!!data.admin);
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <main className="wrap staff">
      <div className="row flex-wrap py-6">
        <a className="brand" href="/menu">Creamy Bites</a>
        <a href="/admin">Games admin</a>
        {staff && <button disabled={busy} onClick={authenticate}>Sign out</button>}
      </div>
      {error && <p role="alert">{error}</p>}
      {staff === null ? <p>Checking staff access…</p> : staff ? <Dashboard /> : (
        <form className="panel" onSubmit={authenticate}>
          <h2>Staff sign in</h2>
          <label>Username<input required name="username" autoComplete="username" autoCapitalize="none" /></label>
          <label>Password<input required name="password" type="password" autoComplete="current-password" /></label>
          <button className="pill" disabled={busy}>Sign in</button>
        </form>
      )}
    </main>
  );
}
createRoot(document.querySelector("#root")).render(<Admin />);
