const { MessageFlags } = require('discord.js');
const { gifFiles } = require('./gif');

function guildIdFrom(target) {
  if (!target) return null;
  if (typeof target === 'string') return target;
  return target.guildId || target.guild?.id || null;
}

/**
 * Haengt das Branding an eine Nachricht oder ein Interaction-Payload an.
 * Standard ist die NexBot-GIF. Auf Premium-Servern mit eigenem Branding wird
 * stattdessen die eigene GIF oder das eigene Logo angehaengt.
 */
function withGif(payload, guildId) {
  const p = typeof payload === 'string' ? { content: payload } : { ...payload };
  const files = gifFiles(guildId);
  if (files.length) {
    const existing = new Set((p.files ?? []).map((f) => f && f.name).filter(Boolean));
    const add = files.filter((f) => !f.name || !existing.has(f.name));
    if (add.length) p.files = [...(p.files ?? []), ...add];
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
