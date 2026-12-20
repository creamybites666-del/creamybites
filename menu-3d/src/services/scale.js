export const axes = ["width_cm", "height_cm", "depth_cm"];
export const cm = ({ x, y, z }) => [x, y, z].map((v) => v * 100);
export const matches = (size, item) =>
  size.length === 3 &&
  size.every(
    (n, i) =>
      Number.isFinite(n) &&
      n > 0 &&
      Number(item[axes[i]]) > 0 &&
      Math.abs(n - item[axes[i]]) <= Math.max(0.05, n * 0.01),
  );
export const format = (size) =>
  size.map((n) => n.toFixed(2)).join(" × ") + " cm";
