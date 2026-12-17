const { SlashCommandBuilder, PermissionFlagsBits, ChannelType } = require('discord.js');
const store = require('../lib/store');
const { embed, okEmbed, errEmbed, EPHEMERAL } = require('../lib/helpers');
const { reply, send } = require('../lib/respond');
const { logEvent } = require('../lib/logs');

const DEFAULT_TITLE = '👋 Willkommen auf {server}!';
const DEFAULT_TEXT = 'Hey {user}, schön, dass du da bist!\nDu bist Mitglied **#{count}**.';

function formatText(template, member) {
  return String(template)
    .replaceAll('{user}', `<@${member.id}>`)
    .replaceAll('{name}', member.displayName || member.user.username)
    .replaceAll('{tag}', member.user.tag)
    .replaceAll('{server}', member.guild.name)
    .replaceAll('{count}', String(member.guild.memberCount));
}

function welcomeEmbed(member, w) {
  const title = formatText(w.title || DEFAULT_TITLE, member);
  const text = formatText(w.text || DEFAULT_TEXT, member);
  return embed(title, text)
    .setThumbnail(member.user.displayAvatarURL({ size: 256 }))
    .setFooter({ text: `${member.guild.name} · NexBot` });
}

const welcomeCmd = {
  data: new SlashCommandBuilder()
    .setName('welcome')
    .setDescription('Willkommens-Nachrichten, Abschieds-Nachrichten und Auto-Rollen')
    .addSubcommand((s) =>
      s
        .setName('setup')
        .setDescription('Richtet Willkommen, Abschied und Auto-Rolle ein')
        .addChannelOption((o) => o.setName('kanal').setDescription('Willkommens-Kanal').addChannelTypes(ChannelType.GuildText))
        .addChannelOption((o) => o.setName('verabschieden_kanal').setDescription('Abschieds-Kanal (optional)').addChannelTypes(ChannelType.GuildText))
        .addRoleOption((o) => o.setName('autorole').setDescription('Rolle, die neue Mitglieder automatisch bekommen'))
        .addStringOption((o) => o.setName('titel').setDescription('Titel ({user}, {server}, {count})').setMaxLength(256))
        .addStringOption((o) => o.setName('text').setDescription('Text ({user}, {name}, {server}, {count})').setMaxLength(2000)),
    )
    .addSubcommand((s) => s.setName('test').setDescription('Sendet eine Test-Willkommensnachricht in diesen Kanal'))
    .addSubcommand((s) => s.setName('disable').setDescription('Schaltet Willkommensnachrichten aus')),
  execute: async (interaction) => {
    const guild = interaction.guild;
    const g = store.getGuild(guild.id);
    const sub = interaction.options.getSubcommand();

    if (sub === 'test') {
      try {
        await send(interaction.channel, { embeds: [welcomeEmbed(interaction.member, g.welcome)] });
        return reply(interaction, { embeds: [okEmbed('Test-Willkommensnachricht gesendet.')], ...EPHEMERAL() });
      } catch (err) {
        return reply(interaction, { embeds: [errEmbed(`Test fehlgeschlagen: ${err.message}`)], ...EPHEMERAL() });
      }
    }

    if (!interaction.memberPermissions.has(PermissionFlagsBits.ManageGuild)) {
      return reply(interaction, { embeds: [errEmbed('Du benötigst die Berechtigung „Server verwalten“.')], ...EPHEMERAL() });
    }

    if (sub === 'disable') {
      g.welcome = { channelId: null, leaveChannelId: null, autoroleId: null, title: null, text: null };
      store.save();
      return reply(interaction, { embeds: [okEmbed('Willkommensnachrichten wurden deaktiviert.')], ...EPHEMERAL() });
    }

    const kanal = interaction.options.getChannel('kanal');
    const leave = interaction.options.getChannel('verabschieden_kanal');
    const role = interaction.options.getRole('autorole');
    const titel = interaction.options.getString('titel');
    const text = interaction.options.getString('text');
    if (!kanal && !leave && !role) {
      return reply(interaction, { embeds: [errEmbed('Gib mindestens einen Kanal oder eine Auto-Rolle an.')], ...EPHEMERAL() });
    }
    if (role) {
      if (role.id === guild.id || role.managed) {
        return reply(interaction, { embeds: [errEmbed('Diese Rolle kann nicht als Auto-Rolle verwendet werden.')], ...EPHEMERAL() });
      }
      if (role.position >= guild.members.me.roles.highest.position) {
        return reply(interaction, { embeds: [errEmbed('Die Auto-Rolle liegt über meiner höchsten Rolle.')], ...EPHEMERAL() });
      }
      g.welcome.autoroleId = role.id;
    }
    if (kanal) g.welcome.channelId = kanal.id;
    if (leave) g.welcome.leaveChannelId = leave.id;
    if (titel) g.welcome.title = titel;
    if (text) g.welcome.text = text;
    store.save();

    const lines = [];
    lines.push(g.welcome.channelId ? `**Willkommen:** <#${g.welcome.channelId}>` : '**Willkommen:** aus');
    lines.push(g.welcome.leaveChannelId ? `**Abschied:** <#${g.welcome.leaveChannelId}>` : '**Abschied:** aus');
    lines.push(g.welcome.autoroleId ? `**Auto-Rolle:** <@&${g.welcome.autoroleId}>` : '**Auto-Rolle:** aus');
    return reply(interaction, { embeds: [okEmbed(`Willkommens-Einstellungen gespeichert:\n${lines.join('\n')}`)], ...EPHEMERAL() });
  },
};

module.exports = {
  commands: [welcomeCmd],
  events: {
    guildMemberAdd: async (member, client) => {
      const guild = member.guild;
      const g = store.getGuild(guild.id);
      const w = g.welcome;
      if (w.autoroleId) {
        const role = guild.roles.cache.get(w.autoroleId);
        if (role && role.position < guild.members.me.roles.highest.position) {
          await member.roles.add(role, 'Auto-Rolle (Willkommen)').catch(() => {});
        }
      }
      if (w.channelId) {
        const channel = guild.channels.cache.get(w.channelId) || (await guild.channels.fetch(w.channelId).catch(() => null));
        if (channel?.isTextBased()) {
          await send(channel, {
            content: `<@${member.id}>`,
            embeds: [welcomeEmbed(member, w)],
            allowedMentions: { users: [member.id] },
          }).catch(() => {});
        }
      }
      await logEvent(
        guild,
        embed('📥 Mitglied beigetreten', `**Mitglied:** <@${member.id}> (${member.user.tag})\n**Konto erstellt:** <t:${Math.floor(member.user.createdTimestamp / 1000)}:R>\n**Mitglieder:** ${guild.memberCount}`)
          .setThumbnail(member.user.displayAvatarURL({ size: 128 })),
      );
    },
    guildMemberRemove: async (member, client) => {
      const guild = member.guild;
      const g = store.getGuild(guild.id);
      const w = g.welcome;
      if (w.leaveChannelId) {
        const channel = guild.channels.cache.get(w.leaveChannelId) || (await guild.channels.fetch(w.leaveChannelId).catch(() => null));
        if (channel?.isTextBased()) {
          await send(channel, {
            embeds: [
              embed('👋 Auf Wiedersehen!', `**${member.user.tag}** (<@${member.id}>) hat den Server verlassen.\nWir sind jetzt **${guild.memberCount}** Mitglieder.`).setThumbnail(
                member.user.displayAvatarURL({ size: 256 }),
              ),
            ],
          }).catch(() => {});
        }
      }
      await logEvent(
        guild,
        embed('📤 Mitglied verlassen', `**Mitglied:** <@${member.id}> (${member.user.tag})\n**Mitglieder:** ${guild.memberCount}`).setThumbnail(
          member.user.displayAvatarURL({ size: 128 }),
        ),
      );
    },
  },
};
