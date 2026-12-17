const { SlashCommandBuilder, PermissionFlagsBits, ActivityType } = require('discord.js');
const store = require('../lib/store');
const { embed, okEmbed, errEmbed, EPHEMERAL } = require('../lib/helpers');
const { reply } = require('../lib/respond');

const rewardsCmd = {
  data: new SlashCommandBuilder()
    .setName('rewards')
    .setDescription('Engagement-Rewards: Rolle für Text im Status')
    .addSubcommand((s) =>
      s
        .setName('add')
        .setDescription('Vergibt eine Rolle, wenn ein Text im Status steht')
        .addRoleOption((o) => o.setName('rolle').setDescription('Rolle als Belohnung').setRequired(true))
        .addStringOption((o) => o.setName('text').setDescription('Text, der im Status vorkommen muss').setRequired(true).setMaxLength(100)),
    )
    .addSubcommand((s) =>
      s
        .setName('remove')
        .setDescription('Entfernt eine Reward-Regel')
        .addRoleOption((o) => o.setName('rolle').setDescription('Rolle').setRequired(true)),
    )
    .addSubcommand((s) => s.setName('list').setDescription('Zeigt alle Reward-Regeln')),
  execute: async (interaction) => {
    const guild = interaction.guild;
    const g = store.getGuild(guild.id);
    if (!interaction.memberPermissions.has(PermissionFlagsBits.ManageRoles)) {
      return reply(interaction, { embeds: [errEmbed('Du benötigst die Berechtigung „Rollen verwalten“.')], ...EPHEMERAL() });
    }
    const sub = interaction.options.getSubcommand();

    if (sub === 'list') {
      if (!g.rewards.length) {
        return reply(interaction, { embeds: [embed('🏅 Rewards', 'Keine Reward-Regeln eingerichtet.')], ...EPHEMERAL() });
      }
      const e = embed('🏅 Engagement-Rewards');
      for (const r of g.rewards) e.addFields({ name: `<@&${r.roleId}>`, value: `Text im Status: \`${r.text}\`` });
      return reply(interaction, { embeds: [e], ...EPHEMERAL() });
    }

    const role = interaction.options.getRole('rolle');
    if (sub === 'remove') {
      const before = g.rewards.length;
      g.rewards = g.rewards.filter((r) => r.roleId !== role.id);
      if (g.rewards.length === before) {
        return reply(interaction, { embeds: [errEmbed('Für diese Rolle gibt es keine Reward-Regel.')], ...EPHEMERAL() });
      }
      store.save();
      return reply(interaction, { embeds: [okEmbed(`Reward-Regel für <@&${role.id}> wurde entfernt.`)], ...EPHEMERAL() });
    }

    if (role.id === guild.id || role.managed) {
      return reply(interaction, { embeds: [errEmbed('Diese Rolle kann nicht als Reward-Rolle verwendet werden.')], ...EPHEMERAL() });
    }
    if (role.position >= guild.members.me.roles.highest.position) {
      return reply(interaction, { embeds: [errEmbed('Die Rolle liegt über meiner höchsten Rolle.')], ...EPHEMERAL() });
    }
    const text = interaction.options.getString('text').trim();
    if (!text) return reply(interaction, { embeds: [errEmbed('Der Text darf nicht leer sein.')], ...EPHEMERAL() });
    g.rewards = g.rewards.filter((r) => r.roleId !== role.id);
    g.rewards.push({ roleId: role.id, text });
    store.save();
    const note = process.env.ENABLE_PRESENCE === 'true' ? '' : '\n\n⚠️ Hinweis: Aktiviere `ENABLE_PRESENCE=true` in der `.env` und den Presence-Intent im Discord Developer Portal, damit Rewards automatisch vergeben werden.';
    return reply(interaction, {
      embeds: [okEmbed(`Reward-Regel gespeichert: Rolle <@&${role.id}> bei Text \`${text}\` im Status.${note}`)],
      ...EPHEMERAL(),
    });
  },
};

module.exports = {
  commands: [rewardsCmd],
  events: {
    presenceUpdate: async (oldPresence, newPresence) => {
      if (!newPresence?.guild) return;
      const guild = newPresence.guild;
      const member = newPresence.member;
      if (!member || member.user.bot) return;
      const g = store.getGuild(guild.id);
      if (!g.rewards.length) return;
      const custom = (newPresence.activities || []).find((a) => a.type === ActivityType.Custom);
      const status = (custom?.state || '').toLowerCase();
      const me = guild.members.me;
      for (const rule of g.rewards) {
        const role = guild.roles.cache.get(rule.roleId);
        if (!role) continue;
        const wants = status.includes(rule.text.toLowerCase());
        const has = member.roles.cache.has(rule.roleId);
        if (wants === has) continue;
        if (role.position >= me.roles.highest.position) continue;
        try {
          if (wants) await member.roles.add(role, `Reward: "${rule.text}" im Status`);
          else await member.roles.remove(role, `Reward: "${rule.text}" nicht mehr im Status`);
        } catch {}
      }
    },
  },
};
