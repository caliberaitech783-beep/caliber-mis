export function misDatabaseConfig(env = process.env) {
  if (!env.DATABASE_URL) throw new Error('MIS requires its own DATABASE_URL.');
  const url = new URL(env.DATABASE_URL);
  // Explicit owner-approved reuse of the existing Key Vault administrator
  // connection. Its source database is never used by this application.
  if (env.MIS_DATABASE_CONNECTION_MODE === 'shared-admin') {
    if (url.hostname !== 'coalmine-fleet-pg-783.postgres.database.azure.com') {
      throw new Error('Shared MIS administration requires the approved Azure database server.');
    }
    url.pathname = '/caliber_mis';
    url.search = '';
  }
  const localScanner=env.MIS_LOCAL_SCANNER_DATABASE==='true'&&['localhost','127.0.0.1'].includes(url.hostname)&&decodeURIComponent(url.pathname.slice(1))==='caliber_erp';
  if(localScanner)return {connectionString:url.toString(),ssl:false};
  if (!['postgres:', 'postgresql:'].includes(url.protocol) || decodeURIComponent(url.pathname.slice(1)) !== 'caliber_mis') {
    throw new Error('MIS must connect only to the caliber_mis database.');
  }
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
  if (!local && !url.hostname.endsWith('.postgres.database.azure.com')) {
    throw new Error('Production MIS requires an Azure PostgreSQL endpoint.');
  }
  // pg URL SSL parameters can override the explicit certificate policy.
  for (const key of ['sslmode', 'sslcert', 'sslkey', 'sslrootcert']) url.searchParams.delete(key);
  return {connectionString: url.toString(), ssl: local ? false : {rejectUnauthorized: true}};
}

// MIS_DATABASE_POOL_MAX: connections the web server may hold at once (default 10,
// at most 50). Raise it in Azure settings only after checking the PostgreSQL
// server's connection limit against every app that shares it (Pulse-II, its
// staging slot and the scan engines, 4 connections each).
export function databasePoolMax(env = process.env) {
  const value = Number(env.MIS_DATABASE_POOL_MAX);
  return Number.isInteger(value) && value >= 1 && value <= 50 ? value : 10;
}

// How long a pooled connection may sit unused before it is closed, and the TCP keep-alive that holds it open
// (owner's Azure charts, 12 Dec 2026: 22,700 new database connections a day). With 30 s every quiet half-minute
// closed connections that the next busy moment opened again, each opening a fresh TLS handshake and a new
// PostgreSQL process. MIS_DATABASE_IDLE_SECONDS: 10 to 1800, default 300 (5 minutes). keepAlive sends a TCP
// probe every 60 s, so an idle connection is not dropped silently by the network on the way to Azure
// (Azure closes outbound flows idle for about 4 minutes), and a dead one is found before it is handed out.
export function databaseIdleMs(env = process.env) {
  const value = Number(env.MIS_DATABASE_IDLE_SECONDS);
  return (Number.isFinite(value) && value >= 10 && value <= 1800 ? Math.round(value) : 300) * 1000;
}
export function databasePoolSettings(env = process.env, { max = databasePoolMax(env) } = {}) {
  return {
    max,
    idleTimeoutMillis: databaseIdleMs(env),
    connectionTimeoutMillis: 10000,
    keepAlive: true,
    keepAliveInitialDelayMillis: 60000,
  };
}
