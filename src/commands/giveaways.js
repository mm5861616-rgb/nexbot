const {
  SlashCommandBuilder,
  PermissionFlagsBits,
  ChannelType,
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
} = require('discord.js');
const store = require('../lib/store');
const { embed, okEmbed, errEmbed, EPHEMERAL, parseDuration, formatDuration } = require('../lib/helpers');
const { reply, defer, send } = require('../lib/respond');
const { isPremiumGuild, premiumRequiredEmbed } = require('../lib/premium');

function giveawayEmbed(item) {
  const design = item.design || {};
  const e = embed(design.title || `🎉 GIVEAWAY: ${item.prize}`, design.description || null);
  if (design.color) e.setColor(design.color);
  if (design.image) e.setImage(design.image);
  e.addFields(
    { name: 'Endet', value: item.ended ? 'Beendet' : `<t:${Math.floor(item.endsAt / 1000)}:R> (<t:${Math.floor(item.endsAt / 1000)}:f>)` },
    { name: 'Gewinner', value: `${item.winnerCount}`, inline: true },
    { name: 'Teilnehmer', value: `${item.entries.length}`, inline: true },
  );
  if (item.requiredRoleId) e.addFields({ name: 'Benötigte Rolle', value: `<@&${item.requiredRoleId}>`, inline: true });
  if (item.bonusRoleId) e.addFields({ name: 'Bonus-Los (2×)', value: `<@&${item.bonusRoleId}>`, inline: true });
  if (item.ended) {
    e.addFields({
      name: '🏆 Gewinner',
      value: item.winners?.length ? item.winners.map((id) => `<@${id}>`).join(', ') : 'Keine Teilnehmer',
    });
  } else {
    e.setFooter({ text: 'NexBot Giveaway · Klicke auf den Button, um teilzunehmen' });
  }
  return e;
}

function giveawayRow(messageId, disabled = false) {
  return new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId(`giveaway:join:${messageId}`)
      .setLabel(disabled ? 'Beendet' : 'Teilnehmen')
      .setEmoji('🎉')
      .setStyle(ButtonStyle.Primary)
      .setDisabled(disabled),
  );
}

function pickWinners(item, count) {
  const pool = [];
  for (const entry of item.entries) {
    const tickets = Math.max(1, entry.tickets || 1);
    for (let i = 0; i < tickets; i++) pool.push(entry.userId);
  }
  const winners = [];
  const used = new Set();
  while (winners.length < count && pool.length) {
    const idx = Math.floor(Math.random() * pool.length);
    const userId = pool.splice(idx, 1)[0];
    if (!used.has(userId)) {
      used.add(userId);
      winners.push(userId);
    }
  }
  return winners;
}

async function finishGiveaway(client, guild, g, messageId, item) {
  if (item.ended) return item;
  item.ended = true;
  item.winners = pickWinners(item, item.winnerCount);
  store.save();

  const channel = guild.channels.cache.get(item.channelId) || (await guild.channels.fetch(item.channelId).catch(() => null));
  if (channel?.isTextBased()) {
    const msg = await channel.messages.fetch(messageId).catch(() => null);
    if (msg) {
      await msg.edit({ embeds: [giveawayEmbed(item)], components: [giveawayRow(messageId, true)] }).catch(() => {});
    }
    if (item.winners.length) {
      await send(channel, {
        content: `🎉 Glückwunsch ${item.winners.map((id) => `<@${id}>`).join(', ')}! Ihr habt **${item.prize}** gewonnen!`,
        allowedMentions: { users: item.winners },
      }).catch(() => {});
    } else {
      await send(channel, { content: `😢 Leider hat niemand am Giveaway für **${item.prize}** teilgenommen.` }).catch(() => {});
    }
  }
  return item;
}

async function sweepGiveaways(client) {
  for (const guild of client.guilds.cache.values()) {
    const g = store.getGuild(guild.id);
    const items = g.giveaways?.items || {};
    for (const [messageId, item] of Object.entries(items)) {
      if (!item.ended && item.endsAt <= Date.now()) {
        await finishGiveaway(client, guild, g, messageId, item).catch((err) => console.error('[NexBot] Giveaway:', err.message));
      }
    }
  }
}

const giveawayCmd = {
  data: new SlashCommandBuilder()
    .setName('giveaway')
    .setDescription('Giveaways veranstalten')
    .addSubcommand((s) =>
      s
        .setName('start')
        .setDescription('Startet ein Giveaway')
        .addChannelOption((o) => o.setName('kanal').setDescription('Kanal für das Giveaway').setRequired(true).addChannelTypes(ChannelType.GuildText))
        .addStringOption((o) => o.setName('preis').setDescription('Was wird verlost?').setRequired(true).setMaxLength(200))
        .addStringOption((o) => o.setName('dauer').setDescription('Dauer z.B. 10m, 2h, 1d').setRequired(true))
        .addIntegerOption((o) => o.setName('gewinner').setDescription('Anzahl der Gewinner (1-20)').setRequired(true).setMinValue(1).setMaxValue(20))
        .addRoleOption((o) => o.setName('rolle').setDescription('Benötigte Rolle zur Teilnahme (optional)'))
        .addRoleOption((o) => o.setName('bonus_rolle').setDescription('Diese Rolle bekommt 2 Lose (optional)'))
        .addStringOption((o) => o.setName('titel').setDescription('⭐ Premium: Eigener Titel des Giveaways').setMaxLength(256))
        .addStringOption((o) => o.setName('beschreibung').setDescription('⭐ Premium: Eigene Beschreibung').setMaxLength(1000))
        .addStringOption((o) => o.setName('farbe').setDescription('⭐ Premium: Hex-Farbe, z.B. #9C58F2').setMaxLength(7))
        .addStringOption((o) => o.setName('bild').setDescription('⭐ Premium: URL eines Banner-Bildes').setMaxLength(500)),
    )
    .addSubcommand((s) =>
      s
        .setName('end')
        .setDescription('Beendet ein Giveaway sofort')
        .addStringOption((o) => o.setName('nachricht_id').setDescription('ID der Giveaway-Nachricht').setRequired(true)),
    )
    .addSubcommand((s) =>
      s
        .setName('reroll')
        .setDescription('Zieht neue Gewinner für ein beendetes Giveaway')
        .addStringOption((o) => o.setName('nachricht_id').setDescription('ID der Giveaway-Nachricht').setRequired(true)),
    ),
  execute: async (interaction) => {
    const guild = interaction.guild;
    const g = store.getGuild(guild.id);
    const sub = interaction.options.getSubcommand();
    if (!interaction.memberPermissions.has(PermissionFlagsBits.ManageGuild) && !interaction.memberPermissions.has(PermissionFlagsBits.ManageEvents)) {
      return reply(interaction, { embeds: [errEmbed('Du benötigst die Berechtigung „Server verwalten“ oder „Events verwalten“.')], ...EPHEMERAL() });
    }

    if (sub === 'start') {
      const channel = interaction.options.getChannel('kanal');
      const prize = interaction.options.getString('preis');
      const dauer = interaction.options.getString('dauer');
      const winnerCount = interaction.options.getInteger('gewinner');
      const required = interaction.options.getRole('rolle');
      const bonus = interaction.options.getRole('bonus_rolle');
      const designTitle = interaction.options.getString('titel');
      const designDescription = interaction.options.getString('beschreibung');
      const designColor = interaction.options.getString('farbe');
      const designImage = interaction.options.getString('bild');
      const wantsDesign = !!(designTitle || designDescription || designColor || designImage);
      if (wantsDesign && !isPremiumGuild(guild.id)) {
        return reply(interaction, { embeds: [premiumRequiredEmbed('Giveaway-Design')], ...EPHEMERAL() });
      }
      let design = null;
      if (wantsDesign) {
        if (designColor && !/^#?[0-9a-fA-F]{6}$/.test(designColor)) {
          return reply(interaction, { embeds: [errEmbed('Ungültige Farbe. Beispiel: `#9C58F2`.')], ...EPHEMERAL() });
        }
        if (designImage && !/^https?:\/\//i.test(designImage)) {
          return reply(interaction, { embeds: [errEmbed('Die Bild-URL muss mit `http://` oder `https://` beginnen.')], ...EPHEMERAL() });
        }
        design = {
          title: designTitle,
          description: designDescription,
          color: designColor ? parseInt(designColor.replace('#', ''), 16) : null,
          image: designImage || null,
        };
      }
      const ms = parseDuration(dauer);
      if (!ms || ms < 10000) {
        return reply(interaction, { embeds: [errEmbed('Ungültige Dauer. Mindestens 10 Sekunden. Beispiele: `10m`, `2h`, `1d`.')], ...EPHEMERAL() });
      }
      await defer(interaction);
      const item = {
        channelId: channel.id,
        prize,
        endsAt: Date.now() + ms,
        winnerCount,
        hostId: interaction.user.id,
        requiredRoleId: required ? required.id : null,
        bonusRoleId: bonus ? bonus.id : null,
        entries: [],
        ended: false,
        winners: [],
        design,
      };
      let msg;
      try {
        msg = await send(channel, {
          content: '🎉 **Neues Giveaway!**',
          embeds: [giveawayEmbed(item)],
          components: [giveawayRow('placeholder')],
        });
      } catch (err) {
        return reply(interaction, { embeds: [errEmbed(`Giveaway konnte nicht gesendet werden: ${err.message}`)] });
      }
      try {
        await msg.edit({ components: [giveawayRow(msg.id)] });
      } catch {}
      g.giveaways.items[msg.id] = item;
      store.save();
      return reply(interaction, {
        embeds: [okEmbed(`Giveaway für **${prize}** gestartet! Es endet in **${formatDuration(ms)}**.\n[Zum Giveaway](${msg.url})`)],
      });
    }

    const messageId = interaction.options.getString('nachricht_id').trim();
    const item = g.giveaways.items[messageId];
    if (!item) {
      return reply(interaction, { embeds: [errEmbed('Giveaway nicht gefunden. Prüfe die Nachrichten-ID.')], ...EPHEMERAL() });
    }

    if (sub === 'end') {
      if (item.ended) {
        return reply(interaction, { embeds: [errEmbed('Dieses Giveaway ist bereits beendet.')], ...EPHEMERAL() });
      }
      await defer(interaction);
      await finishGiveaway(interaction.client, guild, g, messageId, item);
      return reply(interaction, {
        embeds: [okEmbed(item.winners.length ? `Giveaway beendet. Gewinner: ${item.winners.map((id) => `<@${id}>`).join(', ')}` : 'Giveaway beendet. Es gab keine Teilnehmer.')],
      });
    }

    if (sub === 'reroll') {
      if (!item.ended) {
        return reply(interaction, { embeds: [errEmbed('Beende das Giveaway zuerst mit `/giveaway end`.')], ...EPHEMERAL() });
      }
      await defer(interaction);
      if (!item.entries.length) {
        return reply(interaction, { embeds: [errEmbed('Es gibt keine Teilnehmer für einen Reroll.')] });
      }
      item.winners = pickWinners(item, item.winnerCount);
      store.save();
      const channel = guild.channels.cache.get(item.channelId) || (await guild.channels.fetch(item.channelId).catch(() => null));
      if (channel?.isTextBased()) {
        const msg = await channel.messages.fetch(messageId).catch(() => null);
        if (msg) await msg.edit({ embeds: [giveawayEmbed(item)] }).catch(() => {});
        await send(channel, {
          content: `🔄 **Neue Gewinner:** ${item.winners.map((id) => `<@${id}>`).join(', ')} – Glückwunsch! Ihr habt **${item.prize}** gewonnen!`,
          allowedMentions: { users: item.winners },
        }).catch(() => {});
      }
      return reply(interaction, { embeds: [okEmbed(`Neue Gewinner: ${item.winners.map((id) => `<@${id}>`).join(', ')}`)] });
    }
  },
};

module.exports = {
  commands: [giveawayCmd],
  components: [
    {
      prefix: 'giveaway:join:',
      handle: async (interaction) => {
        const guild = interaction.guild;
        const g = store.getGuild(guild.id);
        const messageId = interaction.customId.slice('giveaway:join:'.length);
        const item = g.giveaways.items[messageId];
        if (!item) return reply(interaction, { embeds: [errEmbed('Dieses Giveaway existiert nicht mehr.')], ...EPHEMERAL() });
        if (item.ended) return reply(interaction, { embeds: [errEmbed('Dieses Giveaway ist bereits beendet.')], ...EPHEMERAL() });
        if (item.requiredRoleId && !interaction.member.roles.cache.has(item.requiredRoleId)) {
          return reply(interaction, { embeds: [errEmbed(`Du benötigst die Rolle <@&${item.requiredRoleId}> um teilzunehmen.`)], ...EPHEMERAL() });
        }
        const idx = item.entries.findIndex((e) => e.userId === interaction.user.id);
        if (idx >= 0) {
          item.entries.splice(idx, 1);
          store.save();
          await interaction.message.edit({ embeds: [giveawayEmbed(item)] }).catch(() => {});
          return reply(interaction, { embeds: [okEmbed('Deine Teilnahme wurde zurückgezogen.')], ...EPHEMERAL() });
        }
        const tickets = item.bonusRoleId && interaction.member.roles.cache.has(item.bonusRoleId) ? 2 : 1;
        item.entries.push({ userId: interaction.user.id, tickets });
        store.save();
        await interaction.message.edit({ embeds: [giveawayEmbed(item)] }).catch(() => {});
        return reply(interaction, {
          embeds: [okEmbed(`🎉 Du nimmst jetzt am Giveaway für **${item.prize}** teil!${tickets === 2 ? ' (2 Lose durch Bonus-Rolle)' : ''}`)],
          ...EPHEMERAL(),
        });
      },
    },
  ],
  init: (client) => {
    setInterval(() => {
      sweepGiveaways(client).catch((err) => console.error('[NexBot] Giveaway-Sweep:', err.message));
    }, 10 * 1000);
  },
};
