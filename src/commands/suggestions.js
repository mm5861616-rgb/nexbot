const { SlashCommandBuilder, PermissionFlagsBits, ChannelType } = require('discord.js');
const store = require('../lib/store');
const { embed, okEmbed, errEmbed, EPHEMERAL, newCaseId } = require('../lib/helpers');
const { reply, send } = require('../lib/respond');

const suggestionsCmd = {
  data: new SlashCommandBuilder()
    .setName('suggestions')
    .setDescription('Legt den Vorschlags-Kanal fest')
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageChannels)
    .addChannelOption((o) => o.setName('kanal').setDescription('Kanal für Vorschläge').setRequired(true).addChannelTypes(ChannelType.GuildText)),
  execute: async (interaction) => {
    const g = store.getGuild(interaction.guild.id);
    const channel = interaction.options.getChannel('kanal');
    g.suggestions.channelId = channel.id;
    store.save();
    return reply(interaction, {
      embeds: [okEmbed(`Vorschläge werden jetzt in ${channel} gesendet. Mitglieder können dort mit \`/suggest\` Vorschläge einreichen.`)],
      ...EPHEMERAL(),
    });
  },
};

const suggestCmd = {
  data: new SlashCommandBuilder()
    .setName('suggest')
    .setDescription('Reiche einen Vorschlag ein')
    .addStringOption((o) => o.setName('vorschlag').setDescription('Dein Vorschlag').setRequired(true).setMaxLength(2000)),
  execute: async (interaction) => {
    const g = store.getGuild(interaction.guild.id);
    if (!g.suggestions.channelId) {
      return reply(interaction, { embeds: [errEmbed('Vorschläge sind noch nicht eingerichtet. Ein Admin kann `/suggestions channel` nutzen.')], ...EPHEMERAL() });
    }
    const channel =
      interaction.guild.channels.cache.get(g.suggestions.channelId) || (await interaction.guild.channels.fetch(g.suggestions.channelId).catch(() => null));
    if (!channel?.isTextBased()) {
      return reply(interaction, { embeds: [errEmbed('Der Vorschlags-Kanal existiert nicht mehr.')], ...EPHEMERAL() });
    }
    const text = interaction.options.getString('vorschlag');
    const id = newCaseId('S');
    const e = embed('💡 Neue Idee', text)
      .setAuthor({ name: interaction.user.tag, iconURL: interaction.user.displayAvatarURL({ size: 64 }) })
      .setFooter({ text: `Vorschlag ${id} · Stimme mit 👍 oder 👎 ab` });
    try {
      const msg = await send(channel, { embeds: [e] });
      await msg.react('👍').catch(() => {});
      await msg.react('👎').catch(() => {});
      return reply(interaction, { embeds: [okEmbed(`Dein Vorschlag wurde eingereicht: [Zum Vorschlag](${msg.url})`)], ...EPHEMERAL() });
    } catch (err) {
      return reply(interaction, { embeds: [errEmbed(`Vorschlag konnte nicht gesendet werden: ${err.message}`)], ...EPHEMERAL() });
    }
  },
};

module.exports = { commands: [suggestionsCmd, suggestCmd] };
