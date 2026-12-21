import { describe, expect, it } from 'vitest';
import { client, makeEnv } from './helpers.js';

describe('3D menu at /menu', () => {
  it('serves the menu pages and files to everyone', async () => {
    const { env } = makeEnv();
    const c = client(env);
    for (const page of ['/menu', '/menu/', '/menu?dish=7', '/menu/admin', '/menu/admin/']) {
      const res = await c.call(page, { ip: '49.37.221.210' });
      expect(res.status, page).toBe(200);
      expect(await res.text()).toMatch(/\/menu\/viewer\//);
    }
    expect((await c.call('/menu/assets/brownie.usdz')).headers.get('content-type')).toBe('model/vnd.usdz+zip');
    expect((await c.call('/menu/assets/brownie.glb')).headers.get('content-type')).toBe('model/gltf-binary');
    expect((await c.call('/menu/nope.js')).status).toBe(404);
    const menu = (await (await c.call('/menu/api/menu')).json()) as any;
    expect(menu.items.length).toBeGreaterThan(0);
  });

  it('signs staff in and saves edits', async () => {
    const password = crypto.randomUUID() + 'A1';
    const { env } = makeEnv({ MENU_ADMIN_PASSWORD: password });
    const c = client(env);
    expect((await c.call('/menu/api/admin/menu')).status).toBe(401);
    const login = { username: 'creamybites', password };
    expect((await c.call('/menu/api/admin/login', { body: login, headers: { Origin: 'https://evil.test' } })).status).toBe(403);
    expect((await c.call('/menu/api/admin/login', { body: { ...login, password: 'wrong-password-1' } })).status).toBe(401);
    expect((await c.call('/menu/api/admin/login', { body: login })).status).toBe(200);
    const full = (await (await c.call('/menu/api/admin/menu')).json()) as any;
    const change = { table: 'food_items', id: full.items[0].id, revision: full.revision, values: { price: 199 } };
    const edited = await c.call('/menu/api/admin/menu', { body: change, headers: { 'X-Menu-Edit': '1' } });
    expect(edited.status, await edited.clone().text()).toBe(200);
    expect(((await (await c.call('/menu/api/menu')).json()) as any).items[0].price).toBe(199);
    expect((await c.call('/menu/api/admin/menu', { body: change, headers: { 'X-Menu-Edit': '1' } })).status).toBe(409);
  });
});
