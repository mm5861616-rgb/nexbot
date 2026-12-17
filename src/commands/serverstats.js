const { SlashCommandBuilder, PermissionFlagsBits, ChannelType } = require('discord.js');
const store = require('../lib/store');
const { okEmbed, errEmbed, EPHEMERAL } = require('../lib/helpers');
const { reply, defer } = require('../lib/respond');

function counts(guild) {
  return {
    members: guild.memberCount,
    bots: guild.members.cache.filter((m) => m.user.bot).size,
    channels: guild.channels.cache.size,
    boosts: guild.premiumSubscriptionCount || 0,
  };
}

async function updateServerStats(guild, g) {
  const cfg = g.serverstats;
  if (!cfg?.categoryId || !cfg.channels) return;
  const c = counts(guild);
  const names = {
    members: `👥 Mitglieder: ${c.members}`,
    bots: `🤖 Bots: ${c.bots}`,
    channels: `📚 Channels: ${c.channels}`,
    boosts: `🚀 Boosts: ${c.boosts}`,
  };
  for (const [key, name] of Object.entries(names)) {
    const channel = guild.channels.cache.get(cfg.channels[key]) || (await guild.channels.fetch(cfg.channels[key]).catch(() => null));
    if (channel && channel.name !== name) {
      await channel.setName(name, 'Server-Statistik aktualisiert').catch(() => {});
    }
  }
}

async function sweepStats(client) {
  for (const guild of client.guilds.cache.values()) {
    const g = store.getGuild(guild.id);
    if (g.serverstats?.categoryId) {
      await updateServerStats(guild, g).catch(() => {});
    }
  }
}

const serverstatsCmd = {
  data: new SlashCommandBuilder()
    .setName('serverstats')
    .setDescription('Server-Statistiken als Sprachkanäle anzeigen')
    .addSubcommand((s) =>
      s
        .setName('setup')
        .setDescription('Erstellt Statistik-Kanäle in einer Kategorie')
        .addChannelOption((o) => o.setName('kategorie').setDescription('Kategorie für die Statistik-Kanäle').setRequired(true).addChannelTypes(ChannelType.GuildCategory)),
    )
    .addSubcommand((s) => s.setName('disable').setDescription('Entfernt die Statistik-Kanäle')),
  execute: async (interaction) => {
    const guild = interaction.guild;
    const g = store.getGuild(guild.id);
    if (!interaction.memberPermissions.has(PermissionFlagsBits.ManageChannels)) {
      return reply(interaction, { embeds: [errEmbed('Du benötigst die Berechtigung „Kanäle verwalten“.')], ...EPHEMERAL() });
    }
    const sub = interaction.options.getSubcommand();

    // Alte Kanäle entfernen
    for (const id of Object.values(g.serverstats.channels || {})) {
      const old = guild.channels.cache.get(id);
      if (old) await old.delete('Server-Statistik neu eingerichtet').catch(() => {});
    }

    if (sub === 'disable') {
      g.serverstats = { categoryId: null, channels: {} };
      store.save();
      return reply(interaction, { embeds: [okEmbed('Server-Statistiken wurden entfernt.')], ...EPHEMERAL() });
    }

    const category = interaction.options.getChannel('kategorie');
    await defer(interaction);
    const c = counts(guild);
    const definitions = [
      ['members', `👥 Mitglieder: ${c.members}`],
      ['bots', `🤖 Bots: ${c.bots}`],
      ['channels', `📚 Channels: ${c.channels}`],
      ['boosts', `🚀 Boosts: ${c.boosts}`],
    ];
    const created = {};
    try {
      for (const [key, name] of definitions) {
        const channel = await guild.channels.create({
          name,
          type: ChannelType.GuildVoice,
          parent: category.id,
          permissionOverwrites: [
            {
              id: guild.id,
              allow: [PermissionFlagsBits.ViewChannel],
              deny: [PermissionFlagsBits.Connect],
            },
          ],
        });
        created[key] = channel.id;
      }
    } catch (err) {
      return reply(interaction, { embeds: [errEmbed(`Statistik-Kanäle konnten nicht erstellt werden: ${err.message}`)] });
    }
    g.serverstats = { categoryId: category.id, channels: created };
    store.save();
    return reply(interaction, {
      embeds: [okEmbed(`Server-Statistiken wurden in **${category.name}** erstellt und werden alle 6 Minuten aktualisiert.`)],
    });
  },
};

module.exports = {
  commands: [serverstatsCmd],
  init: (client) => {
    setTimeout(() => sweepStats(client).catch(() => {}), 5000);
    setInterval(() => {
      sweepStats(client).catch((err) => console.error('[NexBot] Serverstats:', err.message));
    }, 6 * 60 * 1000);
  },
};
