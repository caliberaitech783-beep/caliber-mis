import test from 'node:test';
import assert from 'node:assert/strict';
import {misDatabaseConfig, databasePoolMax, databaseIdleMs, databasePoolSettings} from '../server/rules/mis-database-config.mjs';
import {readFileSync} from 'node:fs';

test('MIS refuses missing or shared Pulse database configuration', () => {
  for (const DATABASE_URL of ['', 'postgresql://u:p@server.postgres.database.azure.com/postgres', 'postgresql://u:p@server.postgres.database.azure.com/tender_tracker']) {
    assert.throws(() => misDatabaseConfig({DATABASE_URL}));
  }
});
test('Azure MIS validates TLS even if URL attempts to disable verification', () => {
  const config = misDatabaseConfig({DATABASE_URL: 'postgresql://u:p@server.postgres.database.azure.com/caliber_mis?sslmode=no-verify'});
  assert.deepEqual(config.ssl, {rejectUnauthorized:true});
  assert.equal(new URL(config.connectionString).searchParams.has('sslmode'), false);
});
test('local development still uses the dedicated database', () => {
  assert.equal(misDatabaseConfig({DATABASE_URL:'postgresql://u:p@127.0.0.1/caliber_mis'}).ssl, false);
  assert.throws(() => misDatabaseConfig({DATABASE_URL:'postgresql://u:p@other.example/caliber_mis'}));
});
test('owner-approved shared administrator connection always targets only caliber_mis', () => {
  const env={MIS_DATABASE_CONNECTION_MODE:'shared-admin',DATABASE_URL:'postgresql://synthetic:synthetic@coalmine-fleet-pg-783.postgres.database.azure.com/postgres?database=postgres&sslmode=no-verify'};
  const config=misDatabaseConfig(env),url=new URL(config.connectionString);
  assert.equal(url.pathname,'/caliber_mis');assert.equal(url.search,'');assert.deepEqual(config.ssl,{rejectUnauthorized:true});
  assert.throws(()=>misDatabaseConfig({...env,DATABASE_URL:'postgresql://synthetic:synthetic@other.postgres.database.azure.com/postgres'}));
  assert.throws(()=>misDatabaseConfig({...env,MIS_DATABASE_CONNECTION_MODE:''}));
});

test('databasePoolMax reads MIS_DATABASE_POOL_MAX within 1 to 50 and otherwise keeps 10', () => {
  assert.equal(databasePoolMax({}), 10);
  assert.equal(databasePoolMax({MIS_DATABASE_POOL_MAX: '20'}), 20);
  assert.equal(databasePoolMax({MIS_DATABASE_POOL_MAX: '0'}), 10);
  assert.equal(databasePoolMax({MIS_DATABASE_POOL_MAX: '51'}), 10);
  assert.equal(databasePoolMax({MIS_DATABASE_POOL_MAX: 'ten'}), 10);
});

// 12 Dec 2026: 22,700 new database connections a day. A connection now stays open 5 minutes unused (was 30 s),
// with TCP keep-alive, in the web server's pool and in every scan engine's pool.
test('pooled connections stay open five minutes unused, with keep-alive', () => {
  assert.equal(databaseIdleMs({}), 300000);
  assert.equal(databaseIdleMs({MIS_DATABASE_IDLE_SECONDS: '120'}), 120000);
  assert.equal(databaseIdleMs({MIS_DATABASE_IDLE_SECONDS: '5'}), 300000, 'under 10 s is ignored');
  assert.equal(databaseIdleMs({MIS_DATABASE_IDLE_SECONDS: '99999'}), 300000, 'over 30 minutes is ignored');
  assert.deepEqual(databasePoolSettings({}), {max: 10, idleTimeoutMillis: 300000, connectionTimeoutMillis: 10000, keepAlive: true, keepAliveInitialDelayMillis: 60000});
  assert.equal(databasePoolSettings({MIS_DATABASE_POOL_MAX: '20'}).max, 20);
  assert.equal(databasePoolSettings({}, {max: 4}).max, 4, 'a scan engine keeps its own size');
  const server = readFileSync(new URL('../server.mjs', import.meta.url), 'utf8');
  assert.match(server, /const databasePool=new Pool\(\{\s*connectionString:connectionString\|\|undefined,\s*ssl:databaseSsl,\s*\.\.\.databasePoolSettings\(\)\s*\}\);/);
  const engine = readFileSync(new URL('../server/scan-engine.mjs', import.meta.url), 'utf8');
  assert.match(engine, /new pg\.Pool\(\{connectionString,ssl,\.\.\.databasePoolSettings\(process\.env,\{max:Number\(process\.env\.MIS_SCAN_ENGINE_DB_CONNECTIONS\)\|\|4\}\)\}\)/);
  assert.doesNotMatch(server + engine, /idleTimeoutMillis:30000/);
});
