import app from './app.js';

// Render sets both RENDER and PORT; only honor PORT there, so a stray PORT
// leaked into local dev (e.g. via the harness's own concurrently setup)
// doesn't collide with the frontend's port.
const PORT = (process.env.RENDER && process.env.PORT) || process.env.BACKEND_PORT || 4000;

const server = app.listen(PORT, () => {
  console.log(`au-startup-map backend listening on http://localhost:${PORT}`);
  const network = app.locals.network;
  // Bring the database's tables up to date now (when there is one), so the first sign-up does not wait for it. A failure is logged by its code and tried again on the next sign-up.
  const database = network?.database;
  if (database) database.ready().then(() => console.log('[db] ready'), (err) => console.error(`[db] could not be made ready (${err?.code ?? err?.name ?? 'error'})`));
  // Open the community's store now, so the first visitor does not wait for it, and the log says whether it is open and where it keeps things (never an address). A failure is tried again on the next request.
  if (network?.available) network.open().then(() => console.log(`[community] open, kept in ${network.storage}`), (err) => console.error(`[community] could not open its storage (${err?.code ?? err?.name ?? 'error'})`));
  else console.log('[community] closed');
});

// A deploy or restart sends SIGTERM: stop taking new requests, let the ones being served finish (a sign-up that is saving is not cut off halfway), close the database connections, then exit.
// Whatever happens, leave within 15 seconds (Render allows 30).
let stopping = false;
function shutDown(signal) {
  if (stopping) return;
  stopping = true;
  console.log(`[server] ${signal}: finishing the requests in progress, then stopping`);
  setTimeout(() => process.exit(0), 15000).unref();
  server.close(async () => {
    await app.locals.network?.database?.close?.().catch?.(() => {});
    process.exit(0);
  });
  server.closeIdleConnections?.();
}
process.on('SIGTERM', () => shutDown('SIGTERM'));
process.on('SIGINT', () => shutDown('SIGINT'));
