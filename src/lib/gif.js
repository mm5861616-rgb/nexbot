const fs = require('node:fs');
const path = require('node:path');
const { AttachmentBuilder } = require('discord.js');

const assetsDir = path.join(__dirname, '..', '..', 'assets');

/**
 * Sucht die GIF im assets-Ordner.
 * Bevorzugt nexbot.gif, dann Dateien mit "nex" im Namen, sonst die erste .gif.
 * Die Datei wird bei jedem Aufruf neu gesucht, damit die GIF auch nachtraeglich
 * (ohne Neustart) erkannt wird.
 */
function resolveGif() {
  try {
    const files = fs
      .readdirSync(assetsDir)
      .filter((f) => f.toLowerCase().endsWith('.gif'))
      .sort();
    if (!files.length) return null;
    const preferred =
      files.find((f) => f.toLowerCase() === 'nexbot.gif') ||
      files.find((f) => f.toLowerCase() === 'nex.gif') ||
      files.find((f) => /nex/i.test(f)) ||
      files[0];
    return path.join(assetsDir, preferred);
  } catch {
    return null;
  }
}

/**
 * Gibt die GIF als Discord-Anhang zurueck (oder ein leeres Array, wenn keine GIF existiert).
 * Jede Nachricht von NexBot wird ueber lib/respond.js gesendet und haengt diese GIF an.
 * Premium-Server koennen mit eigenem Branding (GIF oder Logo) die NexBot-GIF ersetzen.
 */
function gifFiles(guildId) {
  if (guildId) {
    try {
      const custom = require('./branding').brandingAttachment(guildId);
      if (custom) return [custom.attachment];
    } catch {}
  }
  const file = resolveGif();
  if (!file) return [];
  return [new AttachmentBuilder(file, { name: path.basename(file) })];
}

module.exports = { resolveGif, gifFiles };
