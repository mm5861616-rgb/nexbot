const {
  SlashCommandBuilder,
  PermissionFlagsBits,
  ChannelType,
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  StringSelectMenuBuilder,
  AttachmentBuilder,
} = require('discord.js');
const fs = require('node:fs');
const path = require('node:path');
const store = require('../lib/store');
const { embed, okEmbed, errEmbed, EPHEMERAL, parseDuration, formatDuration, timestamp, slugify } = require('../lib/helpers');
const { reply, defer, send, dm } = require('../lib/respond');
const { logEvent } = require('../lib/logs');
const { isPremiumGuild } = require('../lib/premium');

const PRIORITIES = {
  urgent: { emoji: '🔴', label: 'Dringend' },
  high: { emoji: '🟠', label: 'Hoch' },
  medium: { emoji: '🟡', label: 'Mittel' },
  low: { emoji: '🟢', label: 'Niedrig' },
};
const PRIORITY_PREFIX_RE = /^[🔴🟠🟡🟢]-?/u;

function categories(g) {
  if (!g.tickets.categories.length) g.tickets.categories = ['Allgemein', 'Support', 'Bug'];
  return g.tickets.categories;
}

function panelEmbed(g) {
  return embed(
    g.tickets.title || '🎫 Support-Tickets',
    g.tickets.text || 'Wähle unten eine Kategorie aus, um ein Ticket zu öffnen.\nUnser Team meldet sich so schnell wie möglich bei dir.',
  );
}

function panelRow(g) {
  const menu = new StringSelectMenuBuilder()
    .setCustomId('ticket:select')
    .setPlaceholder('Kategorie auswählen...')
    .addOptions(
      categories(g)
        .slice(0, 25)
        .map((c) => ({ label: c.slice(0, 100), value: c.slice(0, 100) })),
    );
  return new ActionRowBuilder().addComponents(menu);
}

function ticketButtons() {
  return new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId('ticket:claim').setLabel('Übernehmen').setEmoji('🙋').setStyle(ButtonStyle.Success),
    new ButtonBuilder().setCustomId('ticket:close').setLabel('Schließen').setEmoji('🔒').setStyle(ButtonStyle.Danger),
  );
}

function welcomeEmbed(userId, category, ticket) {
  const claimed = ticket?.claimedBy ? `<@${ticket.claimedBy}>` : 'Noch niemand';
  const e = embed(
    `🎫 Ticket – ${category}`,
    `Hallo <@${userId}>, danke für dein Ticket!\nEin Teammitglied wird sich so schnell wie möglich um dein Anliegen kümmern.`,
  );
  e.addFields(
    { name: 'Kategorie', value: category, inline: true },
    { name: 'Erstellt von', value: `<@${userId}>`, inline: true },
    { name: 'Übernommen von', value: claimed, inline: true },
  );
  if (ticket?.priority && PRIORITIES[ticket.priority]) {
    e.addFields({ name: 'Priorität', value: `${PRIORITIES[ticket.priority].emoji} ${PRIORITIES[ticket.priority].label}`, inline: true });
  }
  if (ticket?.createdAt) e.addFields({ name: 'Erstellt am', value: timestamp(ticket.createdAt), inline: true });
  return e;
}

async function refreshPanel(client, guild, g) {
  const channel =
    guild.channels.cache.get(g.tickets.panelChannelId) || (await guild.channels.fetch(g.tickets.panelChannelId).catch(() => null));
  if (!channel || !channel.isTextBased()) return null;
  const payload = { embeds: [panelEmbed(g)], components: [panelRow(g)] };
  if (g.tickets.panelMessageId) {
    const msg = await channel.messages.fetch(g.tickets.panelMessageId).catch(() => null);
    if (msg) {
      await msg.edit(payload);
      return msg;
    }
  }
  const msg = await send(channel, payload);
  g.tickets.panelMessageId = msg.id;
  store.save();
  return msg;
}

function isTeam(member, g, ticket) {
  if (!member) return false;
  if (member.permissions.has(PermissionFlagsBits.ManageChannels) || member.id === member.guild.ownerId) return true;
  if (g.tickets.supportRoleId && member.roles.cache.has(g.tickets.supportRoleId)) return true;
  if (ticket?.claimedBy === member.id) return true;
  return false;
}

async function updateWelcome(guild, ticket, g) {
  try {
    const channel = guild.channels.cache.get(ticket.channelId) || (await guild.channels.fetch(ticket.channelId).catch(() => null));
    if (!channel) return;
    const msg = await channel.messages.fetch(ticket.welcomeMessageId).catch(() => null);
    if (!msg) return;
    await msg.edit({ embeds: [welcomeEmbed(ticket.userId, ticket.category, ticket)], components: [ticketButtons()] });
  } catch {}
}

async function createTicket(client, guild, user, category, opener = null) {
  const g = store.getGuild(guild.id);
  const now = Date.now();

  const block = g.tickets.blocked[user.id];
  if (block) {
    if (block.until === null || block.until > now) {
      return {
        error: `Du bist von Tickets gesperrt.${block.reason ? `\n**Grund:** ${block.reason}` : ''}${block.until ? `\n**Bis:** ${timestamp(block.until)}` : ''}`,
      };
    }
    delete g.tickets.blocked[user.id];
    store.save();
  }

  const existing = Object.values(g.tickets.open).find((t) => t.userId === user.id);
  if (existing) {
    return { error: `Du hast bereits ein offenes Ticket: <#${existing.channelId}>` };
  }

  const supportRole = g.tickets.supportRoleId ? guild.roles.cache.get(g.tickets.supportRoleId) : null;
  const allowMember = [
    PermissionFlagsBits.ViewChannel,
    PermissionFlagsBits.SendMessages,
    PermissionFlagsBits.ReadMessageHistory,
    PermissionFlagsBits.AttachFiles,
    PermissionFlagsBits.EmbedLinks,
  ];
  const overwrites = [
    { id: guild.id, deny: [PermissionFlagsBits.ViewChannel] },
    { id: user.id, allow: allowMember },
    {
      id: client.user.id,
      allow: [...allowMember, PermissionFlagsBits.ManageChannels, PermissionFlagsBits.ManageMessages, PermissionFlagsBits.MentionEveryone],
    },
  ];
  if (supportRole) overwrites.push({ id: supportRole.id, allow: allowMember });

  const base = `ticket-${slugify(user.username)}`;
  let name = base;
  let i = 1;
  while (guild.channels.cache.some((c) => c.name === name && c.parentId === (g.tickets.categoryId || null))) {
    name = `${base}-${i++}`;
  }

  let channel;
  try {
    channel = await guild.channels.create({
      name,
      type: ChannelType.GuildText,
      parent: g.tickets.categoryId || null,
      permissionOverwrites: overwrites,
      topic: `Ticket von ${user.tag} · Kategorie: ${category}`,
    });
  } catch (err) {
    return { error: `Ticket-Kanal konnte nicht erstellt werden: ${err.message}` };
  }

  const ticket = {
    channelId: channel.id,
    userId: user.id,
    userTag: user.tag,
    category,
    claimedBy: null,
    priority: null,
    createdAt: now,
    welcomeMessageId: null,
    openedBy: opener?.id || user.id,
  };

  let welcomeMsg = null;
  try {
    welcomeMsg = await send(channel, { embeds: [welcomeEmbed(user.id, category, ticket)], components: [ticketButtons()] });
    ticket.welcomeMessageId = welcomeMsg.id;
  } catch {}
  if (supportRole) {
    await send(channel, {
      content: `<@&${supportRole.id}> Neues Ticket von <@${user.id}>`,
      allowedMentions: { roles: [supportRole.id] },
    }).catch(() => {});
  }

  g.tickets.open[channel.id] = ticket;
  store.save();
  await logEvent(guild, embed('🎫 Neues Ticket', `${channel} von <@${user.id}>\n**Kategorie:** ${category}${opener ? `\n**Eröffnet von:** <@${opener.id}>` : ''}`));
  return { channel, ticket };
}

function oldestMessageId(batch) {
  const arr = [...batch.values()];
  // Discord-Snowflakes sind numerisch und nach Zeit sortiert
  if (arr.every((m) => /^\d+$/.test(String(m.id)))) {
    return arr.reduce((min, m) => (BigInt(m.id) < BigInt(min) ? m.id : min), arr[0].id);
  }
  return arr.reduce((oldest, m) => (m.createdTimestamp < oldest.createdTimestamp ? m : oldest), arr[0]).id;
}

async function fetchTranscriptMessages(channel, limit) {
  const all = new Map();
  let before;
  while (all.size < limit) {
    const batch = await channel.messages.fetch({
      limit: Math.min(100, limit - all.size),
      ...(before ? { before } : {}),
    });
    if (!batch || !batch.size) break;
    for (const [id, m] of batch) {
      if (!all.has(id)) all.set(id, m);
    }
    const nextBefore = oldestMessageId(batch);
    if (nextBefore === before) break;
    before = nextBefore;
    if (batch.size < 100) break;
  }
  return [...all.values()].slice(0, limit).sort((a, b) => a.createdTimestamp - b.createdTimestamp);
}

async function buildTranscriptText(channel, limit = 500) {
  const msgs = await fetchTranscriptMessages(channel, limit);
  const lines = msgs.map((m) => {
    const time = new Date(m.createdTimestamp).toISOString();
    const author = `${m.author.tag} (${m.author.id})`;
    const content = m.content || '';
    const embeds = m.embeds.length ? ` [Embed: ${m.embeds.map((e) => e.title || e.description || '').join(' | ').slice(0, 200)}]` : '';
    const att = m.attachments.size ? ` [Anhänge: ${[...m.attachments.values()].map((a) => a.url).join(', ')}]` : '';
    return `[${time}] ${author}: ${content}${embeds}${att}`;
  });
  return lines.join('\n') || 'Keine Nachrichten.';
}

function writeTranscript(guildId, channel, text) {
  const dir = path.join(store.dataDir, 'transcripts');
  fs.mkdirSync(dir, { recursive: true });
  const fileName = `ticket-${slugify(channel.name)}-${Date.now()}.txt`;
  const filePath = path.join(dir, fileName);
  const header = `NexBot Ticket-Transcript\nServer: ${channel.guild.name} (${channel.guild.id})\nKanal: #${channel.name}\nErstellt: ${new Date().toISOString()}\n\n`;
  fs.writeFileSync(filePath, header + text, 'utf8');
  return { fileName, filePath };
}

async function closeTicket(client, guild, channel, opts = {}) {
  const g = store.getGuild(guild.id);
  const ticket = g.tickets.open[channel.id];
  if (!ticket) return { error: 'Dieser Kanal ist kein offenes Ticket.' };

  const transcriptLimit = isPremiumGuild(guild.id) ? 5000 : 500;
  const text = await buildTranscriptText(channel, transcriptLimit).catch(() => 'Transcript konnte nicht erstellt werden.');
  const { fileName, filePath } = writeTranscript(guild.id, channel, text);

  const record = {
    ...ticket,
    closedAt: Date.now(),
    closedBy: opts.closedBy || null,
    closeReason: opts.reason || null,
    transcriptFile: fileName,
    channelName: channel.name,
  };
  g.tickets.closed.push(record);
  if (g.tickets.closed.length > 500) g.tickets.closed.splice(0, g.tickets.closed.length - 500);
  delete g.tickets.open[channel.id];
  store.save();

  const logEmbed = embed(
    '🔒 Ticket geschlossen',
    `**Kanal:** ${channel.name}\n**Ersteller:** <@${ticket.userId}>\n**Kategorie:** ${ticket.category}\n**Geschlossen von:** ${opts.closedBy ? `<@${opts.closedBy}>` : 'System'}${opts.reason ? `\n**Grund:** ${opts.reason}` : ''}`,
  );
  const logChannel = g.logging?.channelId ? guild.channels.cache.get(g.logging.channelId) : null;
  if (logChannel?.isTextBased()) {
    await send(logChannel, {
      embeds: [logEmbed],
      files: [new AttachmentBuilder(filePath, { name: fileName })],
    }).catch(() => {});
  } else {
    await logEvent(guild, logEmbed);
  }

  try {
    const creator = await client.users.fetch(ticket.userId);
    await dm(creator, {
      embeds: [
        embed(
          `🎫 Dein Ticket auf ${guild.name} wurde geschlossen`,
          `**Kategorie:** ${ticket.category}${opts.reason ? `\n**Grund:** ${opts.reason}` : ''}\n\nDas Transcript findest du im Anhang.`,
        ),
      ],
      files: [new AttachmentBuilder(filePath, { name: fileName })],
    });
  } catch {}

  return { record, fileName, filePath };
}

const ticketCmd = {
  data: new SlashCommandBuilder()
    .setName('ticket')
    .setDescription('Ticket-System von NexBot')
    .addSubcommand((s) =>
      s
        .setName('setup')
        .setDescription('Richtet das Ticket-Panel ein und sendet es')
        .addChannelOption((o) => o.setName('kanal').setDescription('Kanal für das Panel').setRequired(true).addChannelTypes(ChannelType.GuildText))
        .addRoleOption((o) => o.setName('support_rolle').setDescription('Rolle, die Tickets sieht und übernimmt').setRequired(true))
        .addChannelOption((o) => o.setName('kategorie').setDescription('Discord-Kategorie für neue Ticket-Kanäle').addChannelTypes(ChannelType.GuildCategory))
        .addStringOption((o) => o.setName('titel').setDescription('Titel des Panels').setMaxLength(256))
        .addStringOption((o) => o.setName('text').setDescription('Beschreibung des Panels').setMaxLength(2000)),
    )
    .addSubcommand((s) =>
      s
        .setName('category-add')
        .setDescription('Fügt eine Ticket-Kategorie hinzu')
        .addStringOption((o) => o.setName('name').setDescription('Name der Kategorie').setRequired(true).setMaxLength(100)),
    )
    .addSubcommand((s) =>
      s
        .setName('category-remove')
        .setDescription('Entfernt eine Ticket-Kategorie')
        .addStringOption((o) => o.setName('name').setDescription('Name der Kategorie').setRequired(true).setMaxLength(100)),
    )
    .addSubcommand((s) =>
      s
        .setName('open')
        .setDescription('Öffnet selbst ein Ticket')
        .addStringOption((o) => o.setName('kategorie').setDescription('Kategorie (Standard: erste Kategorie)').setMaxLength(100)),
    )
    .addSubcommand((s) => s.setName('claim').setDescription('Übernimmt das Ticket in diesem Kanal'))
    .addSubcommand((s) => s.setName('unclaim').setDescription('Gibt das Ticket wieder frei'))
    .addSubcommand((s) =>
      s
        .setName('close')
        .setDescription('Schließt das Ticket in diesem Kanal')
        .addStringOption((o) => o.setName('grund').setDescription('Grund für die Schließung').setMaxLength(300)),
    )
    .addSubcommand((s) =>
      s
        .setName('add')
        .setDescription('Fügt ein Mitglied zum Ticket hinzu')
        .addUserOption((o) => o.setName('mitglied').setDescription('Mitglied').setRequired(true)),
    )
    .addSubcommand((s) =>
      s
        .setName('remove')
        .setDescription('Entfernt ein Mitglied aus dem Ticket')
        .addUserOption((o) => o.setName('mitglied').setDescription('Mitglied').setRequired(true)),
    )
    .addSubcommand((s) =>
      s
        .setName('rename')
        .setDescription('Benennt den Ticket-Kanal um')
        .addStringOption((o) => o.setName('name').setDescription('Neuer Name').setRequired(true).setMaxLength(90)),
    )
    .addSubcommand((s) =>
      s
        .setName('prio')
        .setDescription('Setzt die Priorität des Tickets')
        .addStringOption((o) =>
          o
            .setName('priorität')
            .setDescription('Priorität')
            .setRequired(true)
            .addChoices(
              { name: '🔴 Dringend', value: 'urgent' },
              { name: '🟠 Hoch', value: 'high' },
              { name: '🟡 Mittel', value: 'medium' },
              { name: '🟢 Niedrig', value: 'low' },
              { name: 'Keine', value: 'none' },
            ),
        ),
    )
    .addSubcommand((s) => s.setName('list').setDescription('Zeigt alle offenen Tickets'))
    .addSubcommand((s) => s.setName('transcript').setDescription('Erstellt ein Transcript dieses Tickets'))
    .addSubcommand((s) =>
      s
        .setName('block')
        .setDescription('Sperrt ein Mitglied für Tickets')
        .addUserOption((o) => o.setName('mitglied').setDescription('Mitglied').setRequired(true))
        .addStringOption((o) => o.setName('grund').setDescription('Grund').setMaxLength(300))
        .addStringOption((o) => o.setName('dauer').setDescription('Dauer z.B. 1d, 1w (leer = dauerhaft)')),
    )
    .addSubcommand((s) =>
      s
        .setName('unblock')
        .setDescription('Hebt die Ticket-Sperre eines Mitglieds auf')
        .addUserOption((o) => o.setName('mitglied').setDescription('Mitglied').setRequired(true)),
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
      const channel = interaction.options.getChannel('kanal');
      const role = interaction.options.getRole('support_rolle');
      const cat = interaction.options.getChannel('kategorie');
      g.tickets.panelChannelId = channel.id;
      g.tickets.panelMessageId = null;
      g.tickets.supportRoleId = role.id;
      g.tickets.categoryId = cat ? cat.id : null;
      g.tickets.title = interaction.options.getString('titel') || null;
      g.tickets.text = interaction.options.getString('text') || null;
      categories(g);
      store.save();
      await defer(interaction);
      try {
        const msg = await refreshPanel(interaction.client, guild, g);
        return reply(interaction, {
          embeds: [okEmbed(`Ticket-Panel wurde in ${channel} eingerichtet. [Zum Panel](${msg.url})`)],
          ...EPHEMERAL(),
        });
      } catch (err) {
        return reply(interaction, { embeds: [errEmbed(`Panel konnte nicht gesendet werden: ${err.message}`)], ...EPHEMERAL() });
      }
    }

    if (sub === 'category-add' || sub === 'category-remove') {
      if (!member.permissions.has(PermissionFlagsBits.ManageChannels)) {
        return reply(interaction, { embeds: [errEmbed('Du benötigst die Berechtigung „Kanäle verwalten“.')], ...EPHEMERAL() });
      }
      const name = interaction.options.getString('name').trim();
      const cats = categories(g);
      if (sub === 'category-add') {
        if (cats.length >= 25) return reply(interaction, { embeds: [errEmbed('Maximal 25 Kategorien möglich.')], ...EPHEMERAL() });
        if (cats.some((c) => c.toLowerCase() === name.toLowerCase())) {
          return reply(interaction, { embeds: [errEmbed('Diese Kategorie existiert bereits.')], ...EPHEMERAL() });
        }
        cats.push(name);
        store.save();
        if (g.tickets.panelChannelId) await refreshPanel(interaction.client, guild, g).catch(() => {});
        return reply(interaction, { embeds: [okEmbed(`Kategorie **${name}** wurde hinzugefügt.`)], ...EPHEMERAL() });
      }
      const idx = cats.findIndex((c) => c.toLowerCase() === name.toLowerCase());
      if (idx === -1) return reply(interaction, { embeds: [errEmbed('Kategorie nicht gefunden.')], ...EPHEMERAL() });
      if (cats.length <= 1) return reply(interaction, { embeds: [errEmbed('Mindestens eine Kategorie muss bleiben.')], ...EPHEMERAL() });
      cats.splice(idx, 1);
      store.save();
      if (g.tickets.panelChannelId) await refreshPanel(interaction.client, guild, g).catch(() => {});
      return reply(interaction, { embeds: [okEmbed(`Kategorie **${name}** wurde entfernt.`)], ...EPHEMERAL() });
    }

    if (sub === 'open') {
      if (!g.tickets.panelChannelId) {
        return reply(interaction, { embeds: [errEmbed('Das Ticket-System ist noch nicht eingerichtet. Ein Admin kann `/ticket setup` nutzen.')], ...EPHEMERAL() });
      }
      const cats = categories(g);
      const wanted = interaction.options.getString('kategorie');
      let category = cats[0];
      if (wanted) {
        const found = cats.find((c) => c.toLowerCase() === wanted.trim().toLowerCase());
        if (!found) return reply(interaction, { embeds: [errEmbed(`Kategorie nicht gefunden. Verfügbar: ${cats.map((c) => `\`${c}\``).join(', ')}`)], ...EPHEMERAL() });
        category = found;
      }
      await defer(interaction);
      const res = await createTicket(interaction.client, guild, interaction.user, category, interaction.user);
      if (res.error) return reply(interaction, { embeds: [errEmbed(res.error)] });
      return reply(interaction, { embeds: [okEmbed(`Dein Ticket wurde erstellt: ${res.channel}`)] });
    }

    if (sub === 'list') {
      const open = Object.values(g.tickets.open);
      if (!open.length) return reply(interaction, { embeds: [embed('🎫 Offene Tickets', 'Aktuell gibt es keine offenen Tickets.')], ...EPHEMERAL() });
      const e = embed(`🎫 Offene Tickets (${open.length})`);
      for (const t of open.slice(0, 25)) {
        const prio = t.priority ? `${PRIORITIES[t.priority]?.emoji || ''} ` : '';
        e.addFields({
          name: `${prio}<#${t.channelId}> · ${t.category}`,
          value: `**Ersteller:** <@${t.userId}>\n**Status:** ${t.claimedBy ? `Übernommen von <@${t.claimedBy}>` : 'Wartet auf Team'}\n**Erstellt:** ${timestamp(t.createdAt)}`,
        });
      }
      return reply(interaction, { embeds: [e], ...EPHEMERAL() });
    }

    if (sub === 'block' || sub === 'unblock') {
      if (!member.permissions.has(PermissionFlagsBits.ManageChannels)) {
        return reply(interaction, { embeds: [errEmbed('Du benötigst die Berechtigung „Kanäle verwalten“.')], ...EPHEMERAL() });
      }
      const target = interaction.options.getUser('mitglied');
      if (sub === 'block') {
        const reason = interaction.options.getString('grund') || null;
        const dauer = interaction.options.getString('dauer');
        let until = null;
        if (dauer) {
          const ms = parseDuration(dauer);
          if (!ms) return reply(interaction, { embeds: [errEmbed('Ungültige Dauer. Beispiele: `1d`, `1w`, `30d`.')], ...EPHEMERAL() });
          until = Date.now() + ms;
        }
        g.tickets.blocked[target.id] = { reason, until, blockedBy: interaction.user.id, blockedAt: Date.now() };
        store.save();
        return reply(interaction, {
          embeds: [okEmbed(`**${target.tag}** kann keine Tickets mehr öffnen.${until ? ` Gesperrt bis ${timestamp(until)}.` : ' Dauerhaft gesperrt.'}`)],
          ...EPHEMERAL(),
        });
      }
      if (!g.tickets.blocked[target.id]) {
        return reply(interaction, { embeds: [errEmbed('Dieses Mitglied ist nicht gesperrt.')], ...EPHEMERAL() });
      }
      delete g.tickets.blocked[target.id];
      store.save();
      return reply(interaction, { embeds: [okEmbed(`Ticket-Sperre von **${target.tag}** wurde aufgehoben.`)], ...EPHEMERAL() });
    }

    // Ab hier: nur in einem Ticket-Kanal
    const channel = interaction.channel;
    const ticket = g.tickets.open[channel?.id];
    if (!ticket) {
      return reply(interaction, { embeds: [errEmbed('Dieser Befehl funktioniert nur in einem offenen Ticket-Kanal.')], ...EPHEMERAL() });
    }

    if (sub === 'claim') {
      if (!isTeam(member, g, ticket)) {
        return reply(interaction, { embeds: [errEmbed('Nur das Support-Team kann Tickets übernehmen.')], ...EPHEMERAL() });
      }
      if (ticket.userId === interaction.user.id) {
        return reply(interaction, { embeds: [errEmbed('Du kannst dein eigenes Ticket nicht übernehmen.')], ...EPHEMERAL() });
      }
      if (ticket.claimedBy === interaction.user.id) {
        return reply(interaction, { embeds: [errEmbed('Du hast dieses Ticket bereits übernommen.')], ...EPHEMERAL() });
      }
      ticket.claimedBy = interaction.user.id;
      store.save();
      await updateWelcome(guild, ticket, g);
      await logEvent(guild, embed('🙋 Ticket übernommen', `${channel} wurde von <@${interaction.user.id}> übernommen.`));
      return reply(interaction, { embeds: [okEmbed(`Du hast ${channel} übernommen.`)] });
    }

    if (sub === 'unclaim') {
      if (ticket.claimedBy !== interaction.user.id && !member.permissions.has(PermissionFlagsBits.ManageChannels)) {
        return reply(interaction, { embeds: [errEmbed('Nur wer das Ticket übernommen hat, kann es freigeben.')], ...EPHEMERAL() });
      }
      if (!ticket.claimedBy) {
        return reply(interaction, { embeds: [errEmbed('Dieses Ticket ist aktuell nicht übernommen.')], ...EPHEMERAL() });
      }
      ticket.claimedBy = null;
      store.save();
      await updateWelcome(guild, ticket, g);
      return reply(interaction, { embeds: [okEmbed('Das Ticket wurde wieder freigegeben.')] });
    }

    if (sub === 'close') {
      const isCreator = ticket.userId === interaction.user.id;
      if (!isCreator && !isTeam(member, g, ticket)) {
        return reply(interaction, { embeds: [errEmbed('Nur der Ersteller oder das Support-Team kann das Ticket schließen.')], ...EPHEMERAL() });
      }
      await defer(interaction);
      const reason = interaction.options.getString('grund') || null;
      const res = await closeTicket(interaction.client, guild, channel, { closedBy: interaction.user.id, reason });
      if (res.error) return reply(interaction, { embeds: [errEmbed(res.error)] });
      await reply(interaction, { embeds: [okEmbed(`Ticket geschlossen. Transcript: \`${res.fileName}\``)] });
      await send(channel, {
        embeds: [embed('🔒 Ticket geschlossen', `Dieses Ticket wurde von <@${interaction.user.id}> geschlossen. Der Kanal wird in wenigen Sekunden gelöscht.`)],
      }).catch(() => {});
      setTimeout(() => channel.delete(`Ticket geschlossen von ${interaction.user.tag}`).catch(() => {}), 5000);
      return;
    }

    if (sub === 'add') {
      if (!isTeam(member, g, ticket)) {
        return reply(interaction, { embeds: [errEmbed('Nur das Support-Team kann Mitglieder hinzufügen.')], ...EPHEMERAL() });
      }
      const target = interaction.options.getUser('mitglied');
      try {
        await channel.permissionOverwrites.edit(
          target.id,
          {
            ViewChannel: true,
            SendMessages: true,
            ReadMessageHistory: true,
            AttachFiles: true,
            EmbedLinks: true,
          },
          { reason: `Ticket: hinzugefügt von ${interaction.user.tag}` },
        );
        return reply(interaction, { embeds: [okEmbed(`<@${target.id}> wurde zum Ticket hinzugefügt.`)], ...EPHEMERAL() });
      } catch (err) {
        return reply(interaction, { embeds: [errEmbed(`Hinzufügen fehlgeschlagen: ${err.message}`)], ...EPHEMERAL() });
      }
    }

    if (sub === 'remove') {
      if (!isTeam(member, g, ticket)) {
        return reply(interaction, { embeds: [errEmbed('Nur das Support-Team kann Mitglieder entfernen.')], ...EPHEMERAL() });
      }
      const target = interaction.options.getUser('mitglied');
      if (target.id === ticket.userId) {
        return reply(interaction, { embeds: [errEmbed('Der Ersteller des Tickets kann nicht entfernt werden.')], ...EPHEMERAL() });
      }
      try {
        await channel.permissionOverwrites.delete(target.id, `Ticket: entfernt von ${interaction.user.tag}`);
        return reply(interaction, { embeds: [okEmbed(`<@${target.id}> wurde aus dem Ticket entfernt.`)], ...EPHEMERAL() });
      } catch (err) {
        return reply(interaction, { embeds: [errEmbed(`Entfernen fehlgeschlagen: ${err.message}`)], ...EPHEMERAL() });
      }
    }

    if (sub === 'rename') {
      if (!isTeam(member, g, ticket)) {
        return reply(interaction, { embeds: [errEmbed('Nur das Support-Team kann das Ticket umbenennen.')], ...EPHEMERAL() });
      }
      const newName = slugify(interaction.options.getString('name'));
      const prefix = ticket.priority ? `${PRIORITIES[ticket.priority].emoji}-` : '';
      try {
        await channel.setName(`${prefix}${newName}`.slice(0, 100), `Umbenannt von ${interaction.user.tag}`);
        return reply(interaction, { embeds: [okEmbed(`Ticket wurde in \`${prefix}${newName}\` umbenannt.`)], ...EPHEMERAL() });
      } catch (err) {
        return reply(interaction, { embeds: [errEmbed(`Umbenennen fehlgeschlagen: ${err.message}`)], ...EPHEMERAL() });
      }
    }

    if (sub === 'prio') {
      if (!isTeam(member, g, ticket)) {
        return reply(interaction, { embeds: [errEmbed('Nur das Support-Team kann die Priorität ändern.')], ...EPHEMERAL() });
      }
      const value = interaction.options.getString('priorität');
      const baseName = channel.name.replace(PRIORITY_PREFIX_RE, '') || 'ticket';
      if (value === 'none') {
        ticket.priority = null;
        store.save();
        await channel.setName(baseName, `Priorität entfernt von ${interaction.user.tag}`).catch(() => {});
        await updateWelcome(guild, ticket, g);
        return reply(interaction, { embeds: [okEmbed('Priorität wurde entfernt.')], ...EPHEMERAL() });
      }
      const prio = PRIORITIES[value];
      ticket.priority = value;
      store.save();
      await channel.setName(`${prio.emoji}-${baseName}`.slice(0, 100), `Priorität ${prio.label} von ${interaction.user.tag}`).catch(() => {});
      await updateWelcome(guild, ticket, g);
      return reply(interaction, { embeds: [okEmbed(`Priorität wurde auf ${prio.emoji} **${prio.label}** gesetzt.`)], ...EPHEMERAL() });
    }

    if (sub === 'transcript') {
      if (ticket.userId !== interaction.user.id && !isTeam(member, g, ticket)) {
        return reply(interaction, { embeds: [errEmbed('Keine Berechtigung für dieses Ticket.')], ...EPHEMERAL() });
      }
      await defer(interaction);
      const transcriptLimit = isPremiumGuild(guild.id) ? 5000 : 500;
      const text = await buildTranscriptText(channel, transcriptLimit).catch(() => 'Transcript konnte nicht erstellt werden.');
      const { fileName, filePath } = writeTranscript(guild.id, channel, text);
      await send(channel, {
        embeds: [embed('📄 Ticket-Transcript', `Transcript von ${channel} wurde erstellt.`)],
        files: [new AttachmentBuilder(filePath, { name: fileName })],
      });
      return reply(interaction, { embeds: [okEmbed(`Transcript \`${fileName}\` wurde in ${channel} gesendet.`)] });
    }
  },
};

async function handleClaim(interaction) {
  const guild = interaction.guild;
  const g = store.getGuild(guild.id);
  const channel = interaction.channel;
  const ticket = g.tickets.open[channel?.id];
  if (!ticket) return reply(interaction, { embeds: [errEmbed('Dieser Kanal ist kein offenes Ticket.')], ...EPHEMERAL() });
  if (!isTeam(interaction.member, g, ticket)) {
    return reply(interaction, { embeds: [errEmbed('Nur das Support-Team kann Tickets übernehmen.')], ...EPHEMERAL() });
  }
  if (ticket.userId === interaction.user.id) {
    return reply(interaction, { embeds: [errEmbed('Du kannst dein eigenes Ticket nicht übernehmen.')], ...EPHEMERAL() });
  }
  if (ticket.claimedBy === interaction.user.id) {
    return reply(interaction, { embeds: [errEmbed('Du hast dieses Ticket bereits übernommen.')], ...EPHEMERAL() });
  }
  ticket.claimedBy = interaction.user.id;
  store.save();
  await updateWelcome(guild, ticket, g);
  await logEvent(guild, embed('🙋 Ticket übernommen', `${channel} wurde von <@${interaction.user.id}> übernommen.`));
  return reply(interaction, { embeds: [okEmbed(`Du hast ${channel} übernommen.`)] });
}

module.exports = {
  commands: [ticketCmd],
  panel: { embed: panelEmbed, row: panelRow, refresh: refreshPanel },
  components: [
    {
      customId: 'ticket:select',
      handle: async (interaction) => {
        const guild = interaction.guild;
        const g = store.getGuild(guild.id);
        const category = interaction.values[0];
        if (!categories(g).includes(category)) {
          return reply(interaction, { embeds: [errEmbed('Diese Kategorie existiert nicht mehr.')], ...EPHEMERAL() });
        }
        await defer(interaction);
        const res = await createTicket(interaction.client, guild, interaction.user, category, interaction.user);
        if (res.error) return reply(interaction, { embeds: [errEmbed(res.error)] });
        return reply(interaction, { embeds: [okEmbed(`Dein Ticket wurde erstellt: ${res.channel}`)] });
      },
    },
    { customId: 'ticket:claim', handle: handleClaim },
    {
      customId: 'ticket:close',
      handle: async (interaction) => {
        const guild = interaction.guild;
        const g = store.getGuild(guild.id);
        const ticket = g.tickets.open[interaction.channel?.id];
        if (!ticket) return reply(interaction, { embeds: [errEmbed('Dieser Kanal ist kein offenes Ticket.')], ...EPHEMERAL() });
        const isCreator = ticket.userId === interaction.user.id;
        if (!isCreator && !isTeam(interaction.member, g, ticket)) {
          return reply(interaction, { embeds: [errEmbed('Keine Berechtigung.')], ...EPHEMERAL() });
        }
        const row = new ActionRowBuilder().addComponents(
          new ButtonBuilder().setCustomId('ticket:closeconfirm').setLabel('Bestätigen').setStyle(ButtonStyle.Danger),
          new ButtonBuilder().setCustomId('ticket:closecancel').setLabel('Abbrechen').setStyle(ButtonStyle.Secondary),
        );
        return reply(interaction, {
          embeds: [embed('🔒 Ticket schließen?', 'Möchtest du dieses Ticket wirklich schließen? Der Kanal wird danach gelöscht.')],
          components: [row],
          ...EPHEMERAL(),
        });
      },
    },
    {
      customId: 'ticket:closeconfirm',
      handle: async (interaction) => {
        const guild = interaction.guild;
        const g = store.getGuild(guild.id);
        const channel = interaction.channel;
        const ticket = g.tickets.open[channel?.id];
        if (!ticket) return reply(interaction, { embeds: [errEmbed('Dieser Kanal ist kein offenes Ticket.')], ...EPHEMERAL() });
        const isCreator = ticket.userId === interaction.user.id;
        if (!isCreator && !isTeam(interaction.member, g, ticket)) {
          return reply(interaction, { embeds: [errEmbed('Keine Berechtigung.')], ...EPHEMERAL() });
        }
        await defer(interaction);
        const res = await closeTicket(interaction.client, guild, channel, { closedBy: interaction.user.id });
        if (res.error) return reply(interaction, { embeds: [errEmbed(res.error)] });
        await reply(interaction, { embeds: [okEmbed(`Ticket geschlossen. Transcript: \`${res.fileName}\``)] });
        await send(channel, {
          embeds: [embed('🔒 Ticket geschlossen', `Dieses Ticket wurde von <@${interaction.user.id}> geschlossen. Der Kanal wird in wenigen Sekunden gelöscht.`)],
        }).catch(() => {});
        setTimeout(() => channel.delete(`Ticket geschlossen von ${interaction.user.tag}`).catch(() => {}), 5000);
      },
    },
    {
      customId: 'ticket:closecancel',
      handle: async (interaction) => {
        await interaction.update({ embeds: [embed('Abgebrochen', 'Das Ticket bleibt geöffnet.')], components: [] });
      },
    },
  ],
};
