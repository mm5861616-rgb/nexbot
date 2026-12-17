const { SlashCommandBuilder, PermissionFlagsBits } = require('discord.js');
const store = require('../lib/store');
const { embed, okEmbed, errEmbed, EPHEMERAL, parseDuration, formatDuration, timestamp } = require('../lib/helpers');
const { reply } = require('../lib/respond');
const { FEATURES, premiumSource, isBotOwner, envPremiumIds } = require('../lib/premium');

const OWNER_ONLY =
  'Nur der Bot-Betreiber kann Premium vergeben oder entziehen. Trage deine Discord-User-ID als `BOT_OWNER_ID` in die `.env` ein und starte NexBot neu.';

function validGuildId(id) {
  return /^\d{15,25}$/.test(id);
}

function statusEmbed(guildId, guild) {
  const p = store.getGuild(guildId).premium || {};
  const source = premiumSource(guildId);
  const expired = !source && !!p.active && !!p.until && p.until <= Date.now();
  const grantText = `Per \`/premium grant\`${p.grantedBy ? ` von <@${p.grantedBy}>` : ''}`;

  const statusText = source ? '✅ Premium aktiv' : expired ? '⏳ Abgelaufen' : '❌ Kein Premium';
  const sourceText = source === 'env' ? 'Server-ID in `PREMIUM_GUILD_IDS` (`.env`)' : source === 'grant' ? grantText : expired ? `${grantText} (abgelaufen)` : '—';

  let untilText = '—';
  if (source === 'env') untilText = 'Dauerhaft (`.env`)';
  else if (p.until) untilText = `${timestamp(p.until)} (<t:${Math.floor(p.until / 1000)}:R>)`;
  else if (source === 'grant') untilText = 'Dauerhaft';

  const e = embed(`⭐ Premium-Status${guild ? ` – ${guild.name}` : ''}`, `**Server-ID:** \`${guildId}\``);
  e.addFields(
    { name: 'Status', value: statusText, inline: true },
    { name: 'Quelle', value: sourceText, inline: true },
    { name: 'Läuft ab', value: untilText, inline: true },
    { name: 'Premium-Funktionen', value: FEATURES.map((f) => `**${f.name}:** ${f.description}`).join('\n') },
  );
  return e;
}

const premiumCmd = {
  data: new SlashCommandBuilder()
    .setName('premium')
    .setDescription('NexBot Premium prüfen und verwalten')
    .addSubcommand((s) =>
      s
        .setName('status')
        .setDescription('Zeigt den Premium-Status eines Servers')
        .addStringOption((o) => o.setName('server_id').setDescription('Server-ID (Standard: dieser Server)')),
    )
    .addSubcommand((s) =>
      s
        .setName('grant')
        .setDescription('Aktiviert Premium für einen Server (nur Bot-Betreiber)')
        .addStringOption((o) => o.setName('server_id').setDescription('Server-ID (Standard: dieser Server)'))
        .addStringOption((o) => o.setName('dauer').setDescription('Dauer z.B. 30d, 1w (leer = dauerhaft)')),
    )
    .addSubcommand((s) =>
      s
        .setName('revoke')
        .setDescription('Beendet Premium für einen Server (nur Bot-Betreiber)')
        .addStringOption((o) => o.setName('server_id').setDescription('Server-ID (Standard: dieser Server)')),
    )
    .addSubcommand((s) => s.setName('list').setDescription('Zeigt alle Premium-Server (nur Bot-Betreiber)')),
  execute: async (interaction) => {
    const guild = interaction.guild;
    const sub = interaction.options.getSubcommand();
    const owner = isBotOwner(interaction.user.id);
    const rawId = interaction.options.getString('server_id');
    const targetId = rawId ? rawId.trim() : guild.id;

    const findGuild = async (id) => interaction.client.guilds.cache.get(id) || (await interaction.client.guilds.fetch(id).catch(() => null));

    if (sub !== 'list' && !validGuildId(targetId)) {
      return reply(interaction, { embeds: [errEmbed('Ungültige Server-ID.')], ...EPHEMERAL() });
    }

    if (sub === 'status') {
      const isOwnGuild = targetId === guild.id;
      const canViewOwn = interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild) || guild.ownerId === interaction.user.id;
      if (!owner && !(isOwnGuild && canViewOwn)) {
        return reply(interaction, {
          embeds: [errEmbed('Nur Server-Admins (Berechtigung „Server verwalten“) oder der Bot-Betreiber können den Premium-Status sehen.')],
          ...EPHEMERAL(),
        });
      }
      const targetGuild = isOwnGuild ? guild : await findGuild(targetId);
      return reply(interaction, { embeds: [statusEmbed(targetId, targetGuild)], ...EPHEMERAL() });
    }

    if (!owner) return reply(interaction, { embeds: [errEmbed(OWNER_ONLY)], ...EPHEMERAL() });

    if (sub === 'grant') {
      const targetGuild = await findGuild(targetId);
      if (!targetGuild) {
        return reply(interaction, { embeds: [errEmbed('Server nicht gefunden. NexBot muss auf dem Server sein.')], ...EPHEMERAL() });
      }
      const dauer = interaction.options.getString('dauer');
      let until = null;
      let durationMs = null;
      if (dauer) {
        durationMs = parseDuration(dauer);
        if (!durationMs) {
          return reply(interaction, { embeds: [errEmbed('Ungültige Dauer. Beispiele: `30d`, `2w`, `12h`.')], ...EPHEMERAL() });
        }
        until = Date.now() + durationMs;
      }
      const g = store.getGuild(targetId);
      g.premium = { active: true, until, grantedBy: interaction.user.id, grantedAt: Date.now() };
      store.save();
      return reply(interaction, {
        embeds: [
          okEmbed(
            `⭐ Premium für **${targetGuild.name}** (\`${targetId}\`) wurde aktiviert.\n**Dauer:** ${until ? `${formatDuration(durationMs)} (bis ${timestamp(until)})` : 'Dauerhaft'}\n\nFreigeschaltet: ${FEATURES.map((f) => f.name).join(', ')}`,
          ),
        ],
        ...EPHEMERAL(),
      });
    }

    if (sub === 'revoke') {
      const g = store.getGuild(targetId);
      const had = !!(g.premium && (g.premium.active || g.premium.until));
      g.premium = { active: false, until: null, grantedBy: null, grantedAt: null };
      store.save();
      const envNote = envPremiumIds().includes(targetId)
        ? '\n\n⚠️ Hinweis: Die Server-ID steht noch in `PREMIUM_GUILD_IDS` in der `.env`. Entferne sie dort, damit Premium ganz aus ist.'
        : '';
      return reply(interaction, {
        embeds: [okEmbed(had ? `Premium für Server \`${targetId}\` wurde beendet.${envNote}` : `Für Server \`${targetId}\` war kein Premium per Befehl aktiv.${envNote}`)],
        ...EPHEMERAL(),
      });
    }

    if (sub === 'list') {
      const lines = [];
      for (const id of envPremiumIds()) lines.push(`\`${id}\` · ✅ über \`.env\` (dauerhaft)`);
      for (const id of store.guildIds()) {
        if (envPremiumIds().includes(id)) continue;
        const p = store.getGuild(id).premium;
        if (!p || !(p.active || p.until)) continue;
        const active = premiumSource(id) === 'grant';
        lines.push(`\`${id}\` · ${active ? '✅ aktiv' : '⏳ abgelaufen'}${p.until ? ` · bis ${timestamp(p.until)}` : ' · dauerhaft'}`);
      }
      const e = embed('⭐ Premium-Server', lines.length ? lines.slice(0, 40).join('\n') : 'Keine Premium-Server eingetragen.');
      return reply(interaction, { embeds: [e], ...EPHEMERAL() });
    }
  },
};

module.exports = { commands: [premiumCmd] };
