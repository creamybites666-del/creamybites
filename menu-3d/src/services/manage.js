import { request } from "./hosted";

let revision;
export async function readMenu() {
  const menu = await request("admin/menu");
  revision = menu.revision;
  return menu;
}
export function write(table, id, values) {
  return request("admin/menu", { revision, table, id, values });
}
export const remove = (table, id) => write(table, id, null);
