const {
  SlashCommandBuilder,
  PermissionFlagsBits,
  ChannelType,
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
} = require('discord.js');
const store = require('../lib/store');
const { embed, okEmbed, errEmbed, EPHEMERAL, parseDuration } = require('../lib/helpers');
const { reply, defer, send } = require('../lib/respond');
const { logEvent } = require('../lib/logs');
const branding = require('../lib/branding');

const raidJoins = new Map();

function verificationBranding(guildId) {
  if (!guildId) return null;
  const logo = branding.logoAttachment(guildId);
  if (logo) return { thumbnail: logo.url, files: [logo.attachment] };
  const custom = branding.brandingAttachment(guildId);
  if (custom && custom.kind === 'gif') return { image: custom.url, files: [] };
  return null;
}

function verificationEmbed(v, guildId) {
  const e = embed(
    '✅ Verifizierung',
    v.text || 'Klicke auf den Button unten, um dich zu verifizieren und den Server freizuschalten.',
  );
  const b = verificationBranding(guildId);
  if (b && b.thumbnail) e.setThumbnail(b.thumbnail);
  else if (b && b.image) e.setImage(b.image);
  return e;
}

function verificationRow() {
  return new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId('verify:click').setLabel('Verifizieren').setEmoji('✅').setStyle(ButtonStyle.Success),
  );
}

function verificationPayload(v, guildId) {
  const b = verificationBranding(guildId);
  const payload = { embeds: [verificationEmbed(v, guildId)], components: [verificationRow()] };
  if (b && b.files.length) payload.files = b.files;
  return payload;
}

function isProtectedAdmin(member) {
  return member.permissions.has(PermissionFlagsBits.ManageChannels) || member.permissions.has(PermissionFlagsBits.Administrator);
}

async function doLockdown(guild, g) {
  const everyone = guild.roles.everyone;
  const locked = [];
  let count = 0;
  for (const channel of guild.channels.cache.values()) {
    if (!channel.isTextBased() || channel.isThread()) continue;
    if (![ChannelType.GuildText, ChannelType.GuildAnnouncement].includes(channel.type)) continue;
    const ow = channel.permissionOverwrites.cache.get(everyone.id);
    const prevSend = ow
      ? ow.allow.has(PermissionFlagsBits.SendMessages)
        ? true
        : ow.deny.has(PermissionFlagsBits.SendMessages)
          ? false
          : null
      : null;
    try {
      await channel.permissionOverwrites.edit(everyone, { SendMessages: false }, { reason: 'NexBot Lockdown' });
      locked.push({ id: channel.id, prevSend });
      count++;
    } catch {}
  }
  g.protection.lockdown = true;
  g.protection.lockedChannels = locked;
  store.save();
  return count;
}

async function doUnlock(guild, g) {
  let count = 0;
  for (const entry of g.protection.lockedChannels || []) {
    const channel = guild.channels.cache.get(entry.id) || (await guild.channels.fetch(entry.id).catch(() => null));
    if (!channel) continue;
    try {
      await channel.permissionOverwrites.edit(
        guild.roles.everyone,
        { SendMessages: entry.prevSend === true ? true : entry.prevSend === false ? false : null },
        { reason: 'NexBot Lockdown beendet' },
      );
      count++;
    } catch {}
  }
  g.protection.lockdown = false;
  g.protection.lockedChannels = [];
  store.save();
  return count;
}

const verificationCmd = {
  data: new SlashCommandBuilder()
    .setName('verification')
    .setDescription('Verifizierungs-System einrichten')
    .addSubcommand((s) =>
      s
        .setName('setup')
        .setDescription('Sendet ein Verifizierungs-Panel mit Button')
        .addChannelOption((o) => o.setName('kanal').setDescription('Kanal für das Panel').setRequired(true).addChannelTypes(ChannelType.GuildText))
        .addRoleOption((o) => o.setName('rolle').setDescription('Rolle, die nach der Verifizierung vergeben wird').setRequired(true))
        .addRoleOption((o) => o.setName('unverified_rolle').setDescription('Rolle, die vor der Verifizierung entfernt wird (optional)'))
        .addStringOption((o) => o.setName('text').setDescription('Beschreibung des Panels').setMaxLength(2000)),
    )
    .addSubcommand((s) => s.setName('disable').setDescription('Schaltet die Verifizierung aus')),
  execute: async (interaction) => {
    const guild = interaction.guild;
    const g = store.getGuild(guild.id);
    const sub = interaction.options.getSubcommand();
    if (!interaction.memberPermissions.has(PermissionFlagsBits.ManageRoles)) {
      return reply(interaction, { embeds: [errEmbed('Du benötigst die Berechtigung „Rollen verwalten“.')], ...EPHEMERAL() });
    }
    if (sub === 'disable') {
      g.verification = { channelId: null, messageId: null, roleId: null, unverifiedRoleId: null, text: null };
      store.save();
      return reply(interaction, { embeds: [okEmbed('Verifizierung wurde deaktiviert.')], ...EPHEMERAL() });
    }
    const channel = interaction.options.getChannel('kanal');
    const role = interaction.options.getRole('rolle');
    const unverified = interaction.options.getRole('unverified_rolle');
    const text = interaction.options.getString('text') || null;
    const me = guild.members.me;
    if (role.position >= me.roles.highest.position) {
      return reply(interaction, { embeds: [errEmbed('Die Verifizierungs-Rolle liegt über meiner höchsten Rolle.')], ...EPHEMERAL() });
    }
    if (role.id === guild.id || role.managed) {
      return reply(interaction, { embeds: [errEmbed('Diese Rolle kann nicht vergeben werden.')], ...EPHEMERAL() });
    }
    const v = { channelId: channel.id, messageId: null, roleId: role.id, unverifiedRoleId: unverified ? unverified.id : null, text };
    await defer(interaction);
    try {
      const msg = await send(channel, verificationPayload(v, guild.id));
      v.messageId = msg.id;
      g.verification = v;
      store.save();
      return reply(interaction, { embeds: [okEmbed(`Verifizierungs-Panel wurde in ${channel} gesendet. [Zum Panel](${msg.url})`)], ...EPHEMERAL() });
    } catch (err) {
      return reply(interaction, { embeds: [errEmbed(`Panel konnte nicht gesendet werden: ${err.message}`)], ...EPHEMERAL() });
    }
  },
};

const protectionCmd = {
  data: new SlashCommandBuilder()
    .setName('protection')
    .setDescription('Server-Schutz (Guild Protection)')
    .addSubcommand((s) =>
      s
        .setName('lockdown')
        .setDescription('Sperrt alle Textkanäle (Notfall)')
        .addStringOption((o) => o.setName('grund').setDescription('Grund').setMaxLength(300)),
    )
    .addSubcommand((s) => s.setName('unlock').setDescription('Hebt den Lockdown wieder auf'))
    .addSubcommand((s) =>
      s
        .setName('honeypot')
        .setDescription('Richtet einen Honeypot-Kanal gegen Spam-Bots ein')
        .addChannelOption((o) => o.setName('kanal').setDescription('Kanal als Honeypot').setRequired(true).addChannelTypes(ChannelType.GuildText)),
    )
    .addSubcommand((s) =>
      s
        .setName('raid')
        .setDescription('Raid-Erkennung konfigurieren')
        .addBooleanOption((o) => o.setName('aktiv').setDescription('Raid-Erkennung an/aus').setRequired(true))
        .addIntegerOption((o) => o.setName('joins').setDescription('Wie viele Joins lösen Alarm aus? (Standard 5)').setMinValue(2).setMaxValue(50))
        .addIntegerOption((o) => o.setName('sekunden').setDescription('Zeitfenster in Sekunden (Standard 10)').setMinValue(3).setMaxValue(120))
        .addStringOption((o) =>
          o
            .setName('aktion')
            .setDescription('Was passiert bei einem Raid?')
            .addChoices(
              { name: 'Neue Mitglieder kicken', value: 'kick' },
              { name: 'Neue Mitglieder bannen', value: 'ban' },
              { name: 'Lockdown + kicken', value: 'lockdown' },
            ),
        ),
    )
    .addSubcommand((s) =>
      s
        .setName('joingate')
        .setDescription('Join Gate: verdächtige Konten beim Beitritt entfernen')
        .addBooleanOption((o) => o.setName('aktiv').setDescription('Join Gate an/aus').setRequired(true))
        .addIntegerOption((o) => o.setName('min_alter_tage').setDescription('Mindestalter des Kontos in Tagen (0 = aus)').setMinValue(0).setMaxValue(365))
        .addBooleanOption((o) => o.setName('bots_blocken').setDescription('Bots beim Beitritt kicken'))
        .addBooleanOption((o) => o.setName('links_blocken').setDescription('Konten mit Link im Namen kicken')),
    )
    .addSubcommand((s) => s.setName('status').setDescription('Zeigt die aktuellen Schutz-Einstellungen')),
  execute: async (interaction) => {
    const guild = interaction.guild;
    const g = store.getGuild(guild.id);
    const sub = interaction.options.getSubcommand();
    const p = g.protection;

    if (sub === 'status') {
      const e = embed('🛡️ Server-Schutz – Status')
        .addFields(
          { name: 'Verifizierung', value: g.verification.roleId ? `Aktiv · Rolle: <@&${g.verification.roleId}>` : 'Aus', inline: true },
          { name: 'Lockdown', value: p.lockdown ? '🔒 Aktiv' : 'Offen', inline: true },
          { name: 'Honeypot', value: p.honeypotChannelId ? `<#${p.honeypotChannelId}>` : 'Aus', inline: true },
          {
            name: 'Raid-Erkennung',
            value: p.raid.enabled ? `Aktiv · ${p.raid.joins} Joins / ${p.raid.seconds}s · Aktion: \`${p.raid.action}\`` : 'Aus',
          },
          {
            name: 'Join Gate',
            value: p.joingate.enabled
              ? `Aktiv${p.joingate.minAgeDays ? ` · Min. Alter: ${p.joingate.minAgeDays} Tage` : ''}${p.joingate.blockBots ? ' · Bots kicken' : ''}${p.joingate.blockLinks ? ' · Links kicken' : ''}`
              : 'Aus',
          },
        );
      return reply(interaction, { embeds: [e], ...EPHEMERAL() });
    }

    if (!isProtectedAdmin(interaction.member) && guild.ownerId !== interaction.user.id) {
      return reply(interaction, { embeds: [errEmbed('Du benötigst die Berechtigung „Kanäle verwalten“.')], ...EPHEMERAL() });
    }

    if (sub === 'lockdown') {
      if (p.lockdown) {
        return reply(interaction, { embeds: [errEmbed('Der Lockdown ist bereits aktiv. Nutze `/protection unlock`.')], ...EPHEMERAL() });
      }
      await defer(interaction);
      const count = await doLockdown(guild, g);
      const reason = interaction.options.getString('grund') || 'Kein Grund angegeben';
      await logEvent(guild, embed('🚨 Lockdown aktiviert', `**Von:** <@${interaction.user.id}>\n**Grund:** ${reason}\n**Gesperrte Kanäle:** ${count}`));
      return reply(interaction, { embeds: [okEmbed(`🔒 Lockdown aktiviert. **${count}** Kanäle wurden gesperrt.`)] });
    }

    if (sub === 'unlock') {
      if (!p.lockdown) {
        return reply(interaction, { embeds: [errEmbed('Es ist kein Lockdown aktiv.')], ...EPHEMERAL() });
      }
      await defer(interaction);
      const count = await doUnlock(guild, g);
      await logEvent(guild, embed('🔓 Lockdown beendet', `**Von:** <@${interaction.user.id}>\n**Entsperrte Kanäle:** ${count}`));
      return reply(interaction, { embeds: [okEmbed(`🔓 Lockdown beendet. **${count}** Kanäle wurden entsperrt.`)] });
    }

    if (sub === 'honeypot') {
      const channel = interaction.options.getChannel('kanal');
      p.honeypotChannelId = channel.id;
      store.save();
      try {
        await send(channel, {
          embeds: [embed('💬 Chill-Kanal', 'Hier kannst du gerne schreiben und dich unterhalten!')],
        });
      } catch {}
      await logEvent(guild, embed('🍯 Honeypot eingerichtet', `Kanal: ${channel}\nJeder menschliche User, der dort schreibt, wird sofort gebannt.`));
      return reply(interaction, {
        embeds: [okEmbed(`🍯 **${channel}** ist jetzt ein Honeypot. Jeder User, der dort schreibt, wird automatisch gebannt.`)],
        ...EPHEMERAL(),
      });
    }

    if (sub === 'raid') {
      const aktiv = interaction.options.getBoolean('aktiv');
      const joins = interaction.options.getInteger('joins');
      const seconds = interaction.options.getInteger('sekunden');
      const action = interaction.options.getString('aktion');
      p.raid = {
        enabled: aktiv,
        joins: joins ?? p.raid.joins ?? 5,
        seconds: seconds ?? p.raid.seconds ?? 10,
        action: action ?? p.raid.action ?? 'kick',
      };
      if (!aktiv) p.raidModeUntil = 0;
      store.save();
      return reply(interaction, {
        embeds: [
          okEmbed(
            aktiv
              ? `Raid-Erkennung **aktiviert**: Ab **${p.raid.joins}** Joins in **${p.raid.seconds}** Sekunden → \`${p.raid.action}\`.`
              : 'Raid-Erkennung wurde **deaktiviert**.',
          ),
        ],
        ...EPHEMERAL(),
      });
    }

    if (sub === 'joingate') {
      const aktiv = interaction.options.getBoolean('aktiv');
      const minAge = interaction.options.getInteger('min_alter_tage');
      const bots = interaction.options.getBoolean('bots_blocken');
      const links = interaction.options.getBoolean('links_blocken');
      p.joingate = {
        enabled: aktiv,
        minAgeDays: minAge ?? p.joingate.minAgeDays ?? 0,
        blockBots: bots ?? p.joingate.blockBots ?? false,
        blockLinks: links ?? p.joingate.blockLinks ?? false,
      };
      store.save();
      const jg = p.joingate;
      return reply(interaction, {
        embeds: [
          okEmbed(
            aktiv
              ? `Join Gate **aktiviert**: Mindestalter ${jg.minAgeDays} Tage${jg.blockBots ? ', Bots werden gekickt' : ''}${jg.blockLinks ? ', Links im Namen werden gekickt' : ''}.`
              : 'Join Gate wurde **deaktiviert**.',
          ),
        ],
        ...EPHEMERAL(),
      });
    }
  },
};

module.exports = {
  commands: [verificationCmd, protectionCmd],
  panel: { embed: verificationEmbed, row: verificationRow, payload: verificationPayload },
  lockdown: doLockdown,
  unlock: doUnlock,
  components: [
    {
      customId: 'verify:click',
      handle: async (interaction) => {
        const guild = interaction.guild;
        const g = store.getGuild(guild.id);
        const v = g.verification;
        if (!v.roleId) {
          return reply(interaction, { embeds: [errEmbed('Die Verifizierung ist aktuell nicht eingerichtet.')], ...EPHEMERAL() });
        }
        if (interaction.member.roles.cache.has(v.roleId)) {
          return reply(interaction, { embeds: [okEmbed('Du bist bereits verifiziert.')], ...EPHEMERAL() });
        }
        const role = guild.roles.cache.get(v.roleId);
        if (!role) {
          return reply(interaction, { embeds: [errEmbed('Die Verifizierungs-Rolle existiert nicht mehr.')], ...EPHEMERAL() });
        }
        const me = guild.members.me;
        if (role.position >= me.roles.highest.position) {
          return reply(interaction, { embeds: [errEmbed('Ich kann diese Rolle nicht vergeben (Rolle liegt über meiner höchsten Rolle).')], ...EPHEMERAL() });
        }
        await defer(interaction);
        try {
          await interaction.member.roles.add(role, 'Verifizierung');
          if (v.unverifiedRoleId) {
            await interaction.member.roles.remove(v.unverifiedRoleId, 'Verifizierung').catch(() => {});
          }
        } catch (err) {
          return reply(interaction, { embeds: [errEmbed(`Verifizierung fehlgeschlagen: ${err.message}`)] });
        }
        await logEvent(guild, embed('✅ Mitglied verifiziert', `<@${interaction.user.id}> (${interaction.user.tag}) hat sich verifiziert.`));
        return reply(interaction, {
          embeds: [okEmbed(`Willkommen auf **${guild.name}**! Du bist jetzt verifiziert.`, '✅ Verifiziert')],
        });
      },
    },
  ],
  events: {
    messageCreate: async (message, client) => {
      if (!message.guild || message.author?.bot || message.system) return;
      const g = store.getGuild(message.guild.id);
      if (!g.protection.honeypotChannelId || message.channelId !== g.protection.honeypotChannelId) return;
      const guild = message.guild;
      let banned = false;
      try {
        await message.delete().catch(() => {});
        await guild.members.ban(message.author.id, {
          reason: 'Honeypot ausgelöst (Spam-Bot)',
          deleteMessageSeconds: 3600,
        });
        banned = true;
      } catch (err) {
        await logEvent(guild, embed('⚠️ Honeypot-Fehler', `Konnte <@${message.author.id}> nicht bannen: ${err.message}`));
      }
      if (banned) {
        await logEvent(
          guild,
          embed('🍯 Honeypot ausgelöst', `**Mitglied:** ${message.author.tag} (<@${message.author.id}>)\n**Aktion:** Bann + Nachrichten gelöscht`),
        );
      }
    },
    guildMemberAdd: async (member) => {
      const guild = member.guild;
      const g = store.getGuild(guild.id);
      const p = g.protection;
      const now = Date.now();
      let removed = false;

      // Raid-Erkennung
      if (p.raid?.enabled) {
        const windowMs = p.raid.seconds * 1000;
        const joins = (raidJoins.get(guild.id) || []).filter((t) => now - t < windowMs);
        joins.push(now);
        raidJoins.set(guild.id, joins);

        const wasActive = (p.raidModeUntil || 0) > now;
        if (joins.length >= p.raid.joins || wasActive) {
          if (!wasActive) {
            p.raidModeUntil = now + Math.max(windowMs * 6, 60000);
            store.save();
            await logEvent(
              guild,
              embed(
                '🚨 Raid erkannt',
                `**${joins.length} Joins in ${p.raid.seconds} Sekunden!**\n**Aktion:** \`${p.raid.action}\`\nDer Raid-Modus bleibt für 60 Sekunden aktiv.`,
              ),
            );
            if (p.raid.action === 'lockdown') {
              await doLockdown(guild, g).catch(() => {});
            }
          }
          try {
            if (p.raid.action === 'ban' && member.bannable) {
              await member.ban({ reason: 'Raid-Schutz' });
              removed = true;
            } else if (member.kickable) {
              await member.kick(p.raid.action === 'lockdown' ? 'Raid-Schutz (Lockdown)' : 'Raid-Schutz');
              removed = true;
            }
          } catch {}
        }
      }

      if (removed) return;

      // Join Gate
      const jg = p.joingate;
      if (jg?.enabled) {
        let reason = null;
        if (member.user.bot) {
          if (jg.blockBots) reason = 'Bot-Beitritt (Join Gate)';
        } else {
          if (jg.blockLinks && /(discord\.gg|https?:\/\/|www\.)/i.test(`${member.user.username} ${member.user.globalName || ''}`)) {
            reason = 'Link im Namen (Join Gate)';
          }
          if (jg.minAgeDays > 0 && now - member.user.createdTimestamp < jg.minAgeDays * 86400000) {
            reason = `Konto jünger als ${jg.minAgeDays} Tage (Join Gate)`;
          }
        }
        if (reason) {
          try {
            if (member.kickable) {
              await member.kick(reason);
              await logEvent(guild, embed('🚪 Join Gate', `**${member.user.tag}** wurde beim Beitritt entfernt.\n**Grund:** ${reason}`));
            }
          } catch {}
        }
      }
    },
  },
  doLockdown,
  doUnlock,
};
