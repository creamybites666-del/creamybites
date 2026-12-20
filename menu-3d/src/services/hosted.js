export async function request(path, body) {
  const response = await fetch(import.meta.env.BASE_URL + "api/" + path, {
    cache: "no-store",
    ...(body
      ? {
          method: "POST",
          headers: { "Content-Type": "application/json", "X-Menu-Edit": "1" },
          body: JSON.stringify(body),
        }
      : {}),
  });
  if (!response.headers.get("content-type")?.includes("application/json"))
    throw Error("Menu service unavailable. Please reload.");
  const result = await response.json();
  if (!response.ok) throw Error(result.error || "Menu request failed.");
  return result;
}
