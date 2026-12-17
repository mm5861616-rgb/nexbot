const { MessageFlags } = require('discord.js');
const { gifFiles } = require('./gif');

function guildIdFrom(target) {
  if (!target) return null;
  if (typeof target === 'string') return target;
  return target.guildId || target.guild?.id || null;
}

/**
 * Setzt das Branding-Bild in das erste Embed (als Bild, sonst als Vorschaubild).
 * Wenn die Nachricht noch kein Embed hat, wird ein kleines Bild-Embed angelegt.
 * Steht die Datei schon im Embed (z. B. Logo im Verifizierungs-Panel), bleibt es so.
 */
function placeInEmbed(p, url) {
  if (!Array.isArray(p.embeds) || !p.embeds.length) {
    p.embeds = [{ color: 0x9c58f2, image: { url } }];
    return;
  }
  const embed = p.embeds[0];
  const json = typeof embed?.toJSON === 'function' ? embed.toJSON() : embed;
  if (!json || typeof json !== 'object') return;
  if (json.image?.url === url || json.thumbnail?.url === url) return;
  if (!json.image?.url) {
    if (typeof embed.setImage === 'function') embed.setImage(url);
    else p.embeds[0] = { ...embed, image: { url } };
  } else if (!json.thumbnail?.url) {
    if (typeof embed.setThumbnail === 'function') embed.setThumbnail(url);
    else p.embeds[0] = { ...embed, thumbnail: { url } };
  }
}

/**
 * Haengt das Branding an eine Nachricht oder ein Interaction-Payload an und
 * zeigt es im Embed (nicht einzeln darunter).
 * Standard ist die NexBot-GIF. Auf Premium-Servern mit eigenem Branding wird
 * stattdessen die eigene GIF oder das eigene Logo verwendet.
 */
function withGif(payload, guildId) {
  const p = typeof payload === 'string' ? { content: payload } : { ...payload };
  const files = gifFiles(guildId);
  let brandingFile = null;
  if (files.length) {
    const existing = new Set((p.files ?? []).map((f) => f && f.name).filter(Boolean));
    const add = files.filter((f) => !f.name || !existing.has(f.name));
    if (add.length) p.files = [...(p.files ?? []), ...add];
    brandingFile = files.find((f) => p.files && p.files.includes(f)) || files[0];
  }
  if (brandingFile && brandingFile.name) {
    placeInEmbed(p, `attachment://${brandingFile.name}`);
  }
  return p;
}

/**
 * Antwortet auf eine Interaction (Reply, FollowUp oder EditReply nach defer)
 * und haengt immer das Branding (Standard: NexBot-GIF) an.
 */
async function reply(interaction, payload) {
  const p = withGif(payload, guildIdFrom(interaction));

  if (interaction.deferred && !interaction.__nexEdited) {
    interaction.__nexEdited = true;
    delete p.flags;
    return interaction.editReply(p);
  }
  if (interaction.replied || interaction.__nexEdited) {
    if (interaction.__nexEphemeral) p.flags = MessageFlags.Ephemeral;
    return interaction.followUp(p);
  }
  return interaction.reply(p);
}

/**
 * Deferred eine Interaction (Standard: ephemeral).
 */
async function defer(interaction, ephemeral = true) {
  if (!interaction.deferred && !interaction.replied) {
    interaction.__nexEphemeral = ephemeral;
    await interaction.deferReply(ephemeral ? { flags: MessageFlags.Ephemeral } : {});
  }
}

/**
 * Sendet eine Nachricht in einen Kanal und haengt das Branding an.
 */
async function send(channel, payload) {
  return channel.send(withGif(payload, guildIdFrom(channel)));
}

/**
 * Sendet eine DM an einen User und haengt die NexBot-GIF an.
 */
async function dm(user, payload) {
  return user.send(withGif(payload));
}

module.exports = { withGif, reply, defer, send, dm };
