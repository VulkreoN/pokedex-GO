/**
 * A message to the admins' Discord through a webhook (DISCORD_ALERT_WEBHOOK, a private channel), pinging
 * DISCORD_ALERT_USER_ID when set so it rings like a direct message. Nothing happens without the webhook.
 */
import { env } from '../env.js';

export async function discordAlert(text: string) {
  if (!env.discordAlertWebhook) return;
  const user = env.discordAlertUserId;
  await fetch(env.discordAlertWebhook, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ content: `${user ? `<@${user}> ` : ''}${text}`.slice(0, 1900), allowed_mentions: { users: user ? [user] : [] } }),
    signal: AbortSignal.timeout(10_000),
  })
    .then((r) => { if (!r.ok) console.error(`discord alert: HTTP ${r.status}`); })
    .catch((e) => console.error('discord alert', e));
}
