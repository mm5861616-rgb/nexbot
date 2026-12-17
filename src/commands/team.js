const {
  SlashCommandBuilder,
  PermissionFlagsBits,
  ChannelType,
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ModalBuilder,
  TextInputBuilder,
  TextInputStyle,
} = require('discord.js');
const store = require('../lib/store');
const { embed, okEmbed, errEmbed, EPHEMERAL, newCaseId, timestamp } = require('../lib/helpers');
const { reply, send, dm, withGif } = require('../lib/respond');
const { logEvent } = require('../lib/logs');

const DEFAULT_QUESTIONS = [
  'Wie alt bist du und wie sollen wir dich nennen?',
  'Warum möchtest du ins Team?',
  'Wie viel Zeit hast du pro Woche?',
  'Welche Erfahrung bringst du mit?',
  'Was macht dich zu einem guten Teammitglied?',
];

function questions(g) {
  const qs = g.team.application.questions;
  if (!Array.isArray(qs) || !qs.length) return [...DEFAULT_QUESTIONS];
  const out = qs.slice(0, 5).map((q) => String(q).slice(0, 200));
  while (out.length < 5) out.push(DEFAULT_QUESTIONS[out.length]);
  return out;
}

function isTeam(member, g) {
  if (!member) return false;
  if (member.permissions.has(PermissionFlagsBits.ManageGuild) || member.id === member.guild.ownerId) return true;
  return !!(g.team.roleId && member.roles.cache.has(g.team.roleId));
}

function applicationEmbed(app, g) {
  const statusText =
    app.status === 'accepted'
      ? `✅ Angenommen von <@${app.reviewedBy}>`
      : app.status === 'rejected'
        ? `❌ Abgelehnt von <@${app.reviewedBy}>${app.reason ? `\n**Grund:** ${app.reason}` : ''}`
        : '🕒 Offen';
  const e = embed(`📝 Bewerbung #${app.id}`, null);
  e.addFields(
    { name: 'Bewerber', value: `<@${app.userId}> (${app.userTag || 'unbekannt'})`, inline: true },
    { name: 'Status', value: statusText, inline: true },
    { name: 'Eingereicht', value: timestamp(app.createdAt), inline: true },
  );
  for (const entry of app.answers) {
    e.addFields({ name: entry.q.slice(0, 256), value: (entry.a || '-').slice(0, 1024) });
  }
  return e;
}

function applicationRow(appId, disabled = false) {
  return new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId(`team:accept:${appId}`).setLabel('Annehmen').setEmoji('✅').setStyle(ButtonStyle.Success).setDisabled(disabled),
    new ButtonBuilder().setCustomId(`team:reject:${appId}`).setLabel('Ablehnen').setEmoji('❌').setStyle(ButtonStyle.Danger).setDisabled(disabled),
  );
}

function panelEmbed(g) {
  return embed(
    '📝 Team-Bewerbung',
    `Möchtest du Teil unseres Teams werden? Klicke auf **Bewerben** und beantworte die ${questions(g).length} Fragen.\nWir melden uns bei dir!`,
  );
}

function panelRow() {
  return new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId('team:apply').setLabel('Bewerben').setEmoji('📝').setStyle(ButtonStyle.Primary),
  );
}

async function updateReviewMessage(guild, app, g) {
  try {
    const channel =
      (app.reviewChannelId && (guild.channels.cache.get(app.reviewChannelId) || (await guild.channels.fetch(app.reviewChannelId).catch(() => null)))) || null;
    if (!channel) return;
    const msg = app.reviewMessageId ? await channel.messages.fetch(app.reviewMessageId).catch(() => null) : null;
    if (!msg) return;
    await msg.edit({ embeds: [applicationEmbed(app, g)], components: [applicationRow(app.id, true)] });
  } catch {}
}

async function notifyApplicant(client, userId, payload) {
  try {
    const user = await client.users.fetch(userId);
    await dm(user, payload);
  } catch {}
}

const teamCmd = {
  data: new SlashCommandBuilder()
    .setName('team')
    .setDescription('Teamverwaltung: Bewerbungen, Verwarnungen und Statistiken')
    .addSubcommand((s) =>
      s
        .setName('application-setup')
        .setDescription('Richtet das Bewerbungs-Panel ein')
        .addChannelOption((o) => o.setName('panel_channel').setDescription('Kanal für das Bewerbungs-Panel').setRequired(true).addChannelTypes(ChannelType.GuildText))
        .addChannelOption((o) => o.setName('review_channel').setDescription('Kanal für eingehende Bewerbungen').setRequired(true).addChannelTypes(ChannelType.GuildText))
        .addRoleOption((o) => o.setName('rolle').setDescription('Team-Rolle (wird bei Annahme vergeben)').setRequired(true))
        .addStringOption((o) => o.setName('frage1').setDescription('Frage 1 (Standard: Alter und Name)').setMaxLength(200))
        .addStringOption((o) => o.setName('frage2').setDescription('Frage 2').setMaxLength(200))
        .addStringOption((o) => o.setName('frage3').setDescription('Frage 3').setMaxLength(200))
        .addStringOption((o) => o.setName('frage4').setDescription('Frage 4').setMaxLength(200))
        .addStringOption((o) => o.setName('frage5').setDescription('Frage 5').setMaxLength(200)),
    )
    .addSubcommand((s) => s.setName('application-disable').setDescription('Schaltet das Bewerbungssystem aus'))
    .addSubcommand((s) => s.setName('application-list').setDescription('Zeigt offene Bewerbungen'))
    .addSubcommand((s) =>
      s
        .setName('warn')
        .setDescription('Verwarnt ein Teammitglied')
        .addUserOption((o) => o.setName('mitglied').setDescription('Teammitglied').setRequired(true))
        .addStringOption((o) => o.setName('grund').setDescription('Grund').setRequired(true).setMaxLength(500)),
    )
    .addSubcommand((s) =>
      s
        .setName('warnings')
        .setDescription('Zeigt Team-Verwarnungen eines Mitglieds')
        .addUserOption((o) => o.setName('mitglied').setDescription('Mitglied').setRequired(true)),
    )
    .addSubcommand((s) =>
      s
        .setName('delwarn')
        .setDescription('Entfernt eine Team-Verwarnung')
        .addStringOption((o) => o.setName('warn_id').setDescription('ID der Verwarnung (z.B. TW-...)').setRequired(true)),
    )
    .addSubcommand((s) =>
      s
        .setName('stats')
        .setDescription('Zeigt Team-Statistiken')
        .addUserOption((o) => o.setName('mitglied').setDescription('Mitglied (Standard: du selbst)')),
    ),
  execute: async (interaction) => {
    const guild = interaction.guild;
    const g = store.getGuild(guild.id);
    const sub = interaction.options.getSubcommand();
    const member = interaction.member;

    if (sub === 'application-setup') {
      if (!member.permissions.has(PermissionFlagsBits.ManageGuild)) {
        return reply(interaction, { embeds: [errEmbed('Du benötigst die Berechtigung „Server verwalten“.')], ...EPHEMERAL() });
      }
      const panelChannel = interaction.options.getChannel('panel_channel');
      const reviewChannel = interaction.options.getChannel('review_channel');
      const role = interaction.options.getRole('rolle');
      if (role.id === guild.id || role.managed) {
        return reply(interaction, { embeds: [errEmbed('Diese Rolle kann nicht als Team-Rolle verwendet werden.')], ...EPHEMERAL() });
      }
      if (role.position >= guild.members.me.roles.highest.position) {
        return reply(interaction, { embeds: [errEmbed('Die Team-Rolle liegt über meiner höchsten Rolle.')], ...EPHEMERAL() });
      }
      const custom = [1, 2, 3, 4, 5].map((i) => interaction.options.getString(`frage${i}`));
      const qs = custom.map((q, i) => (q && q.trim() ? q.trim().slice(0, 200) : DEFAULT_QUESTIONS[i]));
      g.team.roleId = role.id;
      g.team.application.panelChannelId = panelChannel.id;
      g.team.application.panelMessageId = null;
      g.team.application.reviewChannelId = reviewChannel.id;
      g.team.application.questions = qs;
      store.save();
      try {
        const msg = await send(panelChannel, { embeds: [panelEmbed(g)], components: [panelRow()] });
        g.team.application.panelMessageId = msg.id;
        store.save();
        return reply(interaction, {
          embeds: [
            okEmbed(
              `Bewerbungs-Panel wurde in ${panelChannel} gesendet.\n**Team-Rolle:** <@&${role.id}>\n**Bewertungs-Kanal:** ${reviewChannel}\n\n[Zum Panel](${msg.url})`,
            ),
          ],
          ...EPHEMERAL(),
        });
      } catch (err) {
        return reply(interaction, { embeds: [errEmbed(`Panel konnte nicht gesendet werden: ${err.message}`)], ...EPHEMERAL() });
      }
    }

    if (sub === 'application-disable') {
      if (!member.permissions.has(PermissionFlagsBits.ManageGuild)) {
        return reply(interaction, { embeds: [errEmbed('Du benötigst die Berechtigung „Server verwalten“.')], ...EPHEMERAL() });
      }
      g.team.application.panelChannelId = null;
      g.team.application.panelMessageId = null;
      g.team.application.reviewChannelId = null;
      store.save();
      return reply(interaction, {
        embeds: [okEmbed('Bewerbungssystem wurde ausgeschaltet. Offene Bewerbungen und Team-Verwarnungen bleiben erhalten.')],
        ...EPHEMERAL(),
      });
    }

    if (sub === 'application-list') {
      if (!isTeam(member, g)) {
        return reply(interaction, { embeds: [errEmbed('Nur das Team kann Bewerbungen sehen.')], ...EPHEMERAL() });
      }
      const open = g.team.applications.filter((a) => a.status === 'open');
      if (!open.length) return reply(interaction, { embeds: [embed('📝 Bewerbungen', 'Keine offenen Bewerbungen.')], ...EPHEMERAL() });
      const e = embed(`📝 Offene Bewerbungen (${open.length})`);
      for (const app of open.slice(0, 25)) {
        e.addFields({
          name: `#${app.id} · ${app.userTag || app.userId}`,
          value: `**Bewerber:** <@${app.userId}>\n**Eingereicht:** ${timestamp(app.createdAt)}${app.reviewChannelId ? `\n**Kanal:** <#${app.reviewChannelId}>` : ''}`,
        });
      }
      return reply(interaction, { embeds: [e], ...EPHEMERAL() });
    }

    if (sub === 'warn') {
      if (!isTeam(member, g)) {
        return reply(interaction, { embeds: [errEmbed('Nur das Team kann Team-Verwarnungen aussprechen.')], ...EPHEMERAL() });
      }
      const target = interaction.options.getUser('mitglied');
      const reason = interaction.options.getString('grund');
      if (target.id === interaction.user.id) {
        return reply(interaction, { embeds: [errEmbed('Du kannst dich nicht selbst verwarnen.')], ...EPHEMERAL() });
      }
      if (target.bot) {
        return reply(interaction, { embeds: [errEmbed('Bots können nicht verwarnt werden.')], ...EPHEMERAL() });
      }
      const record = {
        id: newCaseId('TW'),
        userId: target.id,
        userTag: target.tag,
        moderatorId: interaction.user.id,
        moderatorTag: interaction.user.tag,
        reason,
        createdAt: Date.now(),
        active: true,
      };
      g.team.warnings.push(record);
      if (g.team.warnings.length > 2000) g.team.warnings.splice(0, g.team.warnings.length - 2000);
      store.save();
      const count = g.team.warnings.filter((w) => w.userId === target.id && w.active !== false).length;
      await logEvent(
        guild,
        embed('⚠️ Team-Verwarnung', `**Mitglied:** <@${target.id}> (${target.tag})\n**Von:** <@${interaction.user.id}>\n**Grund:** ${reason}\n**ID:** #${record.id}\n**Aktive Verwarnungen:** ${count}`),
      );
      await notifyApplicant(interaction.client, target.id, {
        embeds: [
          embed(
            `⚠️ Team-Verwarnung auf **${guild.name}**`,
            `Du hast eine Verwarnung im Team erhalten.\n**Grund:** ${reason}\n**Verwarnungen:** ${count}\n**ID:** #${record.id}`,
          ),
        ],
      });
      return reply(interaction, {
        embeds: [okEmbed(`**${target.tag}** wurde als Teammitglied verwarnt.\n**ID:** #${record.id}\n**Grund:** ${reason}\n**Aktive Verwarnungen:** ${count}`)],
        ...EPHEMERAL(),
      });
    }

    if (sub === 'warnings') {
      if (!isTeam(member, g)) {
        return reply(interaction, { embeds: [errEmbed('Nur das Team kann Team-Verwarnungen sehen.')], ...EPHEMERAL() });
      }
      const target = interaction.options.getUser('mitglied');
      const warns = g.team.warnings.filter((w) => w.userId === target.id && w.active !== false);
      if (!warns.length) {
        return reply(interaction, { embeds: [embed(`⚠️ Team-Verwarnungen von ${target.tag}`, 'Keine aktiven Team-Verwarnungen.')], ...EPHEMERAL() });
      }
      const e = embed(`⚠️ Team-Verwarnungen von ${target.tag} (${warns.length})`);
      for (const w of warns.slice(-10)) {
        e.addFields({
          name: `#${w.id} – ${timestamp(w.createdAt)}`,
          value: `**Grund:** ${(w.reason || '-').slice(0, 500)}\n**Von:** <@${w.moderatorId}>`,
        });
      }
      return reply(interaction, { embeds: [e], ...EPHEMERAL() });
    }

    if (sub === 'delwarn') {
      if (!isTeam(member, g)) {
        return reply(interaction, { embeds: [errEmbed('Nur das Team kann Team-Verwarnungen entfernen.')], ...EPHEMERAL() });
      }
      const id = interaction.options.getString('warn_id').trim().replace(/^#/, '');
      const w = g.team.warnings.find((x) => x.id === id && x.active !== false);
      if (!w) return reply(interaction, { embeds: [errEmbed('Team-Verwarnung nicht gefunden.')], ...EPHEMERAL() });
      w.active = false;
      w.removedBy = interaction.user.id;
      w.removedAt = Date.now();
      store.save();
      const rest = g.team.warnings.filter((x) => x.userId === w.userId && x.active !== false).length;
      return reply(interaction, {
        embeds: [okEmbed(`Team-Verwarnung **#${w.id}** von <@${w.userId}> wurde entfernt. Verbleibende Verwarnungen: ${rest}`)],
        ...EPHEMERAL(),
      });
    }

    if (sub === 'stats') {
      if (!isTeam(member, g)) {
        return reply(interaction, { embeds: [errEmbed('Nur das Team kann Team-Statistiken sehen.')], ...EPHEMERAL() });
      }
      const target = interaction.options.getUser('mitglied') || interaction.user;
      const targetMember = await guild.members.fetch(target.id).catch(() => null);
      const teamWarns = g.team.warnings.filter((w) => w.userId === target.id && w.active !== false).length;
      const modCases = g.moderation.cases.filter((c) => c.moderatorId === target.id).length;
      const reviewed = g.team.applications.filter((a) => a.reviewedBy === target.id);
      const accepted = reviewed.filter((a) => a.status === 'accepted').length;
      const rejected = reviewed.filter((a) => a.status === 'rejected').length;
      const ticketsClosed = g.tickets.closed.filter((t) => t.claimedBy === target.id).length;
      const ticketsOpen = Object.values(g.tickets.open).filter((t) => t.claimedBy === target.id).length;
      const supportOpen = Object.values(g.support.cases).filter((c) => c.claimedBy === target.id).length;
      const e = embed(`📊 Team-Statistik – ${target.tag}`, null)
        .setThumbnail(target.displayAvatarURL({ size: 128 }))
        .addFields(
          { name: 'Teammitglied seit', value: targetMember?.joinedTimestamp ? `<t:${Math.floor(targetMember.joinedTimestamp / 1000)}:D>` : 'Unbekannt', inline: true },
          { name: 'Team-Verwarnungen', value: `${teamWarns}`, inline: true },
          { name: 'Moderations-Fälle', value: `${modCases}`, inline: true },
          { name: 'Bewerbungen geprüft', value: `${reviewed.length} (✅ ${accepted} / ❌ ${rejected})`, inline: true },
          { name: 'Tickets übernommen', value: `${ticketsClosed + ticketsOpen} (offen: ${ticketsOpen})`, inline: true },
          { name: 'Support-Cases offen', value: `${supportOpen}`, inline: true },
        );
      return reply(interaction, { embeds: [e], ...EPHEMERAL() });
    }
  },
};

module.exports = {
  commands: [teamCmd],
  panel: { embed: panelEmbed, row: panelRow },
  components: [
    {
      customId: 'team:apply',
      handle: async (interaction) => {
        const g = store.getGuild(interaction.guild.id);
        const app = g.team.application;
        if (!app.reviewChannelId) {
          return reply(interaction, { embeds: [errEmbed('Das Bewerbungssystem ist aktuell nicht eingerichtet.')], ...EPHEMERAL() });
        }
        if (g.team.applications.some((a) => a.userId === interaction.user.id && a.status === 'open')) {
          return reply(interaction, { embeds: [errEmbed('Du hast bereits eine offene Bewerbung. Bitte warte auf unsere Antwort.')], ...EPHEMERAL() });
        }
        const qs = questions(g);
        const modal = new ModalBuilder().setCustomId('team:apply-modal').setTitle('Team-Bewerbung');
        qs.forEach((q, i) => {
          const input = new TextInputBuilder()
            .setCustomId(`team_apply_q${i}`)
            .setLabel(q.slice(0, 45))
            .setStyle(i === 0 ? TextInputStyle.Short : TextInputStyle.Paragraph)
            .setRequired(true)
            .setMaxLength(i === 0 ? 100 : 1000);
          modal.addComponents(new ActionRowBuilder().addComponents(input));
        });
        await interaction.showModal(modal);
      },
    },
    {
      prefix: 'team:accept:',
      handle: async (interaction) => {
        const guild = interaction.guild;
        const g = store.getGuild(guild.id);
        if (!isTeam(interaction.member, g)) {
          return reply(interaction, { embeds: [errEmbed('Nur das Team kann Bewerbungen bearbeiten.')], ...EPHEMERAL() });
        }
        const appId = interaction.customId.slice('team:accept:'.length);
        const app = g.team.applications.find((a) => a.id === appId);
        if (!app) return reply(interaction, { embeds: [errEmbed('Bewerbung nicht gefunden.')], ...EPHEMERAL() });
        if (app.status !== 'open') {
          return reply(interaction, { embeds: [errEmbed('Diese Bewerbung wurde bereits bearbeitet.')], ...EPHEMERAL() });
        }
        app.status = 'accepted';
        app.reviewedBy = interaction.user.id;
        app.reviewedAt = Date.now();
        store.save();

        let roleNote = '';
        const role = g.team.roleId ? guild.roles.cache.get(g.team.roleId) : null;
        const applicant = await guild.members.fetch(app.userId).catch(() => null);
        if (role && applicant) {
          if (role.position < guild.members.me.roles.highest.position) {
            await applicant.roles.add(role, `Bewerbung #${app.id} angenommen`).catch(() => {
              roleNote = '\n⚠️ Die Team-Rolle konnte nicht vergeben werden.';
            });
          } else {
            roleNote = '\n⚠️ Die Team-Rolle konnte nicht vergeben werden (Rollen-Hierarchie).';
          }
        } else if (!applicant) {
          roleNote = '\n⚠️ Der Bewerber ist nicht mehr auf dem Server.';
        }

        await logEvent(
          guild,
          embed('✅ Bewerbung angenommen', `**Bewerbung:** #${app.id}\n**Bewerber:** <@${app.userId}>\n**Angenommen von:** <@${interaction.user.id}>`),
        );
        await notifyApplicant(interaction.client, app.userId, {
          embeds: [
            embed(
              `🎉 Deine Team-Bewerbung auf **${guild.name}** wurde angenommen!`,
              `Herzlichen Glückwunsch! Du bist jetzt Teil des Teams.\n**Bewerbung:** #${app.id}`,
            ),
          ],
        });

        await interaction.update({ embeds: [applicationEmbed(app, g)], components: [applicationRow(app.id, true)] }).catch(() => {});
        return interaction.followUp(
          withGif({
            embeds: [okEmbed(`Bewerbung **#${app.id}** von <@${app.userId}> wurde angenommen.${roleNote}`)],
            ...EPHEMERAL(),
          }, interaction.guild?.id),
        );
      },
    },
    {
      prefix: 'team:reject:',
      handle: async (interaction) => {
        const g = store.getGuild(interaction.guild.id);
        if (!isTeam(interaction.member, g)) {
          return reply(interaction, { embeds: [errEmbed('Nur das Team kann Bewerbungen bearbeiten.')], ...EPHEMERAL() });
        }
        const appId = interaction.customId.slice('team:reject:'.length);
        const app = g.team.applications.find((a) => a.id === appId);
        if (!app || app.status !== 'open') {
          return reply(interaction, { embeds: [errEmbed('Bewerbung nicht gefunden oder bereits bearbeitet.')], ...EPHEMERAL() });
        }
        const modal = new ModalBuilder().setCustomId(`team:reject-modal:${appId}`).setTitle('Bewerbung ablehnen');
        const input = new TextInputBuilder()
          .setCustomId('reason')
          .setLabel('Grund (optional)')
          .setStyle(TextInputStyle.Paragraph)
          .setRequired(false)
          .setMaxLength(500);
        modal.addComponents(new ActionRowBuilder().addComponents(input));
        await interaction.showModal(modal);
      },
    },
  ],
  modals: [
    {
      customId: 'team:apply-modal',
      handle: async (interaction) => {
        const guild = interaction.guild;
        const g = store.getGuild(guild.id);
        const appCfg = g.team.application;
        if (!appCfg.reviewChannelId) {
          return reply(interaction, { embeds: [errEmbed('Das Bewerbungssystem ist aktuell nicht eingerichtet.')], ...EPHEMERAL() });
        }
        if (g.team.applications.some((a) => a.userId === interaction.user.id && a.status === 'open')) {
          return reply(interaction, { embeds: [errEmbed('Du hast bereits eine offene Bewerbung. Bitte warte auf unsere Antwort.')], ...EPHEMERAL() });
        }
        const reviewChannel = guild.channels.cache.get(appCfg.reviewChannelId) || (await guild.channels.fetch(appCfg.reviewChannelId).catch(() => null));
        if (!reviewChannel?.isTextBased()) {
          return reply(interaction, { embeds: [errEmbed('Der Bewertungs-Kanal existiert nicht mehr.')], ...EPHEMERAL() });
        }
        const qs = questions(g);
        const answers = qs.map((q, i) => ({
          q,
          a: (interaction.fields.getTextInputValue(`team_apply_q${i}`) || '').slice(0, 1000),
        }));
        const record = {
          id: newCaseId('A'),
          userId: interaction.user.id,
          userTag: interaction.user.tag,
          answers,
          status: 'open',
          createdAt: Date.now(),
          reviewChannelId: reviewChannel.id,
          reviewMessageId: null,
          reviewedBy: null,
          reviewedAt: null,
          reason: null,
        };
        g.team.applications.push(record);
        if (g.team.applications.length > 1000) g.team.applications.splice(0, g.team.applications.length - 1000);
        store.save();
        try {
          const msg = await send(reviewChannel, {
            content: `📝 Neue Bewerbung von <@${interaction.user.id}>`,
            embeds: [applicationEmbed(record, g)],
            components: [applicationRow(record.id)],
            allowedMentions: { parse: [] },
          });
          record.reviewMessageId = msg.id;
          store.save();
        } catch (err) {
          return reply(interaction, { embeds: [errEmbed(`Bewerbung konnte nicht gesendet werden: ${err.message}`)], ...EPHEMERAL() });
        }
        await logEvent(guild, embed('📝 Neue Bewerbung', `**Bewerbung:** #${record.id}\n**Bewerber:** <@${record.userId}> (${record.userTag})\n**Kanal:** ${reviewChannel}`));
        return reply(interaction, {
          embeds: [okEmbed(`Deine Bewerbung **#${record.id}** wurde eingereicht. Wir melden uns bei dir!`)],
          ...EPHEMERAL(),
        });
      },
    },
    {
      prefix: 'team:reject-modal:',
      handle: async (interaction) => {
        const guild = interaction.guild;
        const g = store.getGuild(guild.id);
        if (!isTeam(interaction.member, g)) {
          return reply(interaction, { embeds: [errEmbed('Nur das Team kann Bewerbungen bearbeiten.')], ...EPHEMERAL() });
        }
        const appId = interaction.customId.slice('team:reject-modal:'.length);
        const app = g.team.applications.find((a) => a.id === appId);
        if (!app || app.status !== 'open') {
          return reply(interaction, { embeds: [errEmbed('Bewerbung nicht gefunden oder bereits bearbeitet.')], ...EPHEMERAL() });
        }
        const reason = (interaction.fields.getTextInputValue('reason') || '').trim() || null;
        app.status = 'rejected';
        app.reviewedBy = interaction.user.id;
        app.reviewedAt = Date.now();
        app.reason = reason;
        store.save();
        await updateReviewMessage(guild, app, g);
        await logEvent(
          guild,
          embed(
            '❌ Bewerbung abgelehnt',
            `**Bewerbung:** #${app.id}\n**Bewerber:** <@${app.userId}>\n**Abgelehnt von:** <@${interaction.user.id}>${reason ? `\n**Grund:** ${reason}` : ''}`,
          ),
        );
        await notifyApplicant(interaction.client, app.userId, {
          embeds: [
            embed(
              `Deine Team-Bewerbung auf **${guild.name}** wurde abgelehnt`,
              `Vielen Dank für dein Interesse! Leider müssen wir dir diesmal absagen.${reason ? `\n**Grund:** ${reason}` : ''}\n**Bewerbung:** #${app.id}`,
            ),
          ],
        });
        return reply(interaction, {
          embeds: [okEmbed(`Bewerbung **#${app.id}** von <@${app.userId}> wurde abgelehnt.`)],
          ...EPHEMERAL(),
        });
      },
    },
  ],
};
