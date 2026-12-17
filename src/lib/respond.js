const { MessageFlags } = require('discord.js');
const { gifFiles } = require('./gif');

/**
 * Haengt die NexBot-GIF an eine Nachricht oder ein Interaction-Payload an.
 */
function withGif(payload) {
  const p = typeof payload === 'string' ? { content: payload } : { ...payload };
  const files = gifFiles();
  if (files.length) {
    p.files = [...(p.files ?? []), ...files];
  }
  return p;
}

/**
 * Antwortet auf eine Interaction (Reply, FollowUp oder EditReply nach defer)
 * und haengt immer die NexBot-GIF an.
 */
async function reply(interaction, payload) {
  const p = withGif(payload);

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
 * Sendet eine Nachricht in einen Kanal und haengt immer die NexBot-GIF an.
 */
async function send(channel, payload) {
  return channel.send(withGif(payload));
}

/**
 * Sendet eine DM an einen User und haengt immer die NexBot-GIF an.
 */
async function dm(user, payload) {
  return user.send(withGif(payload));
}

module.exports = { withGif, reply, defer, send, dm };
