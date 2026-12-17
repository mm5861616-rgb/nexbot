const { SlashCommandBuilder, PermissionFlagsBits, ChannelType } = require('discord.js');
const store = require('../lib/store');
const { okEmbed, errEmbed, EPHEMERAL } = require('../lib/helpers');
const { reply } = require('../lib/respond');

const tempChannels = new Map();

const privateVoiceCmd = {
  data: new SlashCommandBuilder()
    .setName('privatevoice')
    .setDescription('Private Sprachkanäle (Join-to-Create)')
    .addSubcommand((s) =>
      s
        .setName('setup')
        .setDescription('Legt den Hub-Kanal fest (Beitritt erstellt einen privaten Kanal)')
        .addChannelOption((o) => o.setName('hub').setDescription('Sprachkanal, dem man beitritt').setRequired(true).addChannelTypes(ChannelType.GuildVoice))
        .addChannelOption((o) => o.setName('kategorie').setDescription('Kategorie für neue private Kanäle').addChannelTypes(ChannelType.GuildCategory))
        .addStringOption((o) => o.setName('name').setDescription('Name der privaten Kanäle (Standard: Privat)').setMaxLength(50)),
    )
    .addSubcommand((s) => s.setName('disable').setDescription('Schaltet private Sprachkanäle aus')),
  execute: async (interaction) => {
    const guild = interaction.guild;
    const g = store.getGuild(guild.id);
    if (!interaction.memberPermissions.has(PermissionFlagsBits.ManageChannels)) {
      return reply(interaction, { embeds: [errEmbed('Du benötigst die Berechtigung „Kanäle verwalten“.')], ...EPHEMERAL() });
    }
    if (interaction.options.getSubcommand() === 'disable') {
      g.privatevoice = { hubChannelId: null, categoryId: null, name: 'Privat' };
      store.save();
      return reply(interaction, { embeds: [okEmbed('Private Sprachkanäle wurden deaktiviert.')], ...EPHEMERAL() });
    }
    const hub = interaction.options.getChannel('hub');
    const cat = interaction.options.getChannel('kategorie');
    const name = interaction.options.getString('name') || 'Privat';
    g.privatevoice = { hubChannelId: hub.id, categoryId: cat ? cat.id : null, name };
    store.save();
    return reply(interaction, {
      embeds: [
        okEmbed(
          `Private Sprachkanäle sind aktiv.\n**Hub:** ${hub}\n**Kategorie:** ${cat ? cat.name : 'wie Hub'}\n**Name:** ${name}\n\nMitglieder, die **${hub.name}** betreten, bekommen automatisch einen eigenen privaten Sprachkanal.`,
        ),
      ],
      ...EPHEMERAL(),
    });
  },
};

module.exports = {
  commands: [privateVoiceCmd],
  events: {
    voiceStateUpdate: async (oldState, newState, client) => {
      const guild = newState.guild || oldState.guild;
      if (!guild) return;
      const g = store.getGuild(guild.id);
      const cfg = g.privatevoice;

      // Neuen privaten Kanal erstellen
      if (cfg?.hubChannelId && newState.channelId === cfg.hubChannelId && newState.member && !newState.member.user.bot) {
        const member = newState.member;
        const hub = newState.channel;
        try {
          const channel = await guild.channels.create({
            name: `🔊 ${cfg.name} · ${member.displayName}`.slice(0, 100),
            type: ChannelType.GuildVoice,
            parent: cfg.categoryId || hub?.parentId || null,
            permissionOverwrites: [
              { id: guild.id, deny: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.Connect] },
              {
                id: member.id,
                allow: [
                  PermissionFlagsBits.ViewChannel,
                  PermissionFlagsBits.Connect,
                  PermissionFlagsBits.Speak,
                  PermissionFlagsBits.Stream,
                  PermissionFlagsBits.ManageChannels,
                  PermissionFlagsBits.MoveMembers,
                ],
              },
              {
                id: client.user.id,
                allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.Connect, PermissionFlagsBits.ManageChannels, PermissionFlagsBits.MoveMembers],
              },
            ],
          });
          tempChannels.set(channel.id, { ownerId: member.id, guildId: guild.id });
          await member.voice.setChannel(channel, 'Privater Sprachkanal erstellt').catch(() => {});
        } catch (err) {
          console.error('[NexBot] PrivateVoice erstellen:', err.message);
        }
        return;
      }

      // Leeren privaten Kanal loeschen
      if (oldState.channelId && tempChannels.has(oldState.channelId)) {
        const channelId = oldState.channelId;
        const channel = guild.channels.cache.get(channelId) || (await guild.channels.fetch(channelId).catch(() => null));
        if (!channel) {
          tempChannels.delete(channelId);
          return;
        }
        if (channel.members.size === 0) {
          setTimeout(async () => {
            try {
              const fresh = guild.channels.cache.get(channelId);
              if (fresh && fresh.members.size === 0) {
                await fresh.delete('Privater Sprachkanal ist leer').catch(() => {});
                tempChannels.delete(channelId);
              }
            } catch {}
          }, 1500);
        }
      }
    },
  },
};
