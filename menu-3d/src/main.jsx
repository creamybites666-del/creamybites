import { createRoot } from "react-dom/client";
import "./style.css";
import Showcase from "./components/Showcase";
import { items } from "./dishes.json";
import { request } from "./services/hosted";

const root = createRoot(document.querySelector("#root"));
async function refresh() {
  const data = await request("menu").catch(() => null);
  root.render(<Showcase items={data?.items ?? items} />);
}
refresh();
document.addEventListener("visibilitychange", () => { if (!document.hidden) refresh(); });
