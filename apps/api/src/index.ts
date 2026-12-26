import { serve } from '@hono/node-server';
import { Hono } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { HTTPException } from 'hono/http-exception';
import { cors } from 'hono/cors';
import { logger } from 'hono/logger';
import { secureHeaders } from 'hono/secure-headers';
import { pruneExpiredSessions, type AuthEnv } from './auth.js';
import { env } from './env.js';
import { csrfGuard } from './lib/csrf.js';
import { authRoutes } from './routes/auth.js';
import { friendRoutes } from './routes/friends.js';
import { listRoutes, sharedRoutes } from './routes/lists.js';
import { dataRoutes, overrideRoutes, userRoutes } from './routes/data.js';
import { dataService } from './data/service.js';
import { feedRoutes } from './routes/feed.js';
import { gameRoutes } from './routes/game.js';
import { feedService } from './feed/service.js';
import { notificationRoutes, pushRoutes, streamRoutes } from './routes/notify.js';
import { notifyStaff, pruneNotifications } from './notify/service.js';
import { purgeAccountTrash } from './lib/accountTrash.js';
import { purgeTrash } from './lib/trash.js';
import { resetGameTexts } from './lib/gameTexts.js';
import { vapidKeys } from './notify/push.js';
import { migrateStoredGenders } from './lists/genders.js';
import { migrateAliases } from './lists/aliases.js';
import { sql } from './db/index.js';
import { clientErrorRoutes, pruneClientErrors } from './routes/clientErrors.js';
import { pvpLogRoutes } from './routes/pvpLogs.js';
import { prunePvpTelemetry, pvpTelemetryRoutes } from './routes/pvpTelemetry.js';
import { pvpPokemonRoutes } from './routes/pvpPokemon.js';
import { pvpTeamRoutes } from './routes/pvpTeams.js';
import { adminRoutes, announcementRoutes, reportRoutes } from './routes/admin.js';
import { onSourceDown, onSourceUp } from './lib/health.js';
import { discordAlert } from './lib/discord.js';
import { startRaidAlerts } from './notify/raidAlerts.js';
import { fixRoutes } from './routes/fixes.js';
import { cryQuizRoutes } from './routes/cryQuiz.js';
import { startHouseFixes } from './lib/houseFixes.js';
import { startEventReleases } from './game/eventReleases.js';
import { buildSpeciesSpriteLookup } from './routes/game.js';

const app = new Hono<AuthEnv>().basePath('/api');

if (!env.isProd) app.use(logger());
app.use(secureHeaders());
app.use(bodyLimit({ maxSize: 1024 * 1024, onError: (c) => c.json({ error: 'payload_too_large' }, 413) }));
if (env.corsOrigins.length) app.use(cors({ origin: env.corsOrigins, credentials: true }));
app.use(csrfGuard(env.corsOrigins));

// The deploy job checks this version to know the new release is the one answering.
app.get('/health', (c) => c.json({ ok: true, version: env.appVersion, commit: env.appCommit }));
app.route('/auth', authRoutes);
app.route('/lists', listRoutes);
app.route('/shared', sharedRoutes);
app.route('/friends', friendRoutes);
app.route('/data', dataRoutes);
app.route('/overrides', overrideRoutes);
app.route('/users', userRoutes);
app.route('/feed', feedRoutes);
app.route('/game', gameRoutes);
app.route('/notifications', notificationRoutes);
app.route('/push', pushRoutes);
app.route('/stream', streamRoutes);
app.route('/client-errors', clientErrorRoutes);
app.route('/pvp-pokemon', pvpPokemonRoutes);
app.route('/pvp-teams', pvpTeamRoutes);
app.route('/pvp-logs', pvpLogRoutes);
app.route('/pvp-telemetry', pvpTelemetryRoutes);
app.route('/admin', adminRoutes);
app.route('/announcements', announcementRoutes);
app.route('/reports', reportRoutes);
app.route('/fixes', fixRoutes);
app.route('/cry-quiz', cryQuizRoutes);

app.notFound((c) => c.json({ error: 'not_found' }, 404));
app.onError((err, c) => {
  if (err instanceof HTTPException) return c.json({ error: err.status === 400 ? 'validation' : 'http_error', message: err.message }, err.status);
  console.error(err);
  return c.json({ error: 'internal_error' }, 500);
});

export type AppType = typeof app;

const server = serve({ fetch: app.fetch, port: env.port }, (info) => {
  console.log(`API listening on http://localhost:${info.port}/api`);
});

// Stopping (a deploy, a restart): no new connections, a moment for requests in flight, then the live streams are
// cut (the apps reconnect to the new instance by themselves) and the database pool is closed.
let stopping = false;
function shutdown(signal: string) {
  if (stopping) return;
  stopping = true;
  console.log(`${signal}: shutting down`);
  const http = server as unknown as { close(): void; closeIdleConnections?(): void; closeAllConnections?(): void };
  http.close();
  http.closeIdleConnections?.();
  setTimeout(() => {
    http.closeAllConnections?.();
    void sql.end({ timeout: 2 }).finally(() => process.exit(0));
  }, 2000).unref();
  setTimeout(() => process.exit(0), 8000).unref();
}
process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));
dataService.onDataset(async () => {
  const variants = await dataService.variants();
  if (variants) await migrateStoredGenders(variants);
  const moved = await migrateAliases(dataService.aliases());
  if (moved) console.log(`lists: ${moved} entries moved off folded variants`);
});
// The managers' corrections, for the server's own translations and readings.
startHouseFixes();
void dataService.start().then(() => {
  feedService.start();
  // What a started event shows is out in the game.
  startEventReleases(buildSpeciesSpriteLookup);
  if (!env.pushDryRun) startRaidAlerts();
});
setInterval(() => void pruneNotifications().catch(() => {}), 24 * 3600_000).unref();
// Deleted collections/accounts older than 30 days leave the trash; expired sessions & stale telemetry are also purged.
const purge = () =>
  void Promise.all([purgeTrash(), purgeAccountTrash(), pruneExpiredSessions(), pruneClientErrors(), prunePvpTelemetry()]).catch(() => {});
purge();
setInterval(purge, 24 * 3600_000).unref();
// Admins hear about a data update that fails.
dataService.onFailure((error) => notifyStaff({ kind: 'data_error', error }));
// An outside source down for half an hour: the admins hear of it (once a day at most), and when it is back.
onSourceDown((source, { error, since }) => source !== 'dataset' && void notifyStaff({ kind: 'source_down', source, error: error ?? '', since: since.toISOString() }));
onSourceUp((source, { since }) => void discordAlert(`✅ MyDexPoGo · la source « ${source} » répond de nouveau (en panne depuis le ${since.toLocaleString('fr-FR', { timeZone: 'Europe/Paris' })}).`));
// New game texts come with each data update.
dataService.onDataset(() => resetGameTexts());
// Push keys exist from the first start, so the nightly backup always has them.
void vapidKeys().catch((e) => console.error('push keys', e));
