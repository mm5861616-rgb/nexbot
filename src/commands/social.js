const { SlashCommandBuilder, PermissionFlagsBits, ChannelType } = require('discord.js');
const store = require('../lib/store');
const { embed, okEmbed, errEmbed, EPHEMERAL } = require('../lib/helpers');
const { reply, defer, send } = require('../lib/respond');

// ---------------------------------------------------------------------------
// YouTube (RSS-Feed, kein API-Key noetig)
// ---------------------------------------------------------------------------

function decodeXml(str) {
  return String(str)
    .replaceAll('&amp;', '&')
    .replaceAll('&lt;', '<')
    .replaceAll('&gt;', '>')
    .replaceAll('&quot;', '"')
    .replaceAll('&#39;', "'");
}

async function fetchYouTubeFeed(channelId) {
  const res = await fetch(`https://www.youtube.com/feeds/videos.xml?channel_id=${encodeURIComponent(channelId)}`, {
    headers: { 'User-Agent': 'Mozilla/5.0 (compatible; NexBot/1.0)' },
  });
  if (!res.ok) throw new Error(`YouTube-Feed antwortet mit HTTP ${res.status}`);
  const xml = await res.text();
  return xml
    .split('<entry>')
    .slice(1)
    .map((block) => {
      const id = (block.match(/<yt:videoId>([^<]+)<\/yt:videoId>/) || [])[1];
      const title = decodeXml((block.match(/<title>([\s\S]*?)<\/title>/) || [])[1] || '');
      const author = decodeXml((block.match(/<author>\s*<name>([\s\S]*?)<\/name>/) || [])[1] || '');
      const published = (block.match(/<published>([^<]+)<\/published>/) || [])[1] || '';
      return id ? { id, title, author, published } : null;
    })
    .filter(Boolean);
}

let pollingYouTube = false;

async function pollYouTube(client) {
  if (pollingYouTube) return;
  pollingYouTube = true;
  try {
    for (const guild of client.guilds.cache.values()) {
      const g = store.getGuild(guild.id);
      const subs = g.social?.youtube || [];
      for (const sub of subs) {
        try {
          const entries = await fetchYouTubeFeed(sub.ytChannelId);
          if (!entries.length) continue;
          const latest = entries[0];
          if (!sub.lastVideoId) {
            sub.lastVideoId = latest.id;
            store.save();
            continue;
          }
          if (latest.id === sub.lastVideoId) continue;
          const fresh = [];
          for (const entry of entries) {
            if (entry.id === sub.lastVideoId) break;
            fresh.push(entry);
          }
          fresh.reverse();
          const channel = guild.channels.cache.get(sub.discordChannelId) || (await guild.channels.fetch(sub.discordChannelId).catch(() => null));
          for (const video of fresh.slice(0, 3)) {
            if (channel?.isTextBased()) {
              const e = embed(`📺 Neues Video von ${sub.name || video.author || 'YouTube'}`, video.title)
                .setURL(`https://www.youtube.com/watch?v=${video.id}`)
                .setImage(`https://i.ytimg.com/vi/${video.id}/hqdefault.jpg`)
                .setColor(0xff0000);
              await send(channel, {
                content: sub.pingRoleId ? `<@&${sub.pingRoleId}>` : undefined,
                embeds: [e],
                allowedMentions: sub.pingRoleId ? { roles: [sub.pingRoleId] } : { parse: [] },
              }).catch(() => {});
            }
          }
          sub.lastVideoId = latest.id;
          store.save();
        } catch (err) {
          console.error(`[NexBot] YouTube-Poll (${sub.ytChannelId}):`, err.message);
        }
      }
    }
  } finally {
    pollingYouTube = false;
  }
}

// ---------------------------------------------------------------------------
// Twitch (Helix API mit App-Token aus TWITCH_CLIENT_ID / TWITCH_CLIENT_SECRET)
// ---------------------------------------------------------------------------

let twitchToken = null;
let pollingTwitch = false;

function twitchConfigured() {
  return !!(process.env.TWITCH_CLIENT_ID && process.env.TWITCH_CLIENT_SECRET);
}

async function getTwitchToken() {
  if (!twitchConfigured()) throw new Error('TWITCH_CLIENT_ID / TWITCH_CLIENT_SECRET fehlen in der .env');
  if (twitchToken && twitchToken.expiresAt > Date.now() + 60000) return twitchToken.token;
  const url = `https://id.twitch.tv/oauth2/token?client_id=${encodeURIComponent(process.env.TWITCH_CLIENT_ID)}&client_secret=${encodeURIComponent(process.env.TWITCH_CLIENT_SECRET)}&grant_type=client_credentials`;
  const res = await fetch(url, { method: 'POST' });
  if (!res.ok) throw new Error(`Twitch-Token fehlgeschlagen (HTTP ${res.status})`);
  const data = await res.json();
  twitchToken = { token: data.access_token, expiresAt: Date.now() + (data.expires_in || 3600) * 1000 };
  return twitchToken.token;
}

async function twitchGet(path) {
  const token = await getTwitchToken();
  const res = await fetch(`https://api.twitch.tv/helix/${path}`, {
    headers: { 'Client-Id': process.env.TWITCH_CLIENT_ID, Authorization: `Bearer ${token}` },
  });
  if (res.status === 401) {
    twitchToken = null;
  }
  if (!res.ok) throw new Error(`Twitch API antwortet mit HTTP ${res.status}`);
  return res.json();
}

async function fetchTwitchUser(login) {
  const data = await twitchGet(`users?login=${encodeURIComponent(login)}`);
  return (data.data && data.data[0]) || null;
}

async function fetchTwitchStream(login) {
  const data = await twitchGet(`streams?user_login=${encodeURIComponent(login)}`);
  return (data.data && data.data[0]) || null;
}

async function pollTwitch(client) {
  if (pollingTwitch || !twitchConfigured()) return;
  pollingTwitch = true;
  try {
    for (const guild of client.guilds.cache.values()) {
      const g = store.getGuild(guild.id);
      const subs = g.social?.twitch || [];
      for (const sub of subs) {
        try {
          const stream = await fetchTwitchStream(sub.login);
          if (!stream) {
            if (sub.isLive) {
              sub.isLive = false;
              sub.lastStartedAt = null;
              store.save();
            }
            continue;
          }
          const startedAt = stream.started_at || '';
          if (sub.isLive && sub.lastStartedAt === startedAt) continue;
          sub.isLive = true;
          sub.lastStartedAt = startedAt;
          store.save();

          const channel = guild.channels.cache.get(sub.discordChannelId) || (await guild.channels.fetch(sub.discordChannelId).catch(() => null));
          if (!channel?.isTextBased()) continue;
          const thumb = (stream.thumbnail_url || '').replace('{width}', '640').replace('{height}', '360');
          const startedMs = startedAt ? new Date(startedAt).getTime() : Date.now();
          const e = embed(`🔴 ${sub.name || stream.user_name} ist LIVE!`, stream.title || 'Jetzt live auf Twitch!')
            .setURL(`https://www.twitch.tv/${sub.login}`)
            .setColor(0x9146ff)
            .addFields(
              { name: 'Spiel', value: (stream.game_name || 'Unbekannt').slice(0, 1024), inline: true },
              { name: 'Zuschauer', value: String(stream.viewer_count ?? 0), inline: true },
              { name: 'Gestartet', value: `<t:${Math.floor(startedMs / 1000)}:R>`, inline: true },
            );
          if (thumb) e.setImage(thumb);
          await send(channel, {
            content: sub.pingRoleId ? `<@&${sub.pingRoleId}>` : undefined,
            embeds: [e],
            allowedMentions: sub.pingRoleId ? { roles: [sub.pingRoleId] } : { parse: [] },
          }).catch(() => {});
        } catch (err) {
          console.error(`[NexBot] Twitch-Poll (${sub.login}):`, err.message);
        }
      }
    }
  } finally {
    pollingTwitch = false;
  }
}

// ---------------------------------------------------------------------------
// Slash-Command /social
// ---------------------------------------------------------------------------

const socialCmd = {
  data: new SlashCommandBuilder()
    .setName('social')
    .setDescription('Social-Media-Benachrichtigungen (YouTube & Twitch)')
    .addSubcommandGroup((group) =>
      group
        .setName('youtube')
        .setDescription('YouTube-Benachrichtigungen')
        .addSubcommand((s) =>
          s
            .setName('add')
            .setDescription('Meldet neue Videos eines YouTube-Kanals')
            .addStringOption((o) => o.setName('channel_id').setDescription('YouTube-Kanal-ID (beginnt meist mit UC...)').setRequired(true).setMaxLength(64))
            .addChannelOption((o) => o.setName('ziel_channel').setDescription('Discord-Kanal für Benachrichtigungen').setRequired(true).addChannelTypes(ChannelType.GuildText))
            .addRoleOption((o) => o.setName('ping_role').setDescription('Rolle, die gepingt wird (optional)'))
            .addStringOption((o) => o.setName('name').setDescription('Anzeigename (optional)').setMaxLength(60)),
        )
        .addSubcommand((s) =>
          s
            .setName('remove')
            .setDescription('Entfernt eine YouTube-Benachrichtigung')
            .addStringOption((o) => o.setName('channel_id').setDescription('YouTube-Kanal-ID').setRequired(true)),
        )
        .addSubcommand((s) => s.setName('list').setDescription('Zeigt alle YouTube-Abos')),
    )
    .addSubcommandGroup((group) =>
      group
        .setName('twitch')
        .setDescription('Twitch-Live-Benachrichtigungen')
        .addSubcommand((s) =>
          s
            .setName('add')
            .setDescription('Meldet, wenn ein Twitch-Streamer live geht')
            .addStringOption((o) => o.setName('streamer').setDescription('Twitch-Name (Login), z.B. shroud').setRequired(true).setMaxLength(60))
            .addChannelOption((o) => o.setName('ziel_channel').setDescription('Discord-Kanal für Benachrichtigungen').setRequired(true).addChannelTypes(ChannelType.GuildText))
            .addRoleOption((o) => o.setName('ping_role').setDescription('Rolle, die bei Livegang gepingt wird (optional)'))
            .addStringOption((o) => o.setName('name').setDescription('Anzeigename (optional)').setMaxLength(60)),
        )
        .addSubcommand((s) =>
          s
            .setName('remove')
            .setDescription('Entfernt eine Twitch-Benachrichtigung')
            .addStringOption((o) => o.setName('streamer').setDescription('Twitch-Name (Login)').setRequired(true)),
        )
        .addSubcommand((s) => s.setName('list').setDescription('Zeigt alle Twitch-Abos')),
    ),
  execute: async (interaction) => {
    const guild = interaction.guild;
    const g = store.getGuild(guild.id);
    if (!interaction.memberPermissions.has(PermissionFlagsBits.ManageGuild)) {
      return reply(interaction, { embeds: [errEmbed('Du benötigst die Berechtigung „Server verwalten“.')], ...EPHEMERAL() });
    }
    const group = interaction.options.getSubcommandGroup();
    const sub = interaction.options.getSubcommand();
    if (group === 'youtube') return handleYouTube(interaction, guild, g, sub);
    if (group === 'twitch') return handleTwitch(interaction, guild, g, sub);
    return reply(interaction, { embeds: [errEmbed('Unbekannte Gruppe.')], ...EPHEMERAL() });
  },
};

async function handleYouTube(interaction, guild, g, sub) {
  const subs = g.social.youtube;

  if (sub === 'list') {
    if (!subs.length) {
      return reply(interaction, { embeds: [embed('📺 YouTube-Abos', 'Keine Abos eingerichtet. Nutze `/social youtube add`.')], ...EPHEMERAL() });
    }
    const e = embed('📺 YouTube-Abos');
    for (const s of subs) {
      e.addFields({
        name: s.name || s.ytChannelId,
        value: `**Kanal-ID:** \`${s.ytChannelId}\`\n**Discord:** <#${s.discordChannelId}>${s.pingRoleId ? `\n**Ping:** <@&${s.pingRoleId}>` : ''}`,
      });
    }
    return reply(interaction, { embeds: [e], ...EPHEMERAL() });
  }

  const channelId = interaction.options.getString('channel_id').trim();
  if (!/^[A-Za-z0-9_-]{10,64}$/.test(channelId)) {
    return reply(interaction, { embeds: [errEmbed('Ungültige YouTube-Kanal-ID. Sie besteht aus Buchstaben, Zahlen, `-` und `_`.')], ...EPHEMERAL() });
  }

  if (sub === 'remove') {
    const before = subs.length;
    g.social.youtube = subs.filter((s) => s.ytChannelId !== channelId);
    if (g.social.youtube.length === before) {
      return reply(interaction, { embeds: [errEmbed('Dieses YouTube-Abo existiert nicht.')], ...EPHEMERAL() });
    }
    store.save();
    return reply(interaction, { embeds: [okEmbed(`YouTube-Abo \`${channelId}\` wurde entfernt.`)], ...EPHEMERAL() });
  }

  if (subs.some((s) => s.ytChannelId === channelId)) {
    return reply(interaction, { embeds: [errEmbed('Für diesen YouTube-Kanal gibt es bereits ein Abo.')], ...EPHEMERAL() });
  }
  const target = interaction.options.getChannel('ziel_channel');
  const pingRole = interaction.options.getRole('ping_role');
  let name = interaction.options.getString('name') || null;
  await defer(interaction);
  let lastVideoId = null;
  let feedNote = '';
  try {
    const entries = await fetchYouTubeFeed(channelId);
    lastVideoId = entries[0]?.id || null;
    if (entries[0]?.author && !name) name = entries[0].author;
    feedNote = entries.length ? `Feed gefunden (${entries.length} Videos).` : 'Feed ist leer.';
  } catch (err) {
    feedNote = `⚠️ Feed konnte noch nicht gelesen werden: ${err.message}`;
  }
  g.social.youtube.push({
    ytChannelId: channelId,
    discordChannelId: target.id,
    pingRoleId: pingRole ? pingRole.id : null,
    name,
    lastVideoId,
  });
  store.save();
  return reply(interaction, {
    embeds: [
      okEmbed(
        `YouTube-Abo für **${name || channelId}** eingerichtet.\n**Discord-Kanal:** ${target}${pingRole ? `\n**Ping:** <@&${pingRole.id}>` : ''}\n${feedNote}\nNeue Videos werden alle 5 Minuten geprüft.`,
      ),
    ],
  });
}

async function handleTwitch(interaction, guild, g, sub) {
  const subs = g.social.twitch;

  if (sub === 'list') {
    if (!subs.length) {
      return reply(interaction, { embeds: [embed('🟣 Twitch-Abos', 'Keine Abos eingerichtet. Nutze `/social twitch add`.')], ...EPHEMERAL() });
    }
    const e = embed('🟣 Twitch-Abos');
    for (const s of subs) {
      e.addFields({
        name: s.name || s.login,
        value: `**Twitch:** https://twitch.tv/${s.login}\n**Discord:** <#${s.discordChannelId}>${s.pingRoleId ? `\n**Ping:** <@&${s.pingRoleId}>` : ''}\n**Status:** ${s.isLive ? '🔴 Live' : 'Offline'}`,
      });
    }
    return reply(interaction, { embeds: [e], ...EPHEMERAL() });
  }

  const login = interaction.options.getString('streamer').trim().replace(/^@/, '').toLowerCase();
  if (!/^[a-z0-9_]{3,25}$/.test(login)) {
    return reply(interaction, { embeds: [errEmbed('Ungültiger Twitch-Name. Erlaubt sind 3–25 Zeichen: Buchstaben, Zahlen und `_`.')], ...EPHEMERAL() });
  }

  if (sub === 'remove') {
    const before = subs.length;
    g.social.twitch = subs.filter((s) => s.login !== login);
    if (g.social.twitch.length === before) {
      return reply(interaction, { embeds: [errEmbed('Dieses Twitch-Abo existiert nicht.')], ...EPHEMERAL() });
    }
    store.save();
    return reply(interaction, { embeds: [okEmbed(`Twitch-Abo für **${login}** wurde entfernt.`)], ...EPHEMERAL() });
  }

  if (!twitchConfigured()) {
    return reply(interaction, {
      embeds: [
        errEmbed(
          'Twitch ist noch nicht eingerichtet.\nTrage `TWITCH_CLIENT_ID` und `TWITCH_CLIENT_SECRET` in die `.env` ein (kostenlos in der Twitch Developer Console unter https://dev.twitch.tv/console/apps) und starte NexBot neu.',
        ),
      ],
      ...EPHEMERAL(),
    });
  }
  if (subs.some((s) => s.login === login)) {
    return reply(interaction, { embeds: [errEmbed('Für diesen Twitch-Kanal gibt es bereits ein Abo.')], ...EPHEMERAL() });
  }

  const target = interaction.options.getChannel('ziel_channel');
  const pingRole = interaction.options.getRole('ping_role');
  let name = interaction.options.getString('name') || null;
  await defer(interaction);
  let user = null;
  try {
    user = await fetchTwitchUser(login);
  } catch (err) {
    return reply(interaction, { embeds: [errEmbed(`Twitch-Anfrage fehlgeschlagen: ${err.message}`)] });
  }
  if (!user) {
    return reply(interaction, { embeds: [errEmbed(`Twitch-Kanal **${login}** wurde nicht gefunden.`)] });
  }
  if (!name) name = user.display_name || user.login;
  g.social.twitch.push({
    login: user.login,
    name,
    discordChannelId: target.id,
    pingRoleId: pingRole ? pingRole.id : null,
    isLive: false,
    lastStartedAt: null,
  });
  store.save();
  return reply(interaction, {
    embeds: [
      okEmbed(
        `Twitch-Abo für **${name}** (https://twitch.tv/${user.login}) eingerichtet.\n**Discord-Kanal:** ${target}${pingRole ? `\n**Ping:** <@&${pingRole.id}>` : ''}\nLivegänge werden alle 5 Minuten geprüft.`,
      ),
    ],
  });
}

module.exports = {
  commands: [socialCmd],
  init: (client) => {
    setInterval(() => {
      pollYouTube(client).catch((err) => console.error('[NexBot] YouTube:', err.message));
      pollTwitch(client).catch((err) => console.error('[NexBot] Twitch:', err.message));
    }, 5 * 60 * 1000);
  },
  pollYouTube,
  pollTwitch,
  fetchYouTubeFeed,
  twitchConfigured,
  fetchTwitchUser,
};
