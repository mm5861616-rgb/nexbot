const { SlashCommandBuilder, PermissionFlagsBits, ChannelType } = require('discord.js');
const store = require('../lib/store');
const {
  embed,
  okEmbed,
  errEmbed,
  EPHEMERAL,
  parseDuration,
  formatDuration,
  newCaseId,
  timestamp,
  canModerate,
} = require('../lib/helpers');
const { reply, defer, dm } = require('../lib/respond');
const { logEvent } = require('../lib/logs');

const MAX_TIMEOUT = 28 * 24 * 60 * 60 * 1000;

function createCase(guild, data) {
  const g = store.getGuild(guild.id);
  const prefix = data.type === 'warn' ? 'W' : 'M';
  const c = { id: newCaseId(prefix), createdAt: Date.now(), ...data };
  g.moderation.cases.push(c);
  if (g.moderation.cases.length > 5000) g.moderation.cases.splice(0, g.moderation.cases.length - 5000);
  store.save();
  return c;
}

function caseEmbed(guild, c) {
  const e = embed(`📋 Fall #${c.id}`)
    .addFields(
      { name: 'Aktion', value: c.type, inline: true },
      { name: 'Nutzer', value: c.userTag ? `${c.userTag} (<@${c.userId}>)` : `<@${c.userId}>`, inline: true },
      { name: 'Moderator', value: c.moderatorId ? `<@${c.moderatorId}>` : 'System', inline: true },
      { name: 'Grund', value: (c.reason || 'Kein Grund').slice(0, 1024) },
      { name: 'Zeit', value: timestamp(c.createdAt), inline: true },
    );
  if (c.durationMs) e.addFields({ name: 'Dauer', value: formatDuration(c.durationMs), inline: true });
  return e;
}

async function dmUser(client, userId, payload) {
  try {
    const user = await client.users.fetch(userId);
    await dm(user, payload);
  } catch {}
}

async function getTargetMember(interaction) {
  const user = interaction.options.getUser('mitglied');
  const member = await interaction.guild.members.fetch(user.id).catch(() => null);
  return { user, member };
}

const banCmd = {
  data: new SlashCommandBuilder()
    .setName('ban')
    .setDescription('Bannt ein Mitglied (optional auf Zeit)')
    .setDefaultMemberPermissions(PermissionFlagsBits.BanMembers)
    .addUserOption((o) => o.setName('mitglied').setDescription('Wer soll gebannt werden?').setRequired(true))
    .addStringOption((o) => o.setName('grund').setDescription('Grund für den Bann').setMaxLength(500))
    .addStringOption((o) => o.setName('dauer').setDescription('Dauer z.B. 1h, 2d, 1w (leer = permanent)'))
    .addIntegerOption((o) =>
      o.setName('nachrichten_loeschen').setDescription('Nachrichten der letzten X Tage löschen (0-7)').setMinValue(0).setMaxValue(7),
    ),
  execute: async (interaction) => {
    const guild = interaction.guild;
    const { user: target, member } = await getTargetMember(interaction);
    const reason = interaction.options.getString('grund') || 'Kein Grund angegeben';
    const dauerStr = interaction.options.getString('dauer');
    const delDays = interaction.options.getInteger('nachrichten_loeschen') ?? 0;

    if (member) {
      if (member.id === interaction.user.id) {
        return reply(interaction, { embeds: [errEmbed('Du kannst dich nicht selbst bannen.')], ...EPHEMERAL() });
      }
      if (!canModerate(interaction.member, member, guild)) {
        return reply(interaction, { embeds: [errEmbed('Du kannst dieses Mitglied nicht bannen (Rollen-Hierarchie).')], ...EPHEMERAL() });
      }
      if (!member.bannable) {
        return reply(interaction, { embeds: [errEmbed('Ich kann dieses Mitglied nicht bannen (fehlende Berechtigung oder höhere Rolle).')], ...EPHEMERAL() });
      }
    }

    let durationMs = null;
    if (dauerStr) {
      durationMs = parseDuration(dauerStr);
      if (!durationMs) {
        return reply(interaction, { embeds: [errEmbed('Ungültige Dauer. Beispiele: `1h`, `2d`, `1w` oder `1h30m`.')], ...EPHEMERAL() });
      }
    }

    await defer(interaction);
    try {
      await guild.members.ban(target.id, { reason: `${interaction.user.tag}: ${reason}`, deleteMessageSeconds: delDays * 86400 });
    } catch (err) {
      return reply(interaction, { embeds: [errEmbed(`Bann fehlgeschlagen: ${err.message}`)] });
    }

    const g = store.getGuild(guild.id);
    const c = createCase(guild, {
      type: durationMs ? 'tempban' : 'ban',
      userId: target.id,
      userTag: target.tag,
      moderatorId: interaction.user.id,
      moderatorTag: interaction.user.tag,
      reason,
      durationMs,
    });
    if (durationMs) {
      g.moderation.tempBans.push({ userId: target.id, userTag: target.tag, unbanAt: Date.now() + durationMs, reason });
      store.save();
    }
    await logEvent(guild, caseEmbed(guild, c));
    await dmUser(
      interaction.client,
      target.id,
      { embeds: [embed(`🔨 Du wurdest von **${guild.name}** gebannt`, `**Grund:** ${reason}${durationMs ? `\n**Dauer:** ${formatDuration(durationMs)}` : ''}\n**Fall:** #${c.id}`)] },
    );
    return reply(interaction, {
      embeds: [okEmbed(`**${target.tag}** wurde ${durationMs ? `für ${formatDuration(durationMs)} ` : ''}gebannt.\n**Fall:** #${c.id}\n**Grund:** ${reason}`)],
    });
  },
};

const unbanCmd = {
  data: new SlashCommandBuilder()
    .setName('unban')
    .setDescription('Entbannt einen User per ID')
    .setDefaultMemberPermissions(PermissionFlagsBits.BanMembers)
    .addStringOption((o) => o.setName('user_id').setDescription('Die ID des Users').setRequired(true))
    .addStringOption((o) => o.setName('grund').setDescription('Grund').setMaxLength(500)),
  execute: async (interaction) => {
    const guild = interaction.guild;
    const userId = interaction.options.getString('user_id').trim();
    if (!/^\d{15,25}$/.test(userId)) {
      return reply(interaction, { embeds: [errEmbed('Das ist keine gültige User-ID.')], ...EPHEMERAL() });
    }
    const reason = interaction.options.getString('grund') || 'Kein Grund angegeben';
    const banInfo = await guild.bans.fetch(userId).catch(() => null);
    if (!banInfo) {
      return reply(interaction, { embeds: [errEmbed('Dieser User ist nicht gebannt.')], ...EPHEMERAL() });
    }
    await defer(interaction);
    try {
      await guild.members.unban(userId, `${interaction.user.tag}: ${reason}`);
    } catch (err) {
      return reply(interaction, { embeds: [errEmbed(`Entbannen fehlgeschlagen: ${err.message}`)] });
    }
    const g = store.getGuild(guild.id);
    g.moderation.tempBans = g.moderation.tempBans.filter((t) => t.userId !== userId);
    store.save();
    const c = createCase(guild, {
      type: 'unban',
      userId,
      userTag: banInfo.user.tag,
      moderatorId: interaction.user.id,
      moderatorTag: interaction.user.tag,
      reason,
    });
    await logEvent(guild, caseEmbed(guild, c));
    return reply(interaction, { embeds: [okEmbed(`**${banInfo.user.tag}** wurde entbannt.\n**Fall:** #${c.id}`)] });
  },
};

const softbanCmd = {
  data: new SlashCommandBuilder()
    .setName('softban')
    .setDescription('Bannt ein Mitglied und entbannt sofort (löscht Nachrichten)')
    .setDefaultMemberPermissions(PermissionFlagsBits.BanMembers)
    .addUserOption((o) => o.setName('mitglied').setDescription('Wer?').setRequired(true))
    .addStringOption((o) => o.setName('grund').setDescription('Grund').setMaxLength(500)),
  execute: async (interaction) => {
    const guild = interaction.guild;
    const { user: target, member } = await getTargetMember(interaction);
    const reason = interaction.options.getString('grund') || 'Kein Grund angegeben';
    if (member) {
      if (member.id === interaction.user.id) {
        return reply(interaction, { embeds: [errEmbed('Das kannst du nicht mit dir selbst machen.')], ...EPHEMERAL() });
      }
      if (!canModerate(interaction.member, member, guild)) {
        return reply(interaction, { embeds: [errEmbed('Rollen-Hierarchie: Du kannst dieses Mitglied nicht softbannen.')], ...EPHEMERAL() });
      }
      if (!member.bannable) {
        return reply(interaction, { embeds: [errEmbed('Ich kann dieses Mitglied nicht bannen.')], ...EPHEMERAL() });
      }
    }
    await defer(interaction);
    try {
      await guild.members.ban(target.id, { reason: `${interaction.user.tag}: ${reason}`, deleteMessageSeconds: 604800 });
      await guild.members.unban(target.id, 'Softban');
    } catch (err) {
      return reply(interaction, { embeds: [errEmbed(`Softban fehlgeschlagen: ${err.message}`)] });
    }
    const c = createCase(guild, {
      type: 'softban',
      userId: target.id,
      userTag: target.tag,
      moderatorId: interaction.user.id,
      moderatorTag: interaction.user.tag,
      reason,
    });
    await logEvent(guild, caseEmbed(guild, c));
    return reply(interaction, { embeds: [okEmbed(`**${target.tag}** wurde softgebannt.\n**Fall:** #${c.id}`)] });
  },
};

const kickCmd = {
  data: new SlashCommandBuilder()
    .setName('kick')
    .setDescription('Kickt ein Mitglied vom Server')
    .setDefaultMemberPermissions(PermissionFlagsBits.KickMembers)
    .addUserOption((o) => o.setName('mitglied').setDescription('Wer?').setRequired(true))
    .addStringOption((o) => o.setName('grund').setDescription('Grund').setMaxLength(500)),
  execute: async (interaction) => {
    const guild = interaction.guild;
    const { user: target, member } = await getTargetMember(interaction);
    const reason = interaction.options.getString('grund') || 'Kein Grund angegeben';
    if (!member) return reply(interaction, { embeds: [errEmbed('Mitglied nicht gefunden.')], ...EPHEMERAL() });
    if (member.id === interaction.user.id) {
      return reply(interaction, { embeds: [errEmbed('Du kannst dich nicht selbst kicken.')], ...EPHEMERAL() });
    }
    if (!canModerate(interaction.member, member, guild)) {
      return reply(interaction, { embeds: [errEmbed('Rollen-Hierarchie: Du kannst dieses Mitglied nicht kicken.')], ...EPHEMERAL() });
    }
    if (!member.kickable) {
      return reply(interaction, { embeds: [errEmbed('Ich kann dieses Mitglied nicht kicken.')], ...EPHEMERAL() });
    }
    await defer(interaction);
    try {
      await member.kick(`${interaction.user.tag}: ${reason}`);
    } catch (err) {
      return reply(interaction, { embeds: [errEmbed(`Kick fehlgeschlagen: ${err.message}`)] });
    }
    const c = createCase(guild, {
      type: 'kick',
      userId: target.id,
      userTag: target.tag,
      moderatorId: interaction.user.id,
      moderatorTag: interaction.user.tag,
      reason,
    });
    await logEvent(guild, caseEmbed(guild, c));
    await dmUser(interaction.client, target.id, {
      embeds: [embed(`👢 Du wurdest von **${guild.name}** gekickt`, `**Grund:** ${reason}\n**Fall:** #${c.id}`)],
    });
    return reply(interaction, { embeds: [okEmbed(`**${target.tag}** wurde gekickt.\n**Fall:** #${c.id}`)] });
  },
};

const muteCmd = {
  data: new SlashCommandBuilder()
    .setName('mute')
    .setDescription('Setzt ein Mitglied in den Timeout')
    .setDefaultMemberPermissions(PermissionFlagsBits.ModerateMembers)
    .addUserOption((o) => o.setName('mitglied').setDescription('Wer?').setRequired(true))
    .addStringOption((o) => o.setName('dauer').setDescription('Dauer z.B. 10m, 1h, 1d (max 28d)').setRequired(true))
    .addStringOption((o) => o.setName('grund').setDescription('Grund').setMaxLength(500)),
  execute: async (interaction) => {
    const guild = interaction.guild;
    const { user: target, member } = await getTargetMember(interaction);
    const reason = interaction.options.getString('grund') || 'Kein Grund angegeben';
    let durationMs = parseDuration(interaction.options.getString('dauer'));
    if (!durationMs) {
      return reply(interaction, { embeds: [errEmbed('Ungültige Dauer. Beispiele: `10m`, `1h`, `2d`.')], ...EPHEMERAL() });
    }
    if (durationMs > MAX_TIMEOUT) durationMs = MAX_TIMEOUT;
    if (!member) return reply(interaction, { embeds: [errEmbed('Mitglied nicht gefunden.')], ...EPHEMERAL() });
    if (member.id === interaction.user.id) {
      return reply(interaction, { embeds: [errEmbed('Du kannst dich nicht selbst muten.')], ...EPHEMERAL() });
    }
    if (!canModerate(interaction.member, member, guild)) {
      return reply(interaction, { embeds: [errEmbed('Rollen-Hierarchie: Du kannst dieses Mitglied nicht muten.')], ...EPHEMERAL() });
    }
    if (!member.moderatable) {
      return reply(interaction, { embeds: [errEmbed('Ich kann dieses Mitglied nicht muten (fehlende Berechtigung oder höhere Rolle).')], ...EPHEMERAL() });
    }
    await defer(interaction);
    try {
      await member.timeout(durationMs, `${interaction.user.tag}: ${reason}`);
    } catch (err) {
      return reply(interaction, { embeds: [errEmbed(`Mute fehlgeschlagen: ${err.message}`)] });
    }
    const c = createCase(guild, {
      type: 'mute',
      userId: target.id,
      userTag: target.tag,
      moderatorId: interaction.user.id,
      moderatorTag: interaction.user.tag,
      reason,
      durationMs,
    });
    await logEvent(guild, caseEmbed(guild, c));
    await dmUser(interaction.client, target.id, {
      embeds: [embed(`🔇 Du wurdest auf **${guild.name}** stummgeschaltet`, `**Grund:** ${reason}\n**Dauer:** ${formatDuration(durationMs)}\n**Fall:** #${c.id}`)],
    });
    return reply(interaction, {
      embeds: [okEmbed(`**${target.tag}** wurde für ${formatDuration(durationMs)} stummgeschaltet.\n**Fall:** #${c.id}`)],
    });
  },
};

const unmuteCmd = {
  data: new SlashCommandBuilder()
    .setName('unmute')
    .setDescription('Hebt den Timeout eines Mitglieds auf')
    .setDefaultMemberPermissions(PermissionFlagsBits.ModerateMembers)
    .addUserOption((o) => o.setName('mitglied').setDescription('Wer?').setRequired(true))
    .addStringOption((o) => o.setName('grund').setDescription('Grund').setMaxLength(500)),
  execute: async (interaction) => {
    const guild = interaction.guild;
    const { user: target, member } = await getTargetMember(interaction);
    const reason = interaction.options.getString('grund') || 'Kein Grund angegeben';
    if (!member) return reply(interaction, { embeds: [errEmbed('Mitglied nicht gefunden.')], ...EPHEMERAL() });
    if (!member.isCommunicationDisabled()) {
      return reply(interaction, { embeds: [errEmbed('Dieses Mitglied ist nicht stummgeschaltet.')], ...EPHEMERAL() });
    }
    await defer(interaction);
    try {
      await member.timeout(null, `${interaction.user.tag}: ${reason}`);
    } catch (err) {
      return reply(interaction, { embeds: [errEmbed(`Unmute fehlgeschlagen: ${err.message}`)] });
    }
    const c = createCase(guild, {
      type: 'unmute',
      userId: target.id,
      userTag: target.tag,
      moderatorId: interaction.user.id,
      moderatorTag: interaction.user.tag,
      reason,
    });
    await logEvent(guild, caseEmbed(guild, c));
    return reply(interaction, { embeds: [okEmbed(`**${target.tag}** ist nicht mehr stummgeschaltet.\n**Fall:** #${c.id}`)] });
  },
};

const warnCmd = {
  data: new SlashCommandBuilder()
    .setName('warn')
    .setDescription('Verwarnt ein Mitglied (Warnstufen können Timeout/Kick/Bann auslösen)')
    .setDefaultMemberPermissions(PermissionFlagsBits.ModerateMembers)
    .addUserOption((o) => o.setName('mitglied').setDescription('Wer?').setRequired(true))
    .addStringOption((o) => o.setName('grund').setDescription('Grund').setRequired(true).setMaxLength(500)),
  execute: async (interaction) => {
    const guild = interaction.guild;
    const { user: target, member } = await getTargetMember(interaction);
    const reason = interaction.options.getString('grund');
    if (member) {
      if (member.id === interaction.user.id) {
        return reply(interaction, { embeds: [errEmbed('Du kannst dich nicht selbst verwarnen.')], ...EPHEMERAL() });
      }
      if (!canModerate(interaction.member, member, guild)) {
        return reply(interaction, { embeds: [errEmbed('Rollen-Hierarchie: Du kannst dieses Mitglied nicht verwarnen.')], ...EPHEMERAL() });
      }
    }
    await defer(interaction);
    const g = store.getGuild(guild.id);
    const c = createCase(guild, {
      type: 'warn',
      userId: target.id,
      userTag: target.tag,
      moderatorId: interaction.user.id,
      moderatorTag: interaction.user.tag,
      reason,
      active: true,
    });
    const activeWarns = g.moderation.cases.filter((x) => x.type === 'warn' && x.userId === target.id && x.active !== false);
    const count = activeWarns.length;
    const nextLevel = g.moderation.warnLevels.find((l) => l.warns > count);

    let consequence = '';
    const level = g.moderation.warnLevels.find((l) => l.warns === count);
    if (level && member) {
      try {
        if (level.action === 'timeout') {
          const ms = level.durationMs || 60 * 60 * 1000;
          await member.timeout(ms, `Warnstufe ${count} erreicht`);
          consequence = `Timeout (${formatDuration(ms)})`;
          const c2 = createCase(guild, {
            type: 'mute',
            userId: target.id,
            userTag: target.tag,
            moderatorId: interaction.client.user.id,
            moderatorTag: interaction.client.user.tag,
            reason: `Warnstufe ${count} erreicht`,
            durationMs: ms,
          });
          await logEvent(guild, caseEmbed(guild, c2));
        } else if (level.action === 'kick' && member.kickable) {
          await member.kick(`Warnstufe ${count} erreicht`);
          consequence = 'Kick';
          const c2 = createCase(guild, {
            type: 'kick',
            userId: target.id,
            userTag: target.tag,
            moderatorId: interaction.client.user.id,
            moderatorTag: interaction.client.user.tag,
            reason: `Warnstufe ${count} erreicht`,
          });
          await logEvent(guild, caseEmbed(guild, c2));
        } else if (level.action === 'ban' && member.bannable) {
          await member.ban({ reason: `Warnstufe ${count} erreicht` });
          consequence = 'Bann';
          const c2 = createCase(guild, {
            type: 'ban',
            userId: target.id,
            userTag: target.tag,
            moderatorId: interaction.client.user.id,
            moderatorTag: interaction.client.user.tag,
            reason: `Warnstufe ${count} erreicht`,
          });
          await logEvent(guild, caseEmbed(guild, c2));
        }
      } catch {}
    }

    await logEvent(guild, caseEmbed(guild, c));
    await dmUser(interaction.client, target.id, {
      embeds: [
        embed(
          `⚠️ Du wurdest auf **${guild.name}** verwarnt`,
          `**Grund:** ${reason}\n**Verwarnungen:** ${count}\n**Fall:** #${c.id}${consequence ? `\n**Konsequenz:** ${consequence}` : ''}`,
        ),
      ],
    });
    const e = okEmbed(
      `**${target.tag}** wurde verwarnt.\n**Fall:** #${c.id}\n**Grund:** ${reason}\n**Verwarnungen:** ${count}${consequence ? `\n**Konsequenz:** ${consequence}` : ''}${nextLevel ? `\n**Nächste Strafstufe:** ab ${nextLevel.warns} Verwarnungen (${nextLevel.label || nextLevel.action})` : ''}`,
    );
    return reply(interaction, { embeds: [e] });
  },
};

const warningsCmd = {
  data: new SlashCommandBuilder()
    .setName('warnings')
    .setDescription('Zeigt die Verwarnungen eines Mitglieds')
    .setDefaultMemberPermissions(PermissionFlagsBits.ModerateMembers)
    .addUserOption((o) => o.setName('mitglied').setDescription('Mitglied').setRequired(true)),
  execute: async (interaction) => {
    const target = interaction.options.getUser('mitglied');
    const g = store.getGuild(interaction.guild.id);
    const warns = g.moderation.cases.filter((c) => c.type === 'warn' && c.userId === target.id && c.active !== false);
    if (!warns.length) {
      return reply(interaction, { embeds: [embed(`⚠️ Verwarnungen von ${target.tag}`, 'Keine aktiven Verwarnungen.')], ...EPHEMERAL() });
    }
    const e = embed(`⚠️ Verwarnungen von ${target.tag} (${warns.length})`);
    for (const w of warns.slice(-10)) {
      e.addFields({ name: `#${w.id} – ${timestamp(w.createdAt)}`, value: `**Grund:** ${(w.reason || '-').slice(0, 500)}\n**Von:** <@${w.moderatorId}>` });
    }
    const nextLevel = g.moderation.warnLevels.find((l) => l.warns > warns.length);
    if (nextLevel) e.setFooter({ text: `Nächste Strafstufe: ab ${nextLevel.warns} Verwarnungen (${nextLevel.label || nextLevel.action})` });
    return reply(interaction, { embeds: [e], ...EPHEMERAL() });
  },
};

const delwarnCmd = {
  data: new SlashCommandBuilder()
    .setName('delwarn')
    .setDescription('Entfernt eine Verwarnung')
    .setDefaultMemberPermissions(PermissionFlagsBits.ModerateMembers)
    .addUserOption((o) => o.setName('mitglied').setDescription('Mitglied').setRequired(true))
    .addStringOption((o) => o.setName('warn_id').setDescription('ID der Verwarnung (z.B. W-ABCD1234)').setRequired(true)),
  execute: async (interaction) => {
    const target = interaction.options.getUser('mitglied');
    const id = interaction.options.getString('warn_id').trim().replace(/^#/, '');
    const g = store.getGuild(interaction.guild.id);
    const c = g.moderation.cases.find((x) => x.type === 'warn' && x.userId === target.id && x.id === id && x.active !== false);
    if (!c) {
      return reply(interaction, { embeds: [errEmbed('Verwarnung nicht gefunden.')], ...EPHEMERAL() });
    }
    c.active = false;
    c.removedBy = interaction.user.id;
    c.removedAt = Date.now();
    store.save();
    const rest = g.moderation.cases.filter((x) => x.type === 'warn' && x.userId === target.id && x.active !== false).length;
    return reply(interaction, {
      embeds: [okEmbed(`Verwarnung **#${id}** von **${target.tag}** wurde entfernt. Verbleibende Verwarnungen: ${rest}`)],
      ...EPHEMERAL(),
    });
  },
};

const modlogsCmd = {
  data: new SlashCommandBuilder()
    .setName('modlogs')
    .setDescription('Zeigt die Moderations-Fälle eines Mitglieds')
    .setDefaultMemberPermissions(PermissionFlagsBits.ModerateMembers)
    .addUserOption((o) => o.setName('mitglied').setDescription('Mitglied').setRequired(true)),
  execute: async (interaction) => {
    const target = interaction.options.getUser('mitglied');
    const g = store.getGuild(interaction.guild.id);
    const cases = g.moderation.cases.filter((c) => c.userId === target.id).slice(-10).reverse();
    if (!cases.length) {
      return reply(interaction, { embeds: [embed(`📋 Moderations-Logs von ${target.tag}`, 'Keine Fälle vorhanden.')], ...EPHEMERAL() });
    }
    const e = embed(`📋 Moderations-Logs von ${target.tag}`, `Letzte ${cases.length} Fälle`);
    for (const c of cases) {
      e.addFields({
        name: `#${c.id} · ${c.type}${c.type === 'warn' && c.active === false ? ' (entfernt)' : ''} · ${timestamp(c.createdAt)}`,
        value: `**Grund:** ${(c.reason || '-').slice(0, 400)}\n**Moderator:** <@${c.moderatorId}>${c.durationMs ? ` · **Dauer:** ${formatDuration(c.durationMs)}` : ''}`,
      });
    }
    return reply(interaction, { embeds: [e], ...EPHEMERAL() });
  },
};

const clearCmd = {
  data: new SlashCommandBuilder()
    .setName('clear')
    .setDescription('Löscht Nachrichten im Kanal')
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageMessages)
    .addIntegerOption((o) => o.setName('anzahl').setDescription('Anzahl (1-100)').setRequired(true).setMinValue(1).setMaxValue(100))
    .addUserOption((o) => o.setName('mitglied').setDescription('Nur Nachrichten dieses Mitglieds löschen')),
  execute: async (interaction) => {
    const channel = interaction.channel;
    const amount = interaction.options.getInteger('anzahl');
    const target = interaction.options.getUser('mitglied');
    if (!channel.isTextBased() || !channel.bulkDelete) {
      return reply(interaction, { embeds: [errEmbed('In diesem Kanal können keine Nachrichten gelöscht werden.')], ...EPHEMERAL() });
    }
    const me = interaction.guild.members.me;
    if (!channel.permissionsFor(me)?.has(PermissionFlagsBits.ManageMessages)) {
      return reply(interaction, { embeds: [errEmbed('Mir fehlt die Berechtigung „Nachrichten verwalten“.')], ...EPHEMERAL() });
    }
    await defer(interaction);
    try {
      const fetched = await channel.messages.fetch({ limit: amount });
      let toDelete = [...fetched.values()].filter((m) => Date.now() - m.createdTimestamp < 14 * 24 * 60 * 60 * 1000);
      if (target) toDelete = toDelete.filter((m) => m.author.id === target.id);
      if (!toDelete.length) {
        return reply(interaction, { embeds: [errEmbed('Keine löschbaren Nachrichten gefunden (Nachrichten müssen jünger als 14 Tage sein).')] });
      }
      const deleted = await channel.bulkDelete(toDelete, true);
      return reply(interaction, {
        embeds: [okEmbed(`${deleted.size} Nachricht(en) gelöscht${target ? ` von **${target.tag}**` : ''}.`)],
      });
    } catch (err) {
      return reply(interaction, { embeds: [errEmbed(`Löschen fehlgeschlagen: ${err.message}`)] });
    }
  },
};

const slowmodeCmd = {
  data: new SlashCommandBuilder()
    .setName('slowmode')
    .setDescription('Setzt den Slowmode eines Kanals')
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageChannels)
    .addIntegerOption((o) => o.setName('sekunden').setDescription('Sekunden (0 = aus, max 21600)').setRequired(true).setMinValue(0).setMaxValue(21600))
    .addChannelOption((o) => o.setName('kanal').setDescription('Kanal (Standard: aktueller Kanal)').addChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement)),
  execute: async (interaction) => {
    const channel = interaction.options.getChannel('kanal') || interaction.channel;
    const seconds = interaction.options.getInteger('sekunden');
    try {
      await channel.setRateLimitPerUser(seconds, `${interaction.user.tag}`);
      return reply(interaction, {
        embeds: [okEmbed(seconds === 0 ? `Slowmode in ${channel} wurde ausgeschaltet.` : `Slowmode in ${channel} wurde auf **${seconds} Sekunden** gesetzt.`)],
        ...EPHEMERAL(),
      });
    } catch (err) {
      return reply(interaction, { embeds: [errEmbed(`Slowmode fehlgeschlagen: ${err.message}`)], ...EPHEMERAL() });
    }
  },
};

const lockCmd = {
  data: new SlashCommandBuilder()
    .setName('lock')
    .setDescription('Sperrt einen Kanal (niemand kann mehr schreiben)')
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageChannels)
    .addChannelOption((o) => o.setName('kanal').setDescription('Kanal (Standard: aktueller Kanal)').addChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement))
    .addStringOption((o) => o.setName('grund').setDescription('Grund').setMaxLength(300)),
  execute: async (interaction) => {
    const channel = interaction.options.getChannel('kanal') || interaction.channel;
    const reason = interaction.options.getString('grund') || 'Kanal gesperrt';
    try {
      await channel.permissionOverwrites.edit(interaction.guild.roles.everyone, { SendMessages: false }, { reason: `${interaction.user.tag}: ${reason}` });
      await logEvent(interaction.guild, embed('🔒 Kanal gesperrt', `${channel} wurde von <@${interaction.user.id}> gesperrt.\n**Grund:** ${reason}`));
      return reply(interaction, { embeds: [okEmbed(`${channel} wurde gesperrt.`)], ...EPHEMERAL() });
    } catch (err) {
      return reply(interaction, { embeds: [errEmbed(`Sperren fehlgeschlagen: ${err.message}`)], ...EPHEMERAL() });
    }
  },
};

const unlockCmd = {
  data: new SlashCommandBuilder()
    .setName('unlock')
    .setDescription('Entsperrt einen Kanal wieder')
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageChannels)
    .addChannelOption((o) => o.setName('kanal').setDescription('Kanal (Standard: aktueller Kanal)').addChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement)),
  execute: async (interaction) => {
    const channel = interaction.options.getChannel('kanal') || interaction.channel;
    try {
      await channel.permissionOverwrites.edit(interaction.guild.roles.everyone, { SendMessages: null }, { reason: `${interaction.user.tag}: Kanal entsperrt` });
      await logEvent(interaction.guild, embed('🔓 Kanal entsperrt', `${channel} wurde von <@${interaction.user.id}> entsperrt.`));
      return reply(interaction, { embeds: [okEmbed(`${channel} wurde entsperrt.`)], ...EPHEMERAL() });
    } catch (err) {
      return reply(interaction, { embeds: [errEmbed(`Entsperren fehlgeschlagen: ${err.message}`)], ...EPHEMERAL() });
    }
  },
};

const nicknameCmd = {
  data: new SlashCommandBuilder()
    .setName('nickname')
    .setDescription('Ändert den Spitznamen eines Mitglieds')
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageNicknames)
    .addUserOption((o) => o.setName('mitglied').setDescription('Mitglied').setRequired(true))
    .addStringOption((o) => o.setName('name').setDescription('Neuer Spitzname (leer = zurücksetzen)').setMaxLength(32)),
  execute: async (interaction) => {
    const target = interaction.options.getUser('mitglied');
    const name = interaction.options.getString('name') || null;
    const member = await interaction.guild.members.fetch(target.id).catch(() => null);
    if (!member) return reply(interaction, { embeds: [errEmbed('Mitglied nicht gefunden.')], ...EPHEMERAL() });
    try {
      await member.setNickname(name, `${interaction.user.tag}`);
      return reply(interaction, {
        embeds: [okEmbed(name ? `Spitzname von **${target.tag}** wurde auf **${name}** gesetzt.` : `Spitzname von **${target.tag}** wurde zurückgesetzt.`)],
        ...EPHEMERAL(),
      });
    } catch (err) {
      return reply(interaction, { embeds: [errEmbed(`Umbenennen fehlgeschlagen: ${err.message}`)], ...EPHEMERAL() });
    }
  },
};

const roleCmd = {
  data: new SlashCommandBuilder()
    .setName('role')
    .setDescription('Gibt einem Mitglied eine Rolle oder entfernt sie')
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageRoles)
    .addStringOption((o) =>
      o
        .setName('aktion')
        .setDescription('Hinzufügen oder entfernen?')
        .setRequired(true)
        .addChoices({ name: 'Hinzufügen', value: 'add' }, { name: 'Entfernen', value: 'remove' }),
    )
    .addUserOption((o) => o.setName('mitglied').setDescription('Mitglied').setRequired(true))
    .addRoleOption((o) => o.setName('rolle').setDescription('Rolle').setRequired(true)),
  execute: async (interaction) => {
    const action = interaction.options.getString('aktion');
    const target = interaction.options.getUser('mitglied');
    const role = interaction.options.getRole('rolle');
    const guild = interaction.guild;
    const me = guild.members.me;
    if (role.id === guild.id || role.managed) {
      return reply(interaction, { embeds: [errEmbed('Diese Rolle kann nicht vergeben werden.')], ...EPHEMERAL() });
    }
    if (role.position >= me.roles.highest.position) {
      return reply(interaction, { embeds: [errEmbed('Diese Rolle liegt über meiner höchsten Rolle.')], ...EPHEMERAL() });
    }
    if (interaction.member.roles.highest.position <= role.position && guild.ownerId !== interaction.user.id) {
      return reply(interaction, { embeds: [errEmbed('Du kannst keine Rolle vergeben, die über deiner höchsten Rolle liegt.')], ...EPHEMERAL() });
    }
    const member = await guild.members.fetch(target.id).catch(() => null);
    if (!member) return reply(interaction, { embeds: [errEmbed('Mitglied nicht gefunden.')], ...EPHEMERAL() });
    try {
      if (action === 'add') await member.roles.add(role, `${interaction.user.tag}`);
      else await member.roles.remove(role, `${interaction.user.tag}`);
      return reply(interaction, {
        embeds: [okEmbed(action === 'add' ? `<@&${role.id}> wurde an **${target.tag}** vergeben.` : `<@&${role.id}> wurde von **${target.tag}** entfernt.`)],
        ...EPHEMERAL(),
      });
    } catch (err) {
      return reply(interaction, { embeds: [errEmbed(`Rollen-Aktion fehlgeschlagen: ${err.message}`)], ...EPHEMERAL() });
    }
  },
};

async function sweepTempBans(client) {
  const now = Date.now();
  for (const guild of client.guilds.cache.values()) {
    const g = store.getGuild(guild.id);
    const tempBans = g.moderation?.tempBans || [];
    if (!tempBans.length) continue;
    const remaining = [];
    let changed = false;
    for (const tb of tempBans) {
      if (tb.unbanAt <= now) {
        try {
          await guild.members.unban(tb.userId, 'Temporärer Bann abgelaufen');
        } catch {}
        const c = createCase(guild, {
          type: 'unban',
          userId: tb.userId,
          userTag: tb.userTag,
          moderatorId: client.user.id,
          moderatorTag: client.user.tag,
          reason: 'Temporärer Bann abgelaufen',
        });
        await logEvent(guild, caseEmbed(guild, c));
        changed = true;
      } else {
        remaining.push(tb);
      }
    }
    if (changed || remaining.length !== tempBans.length) {
      g.moderation.tempBans = remaining;
      store.save();
    }
  }
}

module.exports = {
  commands: [banCmd, unbanCmd, softbanCmd, kickCmd, muteCmd, unmuteCmd, warnCmd, warningsCmd, delwarnCmd, modlogsCmd, clearCmd, slowmodeCmd, lockCmd, unlockCmd, nicknameCmd, roleCmd],
  createCase,
  caseEmbed,
  init: (client) => {
    setInterval(() => {
      sweepTempBans(client).catch((err) => console.error('[NexBot] TempBan-Sweep:', err.message));
    }, 20 * 1000);
  },
};
