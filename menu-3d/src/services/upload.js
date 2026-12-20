import { request } from "./hosted";
export async function upload(checked, folder, progress) {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("POST", import.meta.env.BASE_URL + "api/admin/upload");
    xhr.setRequestHeader("X-Menu-Edit", "1");
    xhr.setRequestHeader("Content-Type", checked.mime);
    xhr.responseType = "json";
    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable)
        progress(Math.round((100 * e.loaded) / e.total));
    };
    xhr.timeout = 180000;
    xhr.onerror = xhr.ontimeout = () =>
      reject(Error("Upload interrupted. Check your connection and retry."));
    xhr.onload = () =>
      xhr.status === 201 && xhr.response?.url
        ? resolve(xhr.response)
        : reject(
            Error(xhr.response?.error || "Upload failed. Please retry."),
          );
    xhr.send(checked.file);
  });
}
export async function discard(paths) {
  if (paths.length) await request("admin/discard", { paths });
}
