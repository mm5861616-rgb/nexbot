const store = require('./store');
const { send } = require('./respond');

/**
 * Sendet ein Log-Embed in den eingestellten Log-Kanal (falls vorhanden).
 * Jede Log-Nachricht bekommt automatisch die NexBot-GIF.
 */
async function logEvent(guild, embedData) {
  try {
    const g = store.getGuild(guild.id);
    const channelId = g.logging?.channelId;
    if (!channelId) return;
    const channel = guild.channels.cache.get(channelId) || (await guild.channels.fetch(channelId).catch(() => null));
    if (!channel || !channel.isTextBased()) return;
    await send(channel, { embeds: [embedData] });
  } catch (err) {
    console.error('[NexBot] Log fehlgeschlagen:', err.message);
  }
}

module.exports = { logEvent };
