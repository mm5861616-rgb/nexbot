const crypto = require('node:crypto');
const { EmbedBuilder, MessageFlags } = require('discord.js');

const COLOR = 0x9c58f2;
const COLOR_OK = 0x57f287;
const COLOR_ERR = 0xed4245;

function embed(title, description) {
  const e = new EmbedBuilder().setColor(COLOR);
  if (title) e.setTitle(String(title).slice(0, 256));
  if (description) e.setDescription(String(description).slice(0, 4096));
  return e;
}

function okEmbed(description, title = '✅ Erledigt') {
  return new EmbedBuilder().setColor(COLOR_OK).setTitle(title).setDescription(String(description).slice(0, 4096));
}

function errEmbed(description, title = '❌ Fehler') {
  return new EmbedBuilder().setColor(COLOR_ERR).setTitle(title).setDescription(String(description).slice(0, 4096));
}

function EPHEMERAL() {
  return { flags: MessageFlags.Ephemeral };
}

/**
 * Parst Dauern wie "30m", "1h30m", "2d", "1w".
 * Gibt Millisekunden zurueck oder null.
 */
function parseDuration(input) {
  if (!input) return null;
  const str = String(input).trim().toLowerCase().replace(/\s+/g, '');
  const re = /(\d+)(s|m|h|d|w|min|std|stunde|stunden|tag|tage|tagen|woche|wochen)/g;
  let total = 0;
  let matched = 0;
  let m;
  while ((m = re.exec(str)) !== null) {
    matched += m[0].length;
    const n = parseInt(m[1], 10);
    const unit = m[2];
    let ms = 0;
    if (unit === 's') ms = 1000;
    else if (unit === 'm' || unit === 'min') ms = 60 * 1000;
    else if (unit === 'h' || unit === 'std' || unit === 'stunde' || unit === 'stunden') ms = 60 * 60 * 1000;
    else if (unit === 'd' || unit === 'tag' || unit === 'tage' || unit === 'tagen') ms = 24 * 60 * 60 * 1000;
    else if (unit === 'w' || unit === 'woche' || unit === 'wochen') ms = 7 * 24 * 60 * 60 * 1000;
    total += n * ms;
  }
  if (matched !== str.length || total <= 0) return null;
  return total;
}

function formatDuration(ms) {
  if (!ms || ms <= 0) return '0s';
  const units = [
    ['w', 7 * 24 * 60 * 60 * 1000],
    ['d', 24 * 60 * 60 * 1000],
    ['h', 60 * 60 * 1000],
    ['m', 60 * 1000],
    ['s', 1000],
  ];
  let rest = ms;
  const parts = [];
  for (const [label, size] of units) {
    const n = Math.floor(rest / size);
    if (n > 0) {
      parts.push(`${n}${label}`);
      rest -= n * size;
    }
  }
  return parts.join(' ');
}

function newCaseId(prefix = 'M') {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let id = '';
  const bytes = crypto.randomBytes(8);
  for (let i = 0; i < 8; i++) id += chars[bytes[i] % chars.length];
  return `${prefix}-${id}`;
}

function timestamp(ms = Date.now()) {
  return `<t:${Math.floor(ms / 1000)}:f>`;
}

function slugify(str) {
  return String(str)
    .toLowerCase()
    .replace(/[äöüß]/g, (c) => ({ ä: 'ae', ö: 'oe', ü: 'ue', ß: 'ss' }[c]))
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80) || 'user';
}

function canModerate(member, target, guild) {
  if (!target) return false;
  if (guild.ownerId === member.id) return true;
  if (target.id === guild.ownerId) return false;
  if (target.id === member.id) return false;
  return member.roles.highest.position > target.roles.highest.position;
}

module.exports = {
  COLOR,
  COLOR_OK,
  COLOR_ERR,
  embed,
  okEmbed,
  errEmbed,
  EPHEMERAL,
  parseDuration,
  formatDuration,
  newCaseId,
  timestamp,
  slugify,
  canModerate,
};
