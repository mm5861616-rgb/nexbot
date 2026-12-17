const { SlashCommandBuilder, PermissionFlagsBits, ChannelType } = require('discord.js');
const store = require('../lib/store');
const { embed, okEmbed, errEmbed, EPHEMERAL } = require('../lib/helpers');
const { reply } = require('../lib/respond');
const { logEvent } = require('../lib/logs');

const loggingCmd = {
  data: new SlashCommandBuilder()
    .setName('logging')
    .setDescription('Server-Logging einrichten')
    .addSubcommand((s) =>
      s
        .setName('setup')
        .setDescription('Legt den Log-Kanal fest')
        .addChannelOption((o) => o.setName('kanal').setDescription('Log-Kanal').setRequired(true).addChannelTypes(ChannelType.GuildText)),
    )
    .addSubcommand((s) => s.setName('off').setDescription('Schaltet das Logging aus')),
  execute: async (interaction) => {
    const guild = interaction.guild;
    const g = store.getGuild(guild.id);
    if (!interaction.memberPermissions.has(PermissionFlagsBits.ManageGuild)) {
      return reply(interaction, { embeds: [errEmbed('Du benötigst die Berechtigung „Server verwalten“.')], ...EPHEMERAL() });
    }
    if (interaction.options.getSubcommand() === 'off') {
      g.logging.channelId = null;
      store.save();
      return reply(interaction, { embeds: [okEmbed('Logging wurde ausgeschaltet.')], ...EPHEMERAL() });
    }
    const channel = interaction.options.getChannel('kanal');
    g.logging.channelId = channel.id;
    store.save();
    return reply(interaction, {
      embeds: [okEmbed(`Logging ist jetzt aktiv. Alle Logs werden in ${channel} gesendet.`)],
      ...EPHEMERAL(),
    });
  },
};

function truncate(str, max = 1000) {
  if (!str) return '';
  return str.length > max ? `${str.slice(0, max)}…` : str;
}

module.exports = {
  commands: [loggingCmd],
  events: {
    messageDelete: async (message, client) => {
      if (!message.guild || !message.author) return;
      if (message.author.bot) return;
      const g = store.getGuild(message.guild.id);
      if (!g.logging.channelId) return;
      const e = embed('🗑️ Nachricht gelöscht')
        .addFields(
          { name: 'Autor', value: `<@${message.author.id}> (${message.author.tag})`, inline: true },
          { name: 'Kanal', value: `<#${message.channelId}>`, inline: true },
          { name: 'Inhalt', value: truncate(message.content) || '*Kein Text / Inhalt nicht verfügbar*' },
        );
      if (message.attachments?.size) {
        e.addFields({ name: 'Anhänge', value: [...message.attachments.values()].map((a) => a.name).join(', ').slice(0, 1024) });
      }
      await logEvent(message.guild, e);
    },
    messageUpdate: async (oldMessage, newMessage) => {
      if (!newMessage.guild || !newMessage.author || newMessage.author.bot) return;
      if (oldMessage.content === newMessage.content) return;
      const g = store.getGuild(newMessage.guild.id);
      if (!g.logging.channelId) return;
      const e = embed('✏️ Nachricht bearbeitet')
        .addFields(
          { name: 'Autor', value: `<@${newMessage.author.id}> (${newMessage.author.tag})`, inline: true },
          { name: 'Kanal', value: `<#${newMessage.channelId}>`, inline: true },
          { name: 'Alt', value: truncate(oldMessage.content) || '*Unbekannt*' },
          { name: 'Neu', value: truncate(newMessage.content) || '*Leer*' },
        );
      await logEvent(newMessage.guild, e);
    },
    channelCreate: async (channel) => {
      if (!channel.guild) return;
      const g = store.getGuild(channel.guild.id);
      if (!g.logging.channelId) return;
      await logEvent(channel.guild, embed('📁 Kanal erstellt', `**Name:** ${channel}\n**Typ:** ${channel.type}\n**ID:** \`${channel.id}\``));
    },
    channelDelete: async (channel) => {
      if (!channel.guild) return;
      const g = store.getGuild(channel.guild.id);
      if (!g.logging.channelId) return;
      await logEvent(channel.guild, embed('📁 Kanal gelöscht', `**Name:** ${channel.name}\n**Typ:** ${channel.type}\n**ID:** \`${channel.id}\``));
    },
    roleCreate: async (role) => {
      const g = store.getGuild(role.guild.id);
      if (!g.logging.channelId) return;
      await logEvent(role.guild, embed('🎭 Rolle erstellt', `**Name:** ${role.name}\n**ID:** \`${role.id}\``));
    },
    roleDelete: async (role) => {
      const g = store.getGuild(role.guild.id);
      if (!g.logging.channelId) return;
      await logEvent(role.guild, embed('🎭 Rolle gelöscht', `**Name:** ${role.name}\n**ID:** \`${role.id}\``));
    },
    voiceStateUpdate: async (oldState, newState) => {
      const guild = newState.guild || oldState.guild;
      const member = newState.member || oldState.member;
      if (!guild || !member || member.user.bot) return;
      const g = store.getGuild(guild.id);
      if (!g.logging.channelId) return;
      if (oldState.channelId === newState.channelId) return;
      let text;
      if (!oldState.channelId && newState.channelId) {
        text = `🔊 <@${member.id}> hat den Sprachkanal <#${newState.channelId}> betreten.`;
      } else if (oldState.channelId && !newState.channelId) {
        text = `🔇 <@${member.id}> hat den Sprachkanal <#${oldState.channelId}> verlassen.`;
      } else {
        text = `🔁 <@${member.id}> wurde von <#${oldState.channelId}> nach <#${newState.channelId}> verschoben.`;
      }
      await logEvent(guild, embed('🎧 Sprachkanal', text));
    },
  },
};
