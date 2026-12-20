import ModelPreview from "./ModelPreview";
import { useRef, useState } from "react";
import { write } from "../services/manage";
import { upload, discard } from "../services/upload";
import { axes, format, matches } from "../services/scale";
const fields = {
  model_glb_url: ["glb", "3D model · GLB or ZIP", "food-models/glb"],
  image_url: ["image", "Food photo (optional)", "food-images"],
  model_usdz_url: ["usdz", "USDZ for iPhone (optional)", "food-models/usdz"],
};
const image = "image/png,image/jpeg,image/webp";
export default function Editor({ record: r, food, categories, done, cancel }) {
  const form = useRef(),
    thumbnail = useRef(null),
    [width, setWidth] = useState(r.width_cm ?? ""),
    [checked, change] = useState({}),
    [busy, wait] = useState(""),
    [error, fail] = useState(""),
    [drop, clear] = useState(false);
  const model = checked.model_glb_url;
  const size = model
    ? model.size.map((n) => (n * Number(width)) / model.size[0])
    : axes.map((k) => r[k]);
  const files = food
    ? fields
    : { image_url: ["image", "Category image (optional)", "categories"] };
  async function select(e, key, kind) {
    const file = e.target.files[0];
    const next = { ...checked };
    delete next[key];
    if (kind === "glb") setWidth(r.width_cm ?? "");
    change(next);
    fail("");
    if (!file) return;
    wait(
      (/\.zip$/i.test(file.name)
        ? "Packing model and textures from "
        : "Checking ") +
        file.name +
        "…",
    );
    try {
      const { inspect } = await import("../services/inspect");
      const info = await inspect(file, kind);
      change({ ...next, [key]: info });
      if (kind === "glb")
        setWidth(info.unitless ? "" : info.size[0].toFixed(2));
      if (kind === "usdz") clear(false);
    } catch (err) {
      e.target.value = "";
      fail("Cannot use this file. " + err.message);
    } finally {
      wait("");
    }
  }
  async function save(e) {
    e.preventDefault();
    fail("");
    const fd = new FormData(form.current),
      name = fd.get("name").trim();
    if (!name) return fail("Enter a name.");
    const values = food
      ? {
          name,
          category_id: fd.get("category_id"),
          price: Number(fd.get("price")),
          is_available: fd.has("enabled"),
          ...(model || r.model_glb_url
            ? Object.fromEntries(axes.map((k) => [k, Number(fd.get(k))]))
            : {}),
        }
      : {
          name,
          display_order: Number(fd.get("display_order")),
          is_active: fd.has("enabled"),
        };
    const paths = [];
    const assets = { ...checked };
    let writing = false;
    wait("Checking measurements…");
    try {
      if (food) {
        if (!r.id && !model) throw Error("Choose a 3D model first.");
        if (model) {
          const { inspect } = await import("../services/inspect");
          if (!assets.image_url) {
            if (thumbnail.current) {
              wait("Creating the menu photo…");
              assets.image_url = await inspect(
                await thumbnail.current(),
                "image",
              );
            } else if (!r.image_url)
              throw Error("Wait for the 3D preview or add a food photo.");
          }
          if (
            model.unitless ||
            Math.abs(Number(width) - model.size[0]) > 0.005
          ) {
            wait("Fitting the dish to its serving size…");
            const { scaleModel } = await import("../services/modelPackage");
            assets.model_glb_url = await inspect(
              await scaleModel(model.file, Number(width) / model.size[0]),
              "glb",
            );
          }
        }
        for (const info of Object.values(assets))
          if (info.size && !matches(info.size, values))
            throw Error(
              info.ext.toUpperCase() +
                " measures " +
                format(info.size) +
                ". Verify the plated serving and re-export at the correct scale, or correct the entered measurements.",
            );
        if (drop || checked.model_glb_url) values.model_usdz_url = null;
      }
      for (const [key, info] of Object.entries(assets)) {
        const label = "Uploading " + info.file.name + " ";
        wait(label + "0%");
        const { path, url } = await upload(info, files[key][2], (n) =>
          wait(label + n + "%"),
        );
        paths.push(path);
        values[key] = url;
      }
      wait("Saving…");
      writing = true;
      await write(food ? "food_items" : "categories", r.id, values);
      done();
    } catch (err) {
      if (!writing) await discard(paths).catch(() => {});
      fail(err.message || "Could not save.");
    } finally {
      wait("");
    }
  }
  return (
    <form className="panel" ref={form} onSubmit={save}>
      <h2>
        {r.id ? "Edit" : "New"} {food ? "dish" : "category"}
      </h2>
      <fieldset disabled={!!busy} className="grid gap-4">
        <label>
          Name
          <input
            name="name"
            required
            maxLength={food ? 100 : 60}
            defaultValue={r.name}
          />
        </label>
        {food ? (
          <div className="pair">
            <label>
              Category
              <select
                name="category_id"
                required
                defaultValue={r.category_id || ""}
              >
                <option value="" disabled>
                  Choose category
                </option>
                {categories.map((c) => (
                  <option value={c.id} key={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Price (₹)
              <input
                name="price"
                type="number"
                min=".01"
                step=".01"
                max="99999999.99"
                required
                defaultValue={r.price}
              />
            </label>
          </div>
        ) : (
          <label>
            Display order
            <input
              name="display_order"
              type="number"
              required
              min="0"
              defaultValue={r.display_order ?? 0}
            />
          </label>
        )}
        {Object.entries(files).map(([key, [kind, label]]) => (
          <div className="asset-field" key={key}>
            <label>
              {label}
              {r[key] && (
                <a href={r[key]} target="_blank" rel="noreferrer">
                  {" "}
                  · Current file
                </a>
              )}
              <input
                type="file"
                accept={
                  kind === "image"
                    ? image
                    : kind === "glb"
                      ? ".glb,.zip"
                      : ".usdz"
                }
                required={food && !r.id && kind === "glb"}
                onChange={(e) => select(e, key, kind)}
              />
            </label>
            {kind === "glb" && (
              <>
                <p>
                  Up to 50 MB. ZIP one GLB, glTF or OBJ with its linked files.
                  Include the BIN for glTF or MTL for OBJ and keep texture
                  folders intact.
                </p>
                {model && <ModelPreview info={model} thumbnail={thumbnail} />}
              </>
            )}
            {kind === "image" && food && (
              <p>
                Leave blank to use the 3D preview when adding a model. PNG, JPEG
                or WebP up to 5 MB.
              </p>
            )}
            {checked[key]?.size && !checked[key].unitless && (
              <p>Measured {format(checked[key].size)}</p>
            )}
          </div>
        ))}
        {food && (
          <>
            {r.model_usdz_url &&
              !checked.model_usdz_url &&
              (checked.model_glb_url ? (
                <p className="notice">
                  Replacing the model clears the previous USDZ. Select a
                  matching USDZ to retain Quick Look.
                </p>
              ) : (
                <label>
                  <input
                    type="checkbox"
                    checked={drop}
                    onChange={(e) => clear(e.target.checked)}
                  />{" "}
                  Remove USDZ
                </label>
              ))}
            {(model || r.model_glb_url) && (
              <div className="serving-size">
                <h3>Serving size in cm</h3>
                <p>
                  {model
                    ? "Enter the real width including the plate. Height and depth scale with it for AR."
                    : "Select a model to change its size."}
                </p>
                <div className="dims">
                  {axes.map((k, i) => (
                    <label key={k}>
                      {["Width", "Height", "Depth"][i]}
                      <input
                        type="number"
                        name={k}
                        required
                        min=".01"
                        step=".01"
                        max="99999.99"
                        readOnly={i !== 0 || !model}
                        value={
                          i === 0
                            ? width
                            : width
                              ? Number(size[i]).toFixed(2)
                              : ""
                        }
                        onChange={
                          i === 0 ? (e) => setWidth(e.target.value) : undefined
                        }
                      />
                    </label>
                  ))}
                </div>
              </div>
            )}
          </>
        )}
        <label>
          <input
            name="enabled"
            type="checkbox"
            defaultChecked={
              food ? (r.is_available ?? false) : (r.is_active ?? true)
            }
          />{" "}
          {food ? "Available on the public menu" : "Active"}
        </label>
        {food && (
          <p>Only available dishes in active categories appear on the menu.</p>
        )}
        <div className="row">
          <button type="button" onClick={cancel}>
            Cancel
          </button>
          <button className="pill">Save {food ? "dish" : "category"}</button>
        </div>
      </fieldset>
      {busy && <p role="status">{busy}</p>}
      {error && <p role="alert">{error}</p>}
    </form>
  );
}
