const {
  SlashCommandBuilder,
  PermissionFlagsBits,
  ChannelType,
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
} = require('discord.js');
const store = require('../lib/store');
const { embed, okEmbed, errEmbed, EPHEMERAL, timestamp, slugify } = require('../lib/helpers');
const { reply, defer, send, dm } = require('../lib/respond');
const { logEvent } = require('../lib/logs');

function isSupportTeam(member, g) {
  if (!member) return false;
  if (member.permissions.has(PermissionFlagsBits.ManageChannels) || member.id === member.guild.ownerId) return true;
  return !!(g.support.teamRoleId && member.roles.cache.has(g.support.teamRoleId));
}

function caseEmbed(c) {
  const e = embed(
    '🎧 Support-Anfrage',
    `Hallo <@${c.userId}>, ein Teammitglied kümmert sich gleich um dich.\nBitte bleibe im Sprach-Warteraum oder warte hier auf eine Antwort.`,
  );
  e.addFields(
    { name: 'Mitglied', value: `<@${c.userId}>`, inline: true },
    { name: 'Status', value: c.claimedBy ? `Übernommen von <@${c.claimedBy}>` : 'Wartet auf Team', inline: true },
    { name: 'Wartet seit', value: timestamp(c.createdAt), inline: true },
  );
  if (c.voiceChannelId) e.addFields({ name: 'Sprachkanal', value: `<#${c.voiceChannelId}>`, inline: false });
  return e;
}

function caseRow(c) {
  return new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId('support:claim')
      .setLabel(c.claimedBy ? 'Übernommen' : 'Übernehmen')
      .setEmoji('🙋')
      .setStyle(ButtonStyle.Success)
      .setDisabled(!!c.claimedBy),
    new ButtonBuilder().setCustomId('support:close').setLabel('Schließen').setEmoji('🔒').setStyle(ButtonStyle.Danger),
  );
}

async function updateCaseMessage(guild, c) {
  try {
    const channel = guild.channels.cache.get(c.channelId) || (await guild.channels.fetch(c.channelId).catch(() => null));
    if (!channel || !c.messageId) return;
    const msg = await channel.messages.fetch(c.messageId).catch(() => null);
    if (!msg) return;
    await msg.edit({ embeds: [caseEmbed(c)], components: [caseRow(c)] });
  } catch {}
}

async function openCase(client, guild, member, g) {
  const cfg = g.support;
  const teamRole = cfg.teamRoleId ? guild.roles.cache.get(cfg.teamRoleId) : null;
  const allow = [
    PermissionFlagsBits.ViewChannel,
    PermissionFlagsBits.SendMessages,
    PermissionFlagsBits.ReadMessageHistory,
    PermissionFlagsBits.AttachFiles,
    PermissionFlagsBits.EmbedLinks,
  ];
  const overwrites = [
    { id: guild.id, deny: [PermissionFlagsBits.ViewChannel] },
    { id: member.id, allow },
    {
      id: client.user.id,
      allow: [...allow, PermissionFlagsBits.ManageChannels, PermissionFlagsBits.ManageMessages, PermissionFlagsBits.MentionEveryone],
    },
  ];
  if (teamRole) overwrites.push({ id: teamRole.id, allow });

  const base = `support-${slugify(member.user.username)}`;
  let name = base;
  let i = 1;
  while (guild.channels.cache.some((ch) => ch.name === name && ch.parentId === (cfg.categoryId || null))) {
    name = `${base}-${i++}`;
  }

  let channel;
  try {
    channel = await guild.channels.create({
      name,
      type: ChannelType.GuildText,
      parent: cfg.categoryId || null,
      permissionOverwrites: overwrites,
      topic: `Support-Anfrage von ${member.user.tag}`,
    });
  } catch (err) {
    console.error('[NexBot] Support-Case konnte nicht erstellt werden:', err.message);
    return;
  }

  const c = {
    channelId: channel.id,
    userId: member.id,
    userTag: member.user.tag,
    createdAt: Date.now(),
    claimedBy: null,
    voiceChannelId: null,
    messageId: null,
  };

  try {
    const msg = await send(channel, {
      content: teamRole ? `<@&${teamRole.id}> Neue Support-Anfrage von <@${member.id}>` : `Neue Support-Anfrage von <@${member.id}>`,
      embeds: [caseEmbed(c)],
      components: [caseRow(c)],
      allowedMentions: teamRole ? { roles: [teamRole.id] } : { parse: [] },
    });
    c.messageId = msg.id;
  } catch {}

  cfg.cases[channel.id] = c;
  store.save();
  await logEvent(
    guild,
    embed('🎧 Neue Support-Anfrage', `**Mitglied:** <@${member.id}> (${member.user.tag})\n**Kanal:** ${channel}\n**Warteraum:** <#${cfg.waitingChannelId}>`),
  );
  try {
    const user = await client.users.fetch(member.id);
    await dm(user, {
      embeds: [
        embed('🎧 Deine Support-Anfrage', `Deine Support-Anfrage auf **${guild.name}** wurde geöffnet: ${channel}\nEin Teammitglied übernimmt sie gleich.`),
      ],
    });
  } catch {}
}

async function closeSupportCase(guild, channel, opts = {}) {
  const g = store.getGuild(guild.id);
  const c = g.support.cases[channel.id];
  if (!c) return { error: 'Dieser Kanal ist kein offener Support-Case.' };
  delete g.support.cases[channel.id];
  store.save();
  if (c.voiceChannelId) {
    const vc = guild.channels.cache.get(c.voiceChannelId);
    if (vc) await vc.delete('Support-Case geschlossen').catch(() => {});
  }
  const logEmbed = embed(
    '🎧 Support-Case geschlossen',
    `**Kanal:** ${channel.name}\n**Mitglied:** <@${c.userId}>\n**Übernommen von:** ${c.claimedBy ? `<@${c.claimedBy}>` : 'Niemand'}\n**Geschlossen von:** ${opts.closedBy ? `<@${opts.closedBy}>` : 'System'}${opts.reason ? `\n**Grund:** ${opts.reason}` : ''}`,
  );
  await logEvent(guild, logEmbed);
  return { case: c, logEmbed };
}

async function claimFlow(interaction, channel) {
  await defer(interaction);
  const guild = interaction.guild;
  const g = store.getGuild(guild.id);
  const c = channel ? g.support.cases[channel.id] : null;
  if (!c) return reply(interaction, { embeds: [errEmbed('Dieser Kanal ist kein offener Support-Case.')] });
  if (!isSupportTeam(interaction.member, g)) {
    return reply(interaction, { embeds: [errEmbed('Nur das Support-Team kann Anfragen übernehmen.')] });
  }
  if (c.userId === interaction.user.id) {
    return reply(interaction, { embeds: [errEmbed('Du kannst deine eigene Support-Anfrage nicht übernehmen.')] });
  }
  if (c.claimedBy === interaction.user.id) {
    return reply(interaction, { embeds: [errEmbed('Du hast diese Anfrage bereits übernommen.')] });
  }
  if (c.claimedBy && !interaction.member.permissions.has(PermissionFlagsBits.ManageChannels)) {
    return reply(interaction, { embeds: [errEmbed(`Diese Anfrage wurde bereits von <@${c.claimedBy}> übernommen.`)] });
  }

  c.claimedBy = interaction.user.id;
  store.save();

  // Sprach-Support-Raum erstellen, wenn das Mitglied noch im Warteraum sitzt
  const waiting = g.support.waitingChannelId ? guild.channels.cache.get(g.support.waitingChannelId) : null;
  const waitingMember = await guild.members.fetch(c.userId).catch(() => null);
  if (waiting && waitingMember && waitingMember.voice?.channelId === waiting.id && !c.voiceChannelId) {
    try {
      const overwrites = [
        { id: guild.id, deny: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.Connect] },
        {
          id: c.userId,
          allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.Connect, PermissionFlagsBits.Speak, PermissionFlagsBits.Stream],
        },
        {
          id: interaction.user.id,
          allow: [
            PermissionFlagsBits.ViewChannel,
            PermissionFlagsBits.Connect,
            PermissionFlagsBits.Speak,
            PermissionFlagsBits.MoveMembers,
            PermissionFlagsBits.ManageChannels,
          ],
        },
        {
          id: interaction.client.user.id,
          allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.Connect, PermissionFlagsBits.MoveMembers, PermissionFlagsBits.ManageChannels],
        },
      ];
      if (g.support.teamRoleId) {
        overwrites.push({
          id: g.support.teamRoleId,
          allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.Connect, PermissionFlagsBits.Speak],
        });
      }
      const voice = await guild.channels.create({
        name: `🔊 Support · ${waitingMember.displayName}`.slice(0, 100),
        type: ChannelType.GuildVoice,
        parent: waiting.parentId || null,
        permissionOverwrites: overwrites,
      });
      c.voiceChannelId = voice.id;
      store.save();
      await waitingMember.voice.setChannel(voice, 'Sprach-Support gestartet').catch(() => {});
    } catch (err) {
      console.error('[NexBot] Support-Sprachkanal:', err.message);
    }
  }

  await updateCaseMessage(guild, c);
  await logEvent(guild, embed('🙋 Support-Anfrage übernommen', `${channel} von <@${c.userId}> wurde von <@${interaction.user.id}> übernommen.`));
  const voiceNote = c.voiceChannelId ? `\nDer Sprach-Support-Raum <#${c.voiceChannelId}> ist offen – tritt bei, um mit dem Mitglied zu sprechen.` : '';
  return reply(interaction, {
    embeds: [okEmbed(`Du hast die Support-Anfrage von <@${c.userId}> übernommen.${voiceNote}`)],
  });
}

const supportCmd = {
  data: new SlashCommandBuilder()
    .setName('support')
    .setDescription('Sprach-Support mit Warteraum und Support-Cases')
    .addSubcommand((s) =>
      s
        .setName('setup')
        .setDescription('Richtet den Sprach-Warteraum und das Support-Team ein')
        .addChannelOption((o) => o.setName('warte_kanal').setDescription('Sprachkanal als Warteraum').setRequired(true).addChannelTypes(ChannelType.GuildVoice))
        .addRoleOption((o) => o.setName('team_rolle').setDescription('Rolle des Support-Teams').setRequired(true))
        .addChannelOption((o) => o.setName('kategorie').setDescription('Kategorie für Support-Kanäle').addChannelTypes(ChannelType.GuildCategory)),
    )
    .addSubcommand((s) => s.setName('disable').setDescription('Schaltet den Sprach-Support aus'))
    .addSubcommand((s) => s.setName('cases').setDescription('Zeigt alle offenen Support-Cases'))
    .addSubcommand((s) =>
      s
        .setName('claim')
        .setDescription('Übernimmt einen Support-Case')
        .addChannelOption((o) => o.setName('kanal').setDescription('Case-Kanal (Standard: aktueller Kanal)').addChannelTypes(ChannelType.GuildText)),
    )
    .addSubcommand((s) =>
      s
        .setName('close')
        .setDescription('Schließt einen Support-Case')
        .addStringOption((o) => o.setName('grund').setDescription('Grund').setMaxLength(300)),
    ),
  execute: async (interaction) => {
    const guild = interaction.guild;
    const g = store.getGuild(guild.id);
    const sub = interaction.options.getSubcommand();
    const member = interaction.member;

    if (sub === 'setup') {
      if (!member.permissions.has(PermissionFlagsBits.ManageChannels)) {
        return reply(interaction, { embeds: [errEmbed('Du benötigst die Berechtigung „Kanäle verwalten“.')], ...EPHEMERAL() });
      }
      const waiting = interaction.options.getChannel('warte_kanal');
      const role = interaction.options.getRole('team_rolle');
      const cat = interaction.options.getChannel('kategorie');
      g.support.waitingChannelId = waiting.id;
      g.support.teamRoleId = role.id;
      g.support.categoryId = cat ? cat.id : null;
      store.save();
      return reply(interaction, {
        embeds: [
          okEmbed(
            `Sprach-Support ist eingerichtet.\n**Warteraum:** ${waiting}\n**Team-Rolle:** <@&${role.id}>\n**Kategorie:** ${cat ? cat.name : 'wie Warteraum'}\n\nSobald ein Mitglied **${waiting.name}** betritt, wird automatisch ein Support-Case erstellt.`,
          ),
        ],
        ...EPHEMERAL(),
      });
    }

    if (sub === 'disable') {
      if (!member.permissions.has(PermissionFlagsBits.ManageChannels)) {
        return reply(interaction, { embeds: [errEmbed('Du benötigst die Berechtigung „Kanäle verwalten“.')], ...EPHEMERAL() });
      }
      g.support.waitingChannelId = null;
      g.support.teamRoleId = null;
      g.support.categoryId = null;
      g.support.cases = {};
      store.save();
      return reply(interaction, { embeds: [okEmbed('Sprach-Support wurde deaktiviert. Bestehende Case-Kanäle bleiben erhalten.')], ...EPHEMERAL() });
    }

    if (sub === 'cases') {
      if (!isSupportTeam(member, g) && !member.permissions.has(PermissionFlagsBits.ManageGuild)) {
        return reply(interaction, { embeds: [errEmbed('Nur das Support-Team kann die Cases sehen.')], ...EPHEMERAL() });
      }
      const cases = Object.values(g.support.cases);
      if (!cases.length) return reply(interaction, { embeds: [embed('🎧 Support-Cases', 'Aktuell gibt es keine offenen Support-Cases.')], ...EPHEMERAL() });
      const e = embed(`🎧 Offene Support-Cases (${cases.length})`);
      for (const c of cases.slice(0, 25)) {
        e.addFields({
          name: `<#${c.channelId}>`,
          value: `**Mitglied:** <@${c.userId}>\n**Status:** ${c.claimedBy ? `Übernommen von <@${c.claimedBy}>` : 'Wartet auf Team'}\n**Seit:** ${timestamp(c.createdAt)}`,
        });
      }
      return reply(interaction, { embeds: [e], ...EPHEMERAL() });
    }

    if (sub === 'claim') {
      const channel = interaction.options.getChannel('kanal') || interaction.channel;
      return claimFlow(interaction, channel);
    }

    if (sub === 'close') {
      const channel = interaction.channel;
      const c = g.support.cases[channel?.id];
      if (!c) return reply(interaction, { embeds: [errEmbed('Dieser Befehl funktioniert nur in einem offenen Support-Case.')], ...EPHEMERAL() });
      if (!isSupportTeam(member, g) && c.userId !== interaction.user.id) {
        return reply(interaction, { embeds: [errEmbed('Nur das Support-Team oder der Ersteller kann den Case schließen.')], ...EPHEMERAL() });
      }
      await defer(interaction);
      const reason = interaction.options.getString('grund') || null;
      const res = await closeSupportCase(guild, channel, { closedBy: interaction.user.id, reason });
      if (res.error) return reply(interaction, { embeds: [errEmbed(res.error)] });
      await reply(interaction, { embeds: [okEmbed('Support-Case wurde geschlossen.')] });
      await send(channel, {
        embeds: [embed('🔒 Support-Case geschlossen', `Dieser Case wurde von <@${interaction.user.id}> geschlossen. Der Kanal wird in wenigen Sekunden gelöscht.`)],
      }).catch(() => {});
      setTimeout(() => channel.delete(`Support-Case geschlossen von ${interaction.user.tag}`).catch(() => {}), 5000);
    }
  },
};

module.exports = {
  commands: [supportCmd],
  components: [
    {
      customId: 'support:claim',
      handle: async (interaction) => claimFlow(interaction, interaction.channel),
    },
    {
      customId: 'support:close',
      handle: async (interaction) => {
        const g = store.getGuild(interaction.guild.id);
        const c = g.support.cases[interaction.channel?.id];
        if (!c) return reply(interaction, { embeds: [errEmbed('Dieser Kanal ist kein offener Support-Case.')], ...EPHEMERAL() });
        if (!isSupportTeam(interaction.member, g) && c.userId !== interaction.user.id) {
          return reply(interaction, { embeds: [errEmbed('Keine Berechtigung.')], ...EPHEMERAL() });
        }
        const row = new ActionRowBuilder().addComponents(
          new ButtonBuilder().setCustomId('support:closeconfirm').setLabel('Bestätigen').setStyle(ButtonStyle.Danger),
          new ButtonBuilder().setCustomId('support:closecancel').setLabel('Abbrechen').setStyle(ButtonStyle.Secondary),
        );
        return reply(interaction, {
          embeds: [embed('🔒 Support-Case schließen?', 'Möchtest du diesen Support-Case wirklich schließen? Der Kanal wird danach gelöscht.')],
          components: [row],
          ...EPHEMERAL(),
        });
      },
    },
    {
      customId: 'support:closeconfirm',
      handle: async (interaction) => {
        const guild = interaction.guild;
        const g = store.getGuild(guild.id);
        const channel = interaction.channel;
        const c = g.support.cases[channel?.id];
        if (!c) return reply(interaction, { embeds: [errEmbed('Dieser Kanal ist kein offener Support-Case.')], ...EPHEMERAL() });
        if (!isSupportTeam(interaction.member, g) && c.userId !== interaction.user.id) {
          return reply(interaction, { embeds: [errEmbed('Keine Berechtigung.')], ...EPHEMERAL() });
        }
        await defer(interaction);
        const res = await closeSupportCase(guild, channel, { closedBy: interaction.user.id });
        if (res.error) return reply(interaction, { embeds: [errEmbed(res.error)] });
        await reply(interaction, { embeds: [okEmbed('Support-Case wurde geschlossen.')] });
        await send(channel, {
          embeds: [embed('🔒 Support-Case geschlossen', `Dieser Case wurde von <@${interaction.user.id}> geschlossen. Der Kanal wird in wenigen Sekunden gelöscht.`)],
        }).catch(() => {});
        setTimeout(() => channel.delete(`Support-Case geschlossen von ${interaction.user.tag}`).catch(() => {}), 5000);
      },
    },
    {
      customId: 'support:closecancel',
      handle: async (interaction) => {
        await interaction.update({ embeds: [embed('Abgebrochen', 'Der Support-Case bleibt geöffnet.')], components: [] });
      },
    },
  ],
  events: {
    voiceStateUpdate: async (oldState, newState, client) => {
      const guild = newState.guild || oldState.guild;
      if (!guild) return;
      const g = store.getGuild(guild.id);
      const cfg = g.support;
      if (!cfg?.waitingChannelId) return;
      const member = newState.member || oldState.member;
      if (!member || member.user.bot) return;
      if (oldState.channelId === newState.channelId) return;

      // Warteraum betreten -> Support-Case öffnen
      if (newState.channelId === cfg.waitingChannelId) {
        const existing = Object.values(cfg.cases).find((c) => c.userId === member.id);
        if (!existing) {
          await openCase(client, guild, member, g);
        }
        return;
      }

      // Warteraum verlassen -> nicht übernommenen Case abbrechen
      if (oldState.channelId === cfg.waitingChannelId) {
        const entry = Object.values(cfg.cases).find((c) => c.userId === member.id);
        if (entry && !entry.claimedBy) {
          delete cfg.cases[entry.channelId];
          store.save();
          const ch = guild.channels.cache.get(entry.channelId);
          await logEvent(guild, embed('🎧 Support-Anfrage abgebrochen', `<@${member.id}> hat den Warteraum verlassen, bevor die Anfrage übernommen wurde.`));
          if (ch) {
            await send(ch, {
              embeds: [embed('Support-Anfrage abgebrochen', `<@${member.id}> hat den Warteraum verlassen. Der Case wird geschlossen.`)],
            }).catch(() => {});
            setTimeout(() => ch.delete('Mitglied hat den Warteraum verlassen').catch(() => {}), 3000);
          }
        }
        return;
      }

      // Leeren Support-Sprachkanal löschen
      if (oldState.channelId) {
        const sc = Object.values(cfg.cases).find((c) => c.voiceChannelId === oldState.channelId);
        if (sc) {
          const channelId = oldState.channelId;
          setTimeout(async () => {
            try {
              const vc = guild.channels.cache.get(channelId);
              if (vc && vc.members.size === 0) await vc.delete('Support-Sprachkanal ist leer').catch(() => {});
            } catch {}
          }, 2000);
        }
      }
    },
  },
};
