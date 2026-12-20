import { useState, useEffect } from "react";
import { readMenu, remove, write } from "../services/manage";
import { price } from "../services/menu";
import Editor from "./Editor";
import { Trash2, Plus } from "lucide-react";
export default function Dashboard() {
  const [data, set] = useState(),
    [error, fail] = useState(""),
    [food, tab] = useState(true),
    [edit, open] = useState(null),
    [busy, wait] = useState(false);
  async function refresh() {
    wait(true);
    fail("");
    try {
      set(await readMenu());
    } catch (err) {
      fail(err.message);
    } finally {
      wait(false);
    }
  }
  useEffect(() => {
    refresh();
  }, []);
  const items = data?.items || [],
    categories = data?.categories || [],
    available = items.filter((i) => i.is_available).length;
  async function act(r, del) {
    const table = food ? "food_items" : "categories",
      flag = food ? "is_available" : "is_active";
    if (del && !food && items.some((i) => i.category_id === r.id))
      return fail("Move or delete the dishes in this category first.");
    if (del && !confirm("Delete “" + r.name + "”? This cannot be undone."))
      return;
    wait(true);
    try {
      if (del) await remove(table, r.id);
      else await write(table, r.id, { [flag]: !r[flag] });
      await refresh();
    } catch (e) {
      fail(e.message);
      wait(false);
    }
  }
  if (edit)
    return (
      <Editor
        food={food}
        categories={categories}
        record={edit}
        cancel={() => open(null)}
        done={() => {
          open(null);
          refresh();
        }}
      />
    );
  return (
    <>
      <div className="row">
        <h2>Menu dashboard</h2>
        <button disabled={busy} onClick={refresh}>
          Refresh
        </button>
      </div>
      {error && <p role="alert">{error}</p>}
      {busy && <p role="status">Updating menu…</p>}
      {data && (
        <>
          <section className="stats">
            {Object.entries({
              Categories: categories.length,
              Dishes: items.length,
              Available: available,
              Unavailable: items.length - available,
            }).map(([key, n]) => (
              <div key={key}>
                {key}
                <h2>{n}</h2>
              </div>
            ))}
          </section>
          <div className="row flex-wrap">
            <div className="flex gap-3">
              {["Dishes", "Categories"].map((s, i) => (
                <button
                  key={s}
                  className="outlineBtn"
                  aria-pressed={food === !i}
                  onClick={() => {
                    tab(!i);
                    fail("");
                  }}
                >
                  {s}
                </button>
              ))}
            </div>
            <button
              className="pill"
              disabled={busy}
              onClick={() => {
                if (food && !categories.length) tab(false);
                open({});
              }}
            >
              <Plus size={17} />
              {food && categories.length ? "Add dish" : "Add category"}
            </button>
          </div>
          {!(food ? items : categories).length && (
            <p className="py-8">
              {categories.length
                ? "Add your first dish."
                : "Create a category to get started."}
            </p>
          )}
          {(food ? items : categories).map((r) => (
            <div className="entry row" key={r.id}>
              {r.image_url && <img src={r.image_url} alt="" />}
              <div className="flex-1">
                <b>{r.name}</b>
                <p>
                  {food
                    ? (r.price == null ? "Ask for price" : price(r.price)) +
                      " · " +
                      categories.find((c) => c.id === r.category_id)?.name
                    : "Order " + r.display_order}
                </p>
              </div>
              <button
                disabled={busy}
                className="outlineBtn"
                onClick={() => act(r, false)}
              >
                {food
                  ? r.is_available
                    ? "Available"
                    : "Unavailable"
                  : r.is_active
                    ? "Active"
                    : "Inactive"}
              </button>
              {food &&
                r.model_glb_url &&
                r.is_available &&
                categories.some(
                  (c) => c.id === r.category_id && c.is_active,
                ) && (
                  <a
                    href={"/menu?dish=" + encodeURIComponent(r.id)}
                    target="_blank"
                    rel="noreferrer"
                  >
                    View
                  </a>
                )}
              <button disabled={busy} onClick={() => open(r)}>
                Edit
              </button>
              <button
                className="round"
                disabled={busy}
                aria-label={"Delete " + r.name}
                onClick={() => act(r, true)}
              >
                <Trash2 />
              </button>
            </div>
          ))}
        </>
      )}
    </>
  );
}
