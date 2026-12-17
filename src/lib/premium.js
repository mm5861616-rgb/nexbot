const store = require('./store');
const { embed } = require('./helpers');

/**
 * Premium-Funktionen von NexBot.
 * Diese Funktionen entsprechen den GalaxyBot-Plus-Funktionen, die sich auf
 * Discord-Befehle uebertragen lassen:
 *  - Giveaway-Design (eigener Titel, Beschreibung, Farbe, Bild)
 *  - Erweiterte Ticket-Transcripts (bis zu 5000 Nachrichten statt 500)
 *  - Eigenes Branding (Logo/GIF im Dashboard hochladen statt NexBot-Logo/GIF)
 */
const FEATURES = [
  {
    name: 'Eigenes Branding',
    description: 'Eigenes Logo (PNG/JPG/WEBP) und eigene GIF im Dashboard hochladen. Ersetzt die NexBot-GIF in allen Nachrichten des Servers und erscheint im Verifizierungs-Panel.',
  },
  {
    name: 'Giveaway-Design',
    description: 'Eigenes Design für Giveaways: Titel, Beschreibung, Farbe und Bild (`/giveaway start` mit `titel`, `beschreibung`, `farbe`, `bild`).',
  },
  {
    name: 'Erweiterte Ticket-Transcripts',
    description: 'Ticket-Transcripts mit bis zu 5000 Nachrichten statt 500.',
  },
];

function listFromEnv(name) {
  return (process.env[name] || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
}

function envPremiumIds() {
  return listFromEnv('PREMIUM_GUILD_IDS');
}

/** Prueft den gespeicherten Premium-Status eines Servers. */
function isPremium(g) {
  const p = g && g.premium;
  if (!p || !p.active) return false;
  if (p.until && p.until <= Date.now()) return false;
  return true;
}

/** 'env' | 'grant' | null */
function premiumSource(guildId) {
  if (envPremiumIds().includes(guildId)) return 'env';
  if (isPremium(store.getGuild(guildId))) return 'grant';
  return null;
}

/** Premium, wenn der Server in PREMIUM_GUILD_IDS steht oder per /premium grant aktiviert wurde. */
function isPremiumGuild(guildId) {
  return premiumSource(guildId) !== null;
}

/** Fester CEO-Account: hat immer alle Rechte (Dashboard, Rollen, Premium). */
const CEO_USER_ID = '1030398392968425522';

function isCeo(userId) {
  return String(userId) === CEO_USER_ID;
}

/** Bot-Betreiber (darf Premium vergeben) = CEO oder User-IDs in BOT_OWNER_ID. */
function isBotOwner(userId) {
  return isCeo(userId) || listFromEnv('BOT_OWNER_ID').includes(userId);
}

function premiumRequiredEmbed(feature) {
  return embed(
    '⭐ NexBot Premium benötigt',
    `Die Funktion **${feature}** ist nur auf Premium-Servern verfügbar.\n\nServer-Admins können den Status mit \`/premium status\` prüfen.\nDer Bot-Betreiber aktiviert Premium mit \`/premium grant\`.`,
  );
}

module.exports = {
  FEATURES,
  CEO_USER_ID,
  envPremiumIds,
  isPremium,
  isPremiumGuild,
  premiumSource,
  isCeo,
  isBotOwner,
  premiumRequiredEmbed,
};
