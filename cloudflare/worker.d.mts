// Types for tests and the local runner (server/src/dev/local.ts).
declare const worker: {
  fetch(request: Request, env: unknown, ctx: { waitUntil(promise: Promise<unknown>): void }): Promise<Response>;
};
export default worker;
