require('dotenv').config();
const { Client, GatewayIntentBits, Partials, Events, MessageFlags, ActivityType } = require('discord.js');
const store = require('./lib/store');
const { reply } = require('./lib/respond');
const { resolveGif } = require('./lib/gif');
const { errEmbed } = require('./lib/helpers');

const commandModules = [
  require('./commands/general'),
  require('./commands/moderation'),
  require('./commands/tickets'),
  require('./commands/protection'),
  require('./commands/welcome'),
  require('./commands/logging'),
  require('./commands/suggestions'),
  require('./commands/giveaways'),
  require('./commands/serverstats'),
  require('./commands/privatevoice'),
  require('./commands/rewards'),
  require('./commands/news'),
  require('./commands/register'),
  require('./commands/social'),
  require('./commands/support'),
  require('./commands/team'),
  require('./commands/premium'),
];

const commands = commandModules.flatMap((m) => m.commands || []);
const components = commandModules.flatMap((m) => m.components || []);
const modals = commandModules.flatMap((m) => m.modals || []);
const commandsByName = new Map(commands.map((c) => [c.data.name, c]));

const token = process.env.DISCORD_TOKEN;
if (!token || token === 'dein-bot-token-hier') {
  console.error('[NexBot] Kein DISCORD_TOKEN gefunden. Kopiere .env.example zu .env und trage deinen Bot-Token ein.');
  process.exit(1);
}

const intents = [
  GatewayIntentBits.Guilds,
  GatewayIntentBits.GuildMembers,
  GatewayIntentBits.GuildMessages,
  GatewayIntentBits.GuildVoiceStates,
];
if (process.env.ENABLE_MESSAGE_CONTENT === 'true') intents.push(GatewayIntentBits.MessageContent);
if (process.env.ENABLE_PRESENCE === 'true') intents.push(GatewayIntentBits.GuildPresences);

const client = new Client({
  intents,
  partials: [Partials.Message, Partials.Channel, Partials.GuildMember, Partials.User],
});

async function handleInteractionError(interaction, err) {
  console.error('[NexBot] Interaktionsfehler:', err);
  const msg = (err && err.message ? err.message : 'Unbekannter Fehler').slice(0, 500);
  try {
    if (!interaction.isRepliable()) return;
    await reply(interaction, { embeds: [errEmbed(msg)], flags: MessageFlags.Ephemeral });
  } catch {}
}

client.once(Events.ClientReady, async () => {
  console.log(`[NexBot] Eingeloggt als ${client.user.tag}`);
  const gif = resolveGif();
  if (gif) {
    console.log(`[NexBot] GIF aktiv: ${gif} (wird an jede Nachricht angehängt)`);
  } else {
    console.log(
      '[NexBot] HINWEIS: Keine .gif in assets/ gefunden. Lege eine GIF-Datei in assets/ (z.B. nexbot.gif) – sie wird automatisch an jede Nachricht angehängt, auch ohne Neustart.',
    );
  }

  client.user.setPresence({
    status: 'online',
    activities: [{ name: 'NexBot | /help', type: ActivityType.Playing }],
  });

  // Slash-Commands registrieren
  try {
    const body = commands.map((c) => c.data.toJSON());
    if (process.env.GUILD_ID && process.env.GUILD_ID.trim()) {
      const guild = await client.guilds.fetch(process.env.GUILD_ID.trim());
      await guild.commands.set(body);
      console.log(`[NexBot] ${body.length} Slash-Commands für Server "${guild.name}" registriert.`);
    } else {
      await client.application.commands.set(body);
      console.log(`[NexBot] ${body.length} Slash-Commands global registriert (kann bis zu 1 Stunde dauern).`);
    }
  } catch (err) {
    console.error('[NexBot] Command-Registrierung fehlgeschlagen:', err.message);
  }

  // Module starten (Timer für TempBans, Giveaways, Stats, YouTube ...)
  for (const mod of commandModules) {
    if (typeof mod.init === 'function') {
      try {
        mod.init(client);
      } catch (err) {
        console.error('[NexBot] Init-Fehler:', err.message);
      }
    }
  }

  // Webseite & Dashboard starten
  try {
    require('./web/server').startWebServer(client);
  } catch (err) {
    console.error('[NexBot] Dashboard konnte nicht gestartet werden:', err.message);
  }
});

client.on(Events.InteractionCreate, async (interaction) => {
  try {
    if (interaction.isChatInputCommand()) {
      const cmd = commandsByName.get(interaction.commandName);
      if (!cmd) return;
      if (!interaction.inGuild()) {
        return reply(interaction, { embeds: [errEmbed('NexBot funktioniert nur auf Servern.')], flags: MessageFlags.Ephemeral });
      }
      await cmd.execute(interaction, client);
      return;
    }
    if (interaction.isButton() || interaction.isAnySelectMenu()) {
      const handler = components.find((c) =>
        c.customId ? c.customId === interaction.customId : interaction.customId.startsWith(c.prefix),
      );
      if (!handler || !interaction.inGuild()) return;
      await handler.handle(interaction, client);
      return;
    }
    if (interaction.isModalSubmit()) {
      const handler = modals.find((m) => (m.customId ? m.customId === interaction.customId : interaction.customId.startsWith(m.prefix)));
      if (!handler || !interaction.inGuild()) return;
      await handler.handle(interaction, client);
    }
  } catch (err) {
    await handleInteractionError(interaction, err);
  }
});

function wireEvent(eventName, handlerName) {
  client.on(eventName, async (...args) => {
    for (const mod of commandModules) {
      const fn = mod.events && mod.events[handlerName];
      if (typeof fn !== 'function') continue;
      try {
        await fn(...args, client);
      } catch (err) {
        console.error(`[NexBot] Event ${handlerName}:`, err);
      }
    }
  });
}

wireEvent(Events.GuildMemberAdd, 'guildMemberAdd');
wireEvent(Events.GuildMemberRemove, 'guildMemberRemove');
wireEvent(Events.MessageCreate, 'messageCreate');
wireEvent(Events.MessageDelete, 'messageDelete');
wireEvent(Events.MessageUpdate, 'messageUpdate');
wireEvent(Events.ChannelCreate, 'channelCreate');
wireEvent(Events.ChannelDelete, 'channelDelete');
wireEvent(Events.RoleCreate, 'roleCreate');
wireEvent(Events.RoleDelete, 'roleDelete');
wireEvent(Events.VoiceStateUpdate, 'voiceStateUpdate');
wireEvent(Events.PresenceUpdate, 'presenceUpdate');

process.on('SIGINT', () => {
  store.flush();
  client.destroy();
  process.exit(0);
});
process.on('SIGTERM', () => {
  store.flush();
  client.destroy();
  process.exit(0);
});

client.login(token).catch((err) => {
  console.error('[NexBot] Login fehlgeschlagen:', err.message);
  if (/disallowed intents/i.test(err.message)) {
    console.error(
      '[NexBot] Aktiviere im Discord Developer Portal unter "Bot" die Intents "Server Members Intent" (Pflicht) und ggf. "Message Content Intent" / "Presence Intent".',
    );
  }
  process.exit(1);
});
