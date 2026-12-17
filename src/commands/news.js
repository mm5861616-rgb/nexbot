const { SlashCommandBuilder, PermissionFlagsBits, ChannelType } = require('discord.js');
const store = require('../lib/store');
const { embed, okEmbed, errEmbed, EPHEMERAL, parseDuration, newCaseId, timestamp } = require('../lib/helpers');
const { reply, send } = require('../lib/respond');
const { logEvent } = require('../lib/logs');

/**
 * Parst den Zeitpunkt fuer geplante News:
 *  - Dauer ab jetzt: "30m", "2h", "1d", "1w"
 *  - Datum/Uhrzeit: "TT.MM.JJJJ HH:MM" oder "TT.MM. HH:MM" (laufendes oder naechstes Jahr)
 * Gibt einen Zeitstempel in ms zurueck oder null.
 */
function parseWhen(input) {
  const str = String(input || '').trim();
  if (!str) return null;
  const ms = parseDuration(str);
  if (ms) return Date.now() + ms;
  const m = str.match(/^(\d{1,2})\.(\d{1,2})\.(\d{2,4})?\s+(\d{1,2}):(\d{2})$/);
  if (!m) return null;
  const day = parseInt(m[1], 10);
  const month = parseInt(m[2], 10);
  let year = m[3] ? parseInt(m[3], 10) : new Date().getFullYear();
  if (year < 100) year += 2000;
  const hour = parseInt(m[4], 10);
  const minute = parseInt(m[5], 10);
  if (month < 1 || month > 12 || day < 1 || day > 31 || hour > 23 || minute > 59) return null;
  let date = new Date(year, month - 1, day, hour, minute, 0, 0);
  if (date.getMonth() !== month - 1 || date.getDate() !== day) return null;
  if (!m[3] && date.getTime() <= Date.now()) {
    date = new Date(year + 1, month - 1, day, hour, minute, 0, 0);
  }
  return date.getTime();
}

function newsEmbed(title, text, guildName) {
  const e = embed(`📰 ${title}`, text).setTimestamp();
  if (guildName) e.setFooter({ text: `${guildName} · Neuigkeiten` });
  return e;
}

async function sendNews(guild, item) {
  const channel = guild.channels.cache.get(item.channelId) || (await guild.channels.fetch(item.channelId).catch(() => null));
  if (!channel || !channel.isTextBased()) throw new Error('Zielkanal nicht gefunden');
  const role = item.roleId ? guild.roles.cache.get(item.roleId) : null;
  return send(channel, {
    content: role ? `<@&${role.id}>` : undefined,
    embeds: [newsEmbed(item.title, item.text, guild.name)],
    allowedMentions: role ? { roles: [role.id] } : { parse: [] },
  });
}

let sweeping = false;

async function sweepScheduledNews(client) {
  if (sweeping) return;
  sweeping = true;
  try {
    const now = Date.now();
    for (const guild of client.guilds.cache.values()) {
      const g = store.getGuild(guild.id);
      const list = g.news?.scheduled || [];
      if (!list.length) continue;
      let changed = false;
      for (const item of list) {
        if (item.sent || item.sendAt > now) continue;
        item.sent = true;
        item.sentAt = now;
        changed = true;
        try {
          const msg = await sendNews(guild, item);
          await logEvent(guild, embed('📰 Geplante Neuigkeit gesendet', `**Titel:** ${item.title}\n**Kanal:** <#${item.channelId}>\n**Geplant von:** <@${item.createdBy}>\n${msg.url}`));
        } catch (err) {
          item.failed = err.message;
          await logEvent(guild, embed('⚠️ Geplante Neuigkeit fehlgeschlagen', `**Titel:** ${item.title}\n**Kanal:** <#${item.channelId}>\n**Fehler:** ${err.message}`));
        }
      }
      if (changed) {
        const pending = list.filter((i) => !i.sent);
        const sent = list.filter((i) => i.sent).slice(-50);
        g.news.scheduled = [...sent, ...pending];
        store.save();
      }
    }
  } finally {
    sweeping = false;
  }
}

const newsCmd = {
  data: new SlashCommandBuilder()
    .setName('news')
    .setDescription('Neuigkeiten sofort senden oder planen')
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageMessages)
    .addSubcommand((s) =>
      s
        .setName('send')
        .setDescription('Sendet eine Neuigkeit sofort')
        .addChannelOption((o) =>
          o.setName('kanal').setDescription('Zielkanal').setRequired(true).addChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement),
        )
        .addStringOption((o) => o.setName('titel').setDescription('Überschrift').setRequired(true).setMaxLength(256))
        .addStringOption((o) => o.setName('text').setDescription('Inhalt der Neuigkeit').setRequired(true).setMaxLength(4000))
        .addRoleOption((o) => o.setName('rolle').setDescription('Rolle, die gepingt werden soll (optional)')),
    )
    .addSubcommand((s) =>
      s
        .setName('schedule')
        .setDescription('Plant eine Neuigkeit für später')
        .addChannelOption((o) =>
          o.setName('kanal').setDescription('Zielkanal').setRequired(true).addChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement),
        )
        .addStringOption((o) => o.setName('titel').setDescription('Überschrift').setRequired(true).setMaxLength(256))
        .addStringOption((o) => o.setName('text').setDescription('Inhalt der Neuigkeit').setRequired(true).setMaxLength(4000))
        .addStringOption((o) =>
          o.setName('wann').setDescription('Dauer (z.B. 30m, 2h, 1d) oder Datum "TT.MM.JJJJ HH:MM"').setRequired(true).setMaxLength(40),
        )
        .addRoleOption((o) => o.setName('rolle').setDescription('Rolle, die gepingt werden soll (optional)')),
    )
    .addSubcommand((s) => s.setName('list').setDescription('Zeigt alle geplanten Neuigkeiten'))
    .addSubcommand((s) =>
      s
        .setName('cancel')
        .setDescription('Sagt eine geplante Neuigkeit ab')
        .addStringOption((o) => o.setName('id').setDescription('ID der geplanten Nachricht (z.B. N-...)').setRequired(true)),
    ),
  execute: async (interaction) => {
    const guild = interaction.guild;
    const g = store.getGuild(guild.id);
    const sub = interaction.options.getSubcommand();

    if (sub === 'send') {
      const channel = interaction.options.getChannel('kanal');
      const title = interaction.options.getString('titel');
      const text = interaction.options.getString('text');
      const role = interaction.options.getRole('rolle');
      try {
        const msg = await sendNews(guild, { channelId: channel.id, title, text, roleId: role ? role.id : null });
        return reply(interaction, { embeds: [okEmbed(`Neuigkeit gesendet in ${channel}. [Zur Nachricht](${msg.url})`)], ...EPHEMERAL() });
      } catch (err) {
        return reply(interaction, { embeds: [errEmbed(`Neuigkeit konnte nicht gesendet werden: ${err.message}`)], ...EPHEMERAL() });
      }
    }

    if (sub === 'schedule') {
      const channel = interaction.options.getChannel('kanal');
      const title = interaction.options.getString('titel');
      const text = interaction.options.getString('text');
      const wann = interaction.options.getString('wann');
      const role = interaction.options.getRole('rolle');
      const sendAt = parseWhen(wann);
      if (!sendAt) {
        return reply(interaction, {
          embeds: [errEmbed('Ungültige Zeitangabe. Beispiele: `30m`, `2h`, `1d`, `1w` oder `24.12.2026 18:00`.')],
          ...EPHEMERAL(),
        });
      }
      if (sendAt <= Date.now() + 5000) {
        return reply(interaction, { embeds: [errEmbed('Der Zeitpunkt muss in der Zukunft liegen.')], ...EPHEMERAL() });
      }
      if (sendAt > Date.now() + 366 * 24 * 60 * 60 * 1000) {
        return reply(interaction, { embeds: [errEmbed('Der Zeitpunkt darf höchstens 1 Jahr in der Zukunft liegen.')], ...EPHEMERAL() });
      }
      const item = {
        id: newCaseId('N'),
        channelId: channel.id,
        title,
        text,
        roleId: role ? role.id : null,
        sendAt,
        createdBy: interaction.user.id,
        createdAt: Date.now(),
        sent: false,
      };
      g.news.scheduled.push(item);
      store.save();
      return reply(interaction, {
        embeds: [
          okEmbed(
            `Neuigkeit **#${item.id}** wurde geplant.\n**Kanal:** ${channel}\n**Zeitpunkt:** ${timestamp(sendAt)} (<t:${Math.floor(sendAt / 1000)}:R>)\n**Titel:** ${title}`,
          ),
        ],
        ...EPHEMERAL(),
      });
    }

    if (sub === 'list') {
      const pending = g.news.scheduled.filter((i) => !i.sent).sort((a, b) => a.sendAt - b.sendAt);
      if (!pending.length) {
        return reply(interaction, { embeds: [embed('📰 Geplante Neuigkeiten', 'Keine geplanten Neuigkeiten. Nutze `/news schedule`.')], ...EPHEMERAL() });
      }
      const e = embed(`📰 Geplante Neuigkeiten (${pending.length})`);
      for (const item of pending.slice(0, 25)) {
        e.addFields({
          name: `#${item.id} · ${timestamp(item.sendAt)}`,
          value: `**Titel:** ${item.title}\n**Kanal:** <#${item.channelId}>${item.roleId ? `\n**Ping:** <@&${item.roleId}>` : ''}\n**Geplant von:** <@${item.createdBy}>`,
        });
      }
      return reply(interaction, { embeds: [e], ...EPHEMERAL() });
    }

    if (sub === 'cancel') {
      const id = interaction.options.getString('id').trim().replace(/^#/, '');
      const idx = g.news.scheduled.findIndex((i) => i.id === id && !i.sent);
      if (idx === -1) {
        return reply(interaction, { embeds: [errEmbed('Geplante Neuigkeit nicht gefunden.')], ...EPHEMERAL() });
      }
      const [removed] = g.news.scheduled.splice(idx, 1);
      store.save();
      return reply(interaction, {
        embeds: [okEmbed(`Geplante Neuigkeit **#${removed.id}** ("${removed.title}") wurde abgesagt.`)],
        ...EPHEMERAL(),
      });
    }
  },
};

module.exports = {
  commands: [newsCmd],
  init: (client) => {
    setTimeout(() => sweepScheduledNews(client).catch((err) => console.error('[NexBot] News:', err.message)), 5000);
    setInterval(() => {
      sweepScheduledNews(client).catch((err) => console.error('[NexBot] News:', err.message));
    }, 15 * 1000);
  },
  parseWhen,
  sweepScheduledNews,
};
