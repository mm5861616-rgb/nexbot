const {
  SlashCommandBuilder,
  PermissionFlagsBits,
  ChannelType,
  EmbedBuilder,
} = require('discord.js');
const { embed, okEmbed, errEmbed, EPHEMERAL, COLOR } = require('../lib/helpers');
const { reply, send } = require('../lib/respond');

const helpCmd = {
  data: new SlashCommandBuilder()
    .setName('help')
    .setDescription('Zeigt alle Befehle und Module von NexBot'),
  execute: async (interaction) => {
    const e = embed('🚀 NexBot – Befehle & Module', 'Alle Nachrichten von NexBot enthalten automatisch die NexBot-GIF.');
    e.addFields(
      {
        name: '🛡️ Moderation',
        value:
          '`/ban` `/unban` `/softban` `/kick` `/mute` `/unmute` `/warn` `/warnings` `/delwarn` `/modlogs` `/clear` `/slowmode` `/lock` `/unlock` `/nickname` `/role`',
      },
      {
        name: '🎫 Tickets',
        value:
          '`/ticket setup` `/ticket category-add` `/ticket category-remove` `/ticket open` `/ticket claim` `/ticket unclaim` `/ticket close` `/ticket add` `/ticket remove` `/ticket rename` `/ticket prio` `/ticket list` `/ticket transcript` `/ticket block` `/ticket unblock`',
      },
      {
        name: '✅ Verifizierung & Schutz',
        value:
          '`/verification setup` `/verification disable` `/protection lockdown` `/protection unlock` `/protection honeypot` `/protection raid` `/protection joingate` `/protection status`',
      },
      {
        name: '👋 Willkommen & Rollen',
        value: '`/welcome setup` `/welcome test` `/welcome disable` `/rewards add` `/rewards remove` `/rewards list` `/register setup` `/register disable`',
      },
      {
        name: '🎧 Support & Team',
        value:
          '`/support setup` `/support disable` `/support cases` `/support claim` `/support close` `/team application-setup` `/team application-disable` `/team application-list` `/team warn` `/team warnings` `/team delwarn` `/team stats`',
      },
      {
        name: '🎉 Community',
        value:
          '`/giveaway start` `/giveaway end` `/giveaway reroll` `/suggestions channel` `/suggest` `/news send` `/news schedule` `/news list` `/news cancel` `/poll` `/social youtube add` `/social youtube remove` `/social youtube list` `/social twitch add` `/social twitch remove` `/social twitch list`',
      },
      {
        name: '⭐ Premium',
        value:
          '`/premium status` `/premium grant` `/premium revoke` `/premium list`\nPremium-Funktionen: Eigenes Branding (Logo/GIF im Dashboard), Giveaway-Design (`/giveaway start` mit `titel`, `beschreibung`, `farbe`, `bild`) und erweiterte Ticket-Transcripts (bis 5000 Nachrichten).',
      },
      {
        name: '📋 Logging, Statistik & Sonstiges',
        value:
          '`/logging setup` `/logging off` `/serverstats setup` `/serverstats disable` `/privatevoice setup` `/privatevoice disable` `/say` `/embed` `/ping` `/serverinfo` `/userinfo` `/avatar`',
      },
    );
    return reply(interaction, { embeds: [e], ...EPHEMERAL() });
  },
};

const pingCmd = {
  data: new SlashCommandBuilder().setName('ping').setDescription('Zeigt die Antwortzeit von NexBot'),
  execute: async (interaction) => {
    const sent = await reply(interaction, { content: '🏓 Berechne...' });
    const latency = Math.round(sent.createdTimestamp - interaction.createdTimestamp);
    const e = embed('🏓 Pong!', `**Antwortzeit:** ${latency} ms\n**WebSocket:** ${Math.round(interaction.client.ws.ping)} ms`);
    await sent.edit({ embeds: [e] });
  },
};

const sayCmd = {
  data: new SlashCommandBuilder()
    .setName('say')
    .setDescription('Sendet eine Nachricht als NexBot')
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageMessages)
    .addStringOption((o) => o.setName('text').setDescription('Die Nachricht').setRequired(true).setMaxLength(2000))
    .addChannelOption((o) =>
      o.setName('kanal').setDescription('Zielkanal (Standard: aktueller Kanal)').addChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement),
    ),
  execute: async (interaction) => {
    const channel = interaction.options.getChannel('kanal') || interaction.channel;
    if (!channel || !channel.isTextBased()) {
      return reply(interaction, { embeds: [errEmbed('Dieser Kanal kann keine Nachrichten empfangen.')], ...EPHEMERAL() });
    }
    const text = interaction.options.getString('text');
    try {
      const msg = await send(channel, { content: text, allowedMentions: { parse: ['users', 'roles'] } });
      return reply(interaction, {
        embeds: [okEmbed(`Nachricht gesendet in ${channel}. [Zur Nachricht](${msg.url})`)],
        ...EPHEMERAL(),
      });
    } catch (err) {
      return reply(interaction, { embeds: [errEmbed(`Konnte nicht senden: ${err.message}`)], ...EPHEMERAL() });
    }
  },
};

const embedCmd = {
  data: new SlashCommandBuilder()
    .setName('embed')
    .setDescription('Sendet ein eigenes Embed als NexBot')
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageMessages)
    .addStringOption((o) => o.setName('titel').setDescription('Titel des Embeds').setRequired(true).setMaxLength(256))
    .addStringOption((o) => o.setName('beschreibung').setDescription('Text des Embeds').setRequired(true).setMaxLength(4000))
    .addChannelOption((o) =>
      o.setName('kanal').setDescription('Zielkanal (Standard: aktueller Kanal)').addChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement),
    )
    .addStringOption((o) => o.setName('farbe').setDescription('Hex-Farbe, z.B. #9C58F2'))
    .addStringOption((o) => o.setName('bild').setDescription('URL eines Bildes')),
  execute: async (interaction) => {
    const channel = interaction.options.getChannel('kanal') || interaction.channel;
    if (!channel || !channel.isTextBased()) {
      return reply(interaction, { embeds: [errEmbed('Dieser Kanal kann keine Nachrichten empfangen.')], ...EPHEMERAL() });
    }
    const title = interaction.options.getString('titel');
    const description = interaction.options.getString('beschreibung');
    const colorStr = interaction.options.getString('farbe');
    const image = interaction.options.getString('bild');
    const e = new EmbedBuilder().setTitle(title).setDescription(description).setTimestamp();
    if (colorStr && /^#?[0-9a-fA-F]{6}$/.test(colorStr)) e.setColor(parseInt(colorStr.replace('#', ''), 16));
    else e.setColor(COLOR);
    if (image && /^https?:\/\//i.test(image)) e.setImage(image);
    try {
      const msg = await send(channel, { embeds: [e] });
      return reply(interaction, { embeds: [okEmbed(`Embed gesendet in ${channel}. [Zur Nachricht](${msg.url})`)], ...EPHEMERAL() });
    } catch (err) {
      return reply(interaction, { embeds: [errEmbed(`Konnte nicht senden: ${err.message}`)], ...EPHEMERAL() });
    }
  },
};

const pollCmd = {
  data: new SlashCommandBuilder()
    .setName('poll')
    .setDescription('Erstellt eine Umfrage mit Reaktionen')
    .addStringOption((o) => o.setName('frage').setDescription('Die Frage').setRequired(true).setMaxLength(256))
    .addStringOption((o) => o.setName('option1').setDescription('Antwort 1').setRequired(true).setMaxLength(200))
    .addStringOption((o) => o.setName('option2').setDescription('Antwort 2').setRequired(true).setMaxLength(200))
    .addStringOption((o) => o.setName('option3').setDescription('Antwort 3 (optional)').setMaxLength(200))
    .addStringOption((o) => o.setName('option4').setDescription('Antwort 4 (optional)').setMaxLength(200)),
  execute: async (interaction) => {
    const frage = interaction.options.getString('frage');
    const options = ['option1', 'option2', 'option3', 'option4']
      .map((k) => interaction.options.getString(k))
      .filter(Boolean);
    const emojis = ['1️⃣', '2️⃣', '3️⃣', '4️⃣'];
    const e = embed(`📊 ${frage}`, options.map((o, i) => `${emojis[i]} ${o}`).join('\n'));
    try {
      const msg = await send(interaction.channel, { embeds: [e] });
      for (let i = 0; i < options.length; i++) await msg.react(emojis[i]).catch(() => {});
      return reply(interaction, { embeds: [okEmbed(`Umfrage erstellt. [Zur Umfrage](${msg.url})`)], ...EPHEMERAL() });
    } catch (err) {
      return reply(interaction, { embeds: [errEmbed(`Konnte Umfrage nicht senden: ${err.message}`)], ...EPHEMERAL() });
    }
  },
};

const serverInfoCmd = {
  data: new SlashCommandBuilder().setName('serverinfo').setDescription('Zeigt Infos über diesen Server'),
  execute: async (interaction) => {
    const guild = interaction.guild;
    await guild.fetch().catch(() => {});
    const owner = await guild.fetchOwner().catch(() => null);
    const e = embed(`ℹ️ ${guild.name}`, null)
      .setThumbnail(guild.iconURL({ size: 256 }) || null)
      .addFields(
        { name: 'Inhaber', value: owner ? `${owner.user.tag}` : 'Unbekannt', inline: true },
        { name: 'Mitglieder', value: `${guild.memberCount}`, inline: true },
        { name: 'Channels', value: `${guild.channels.cache.size}`, inline: true },
        { name: 'Rollen', value: `${guild.roles.cache.size}`, inline: true },
        { name: 'Boosts', value: `${guild.premiumSubscriptionCount || 0} (Level ${guild.premiumTier})`, inline: true },
        { name: 'Erstellt am', value: `<t:${Math.floor(guild.createdTimestamp / 1000)}:D>`, inline: true },
        { name: 'Server-ID', value: `\`${guild.id}\`` },
      );
    return reply(interaction, { embeds: [e], ...EPHEMERAL() });
  },
};

const userInfoCmd = {
  data: new SlashCommandBuilder()
    .setName('userinfo')
    .setDescription('Zeigt Infos über ein Mitglied')
    .addUserOption((o) => o.setName('mitglied').setDescription('Mitglied (Standard: du selbst)')),
  execute: async (interaction) => {
    const user = interaction.options.getUser('mitglied') || interaction.user;
    const member = await interaction.guild.members.fetch(user.id).catch(() => null);
    const e = embed(`👤 ${user.tag}`, null)
      .setThumbnail(user.displayAvatarURL({ size: 256 }))
      .addFields(
        { name: 'ID', value: `\`${user.id}\``, inline: true },
        { name: 'Bot', value: user.bot ? 'Ja' : 'Nein', inline: true },
        { name: 'Konto erstellt', value: `<t:${Math.floor(user.createdTimestamp / 1000)}:D>`, inline: true },
      );
    if (member) {
      e.addFields(
        { name: 'Beigetreten', value: `<t:${Math.floor(member.joinedTimestamp / 1000)}:D>`, inline: true },
        {
          name: `Rollen (${member.roles.cache.size - 1})`,
          value: member.roles.cache.filter((r) => r.id !== interaction.guild.id).map((r) => `<@&${r.id}>`).join(', ') || 'Keine',
        },
      );
    }
    return reply(interaction, { embeds: [e], ...EPHEMERAL() });
  },
};

const avatarCmd = {
  data: new SlashCommandBuilder()
    .setName('avatar')
    .setDescription('Zeigt den Avatar eines Mitglieds')
    .addUserOption((o) => o.setName('mitglied').setDescription('Mitglied (Standard: du selbst)')),
  execute: async (interaction) => {
    const user = interaction.options.getUser('mitglied') || interaction.user;
    const e = embed(`🖼️ Avatar von ${user.tag}`, null).setImage(user.displayAvatarURL({ size: 512 }));
    return reply(interaction, { embeds: [e], ...EPHEMERAL() });
  },
};

module.exports = {
  commands: [helpCmd, pingCmd, sayCmd, embedCmd, pollCmd, serverInfoCmd, userInfoCmd, avatarCmd],
};
