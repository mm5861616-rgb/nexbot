const fs = require('node:fs');
const path = require('node:path');

const dataDir = process.env.NEXBOT_DATA_DIR ? path.resolve(process.env.NEXBOT_DATA_DIR) : path.join(__dirname, '..', '..', 'data');
const file = path.join(dataDir, 'store.json');

let db = { guilds: {}, meta: {}, access: { roles: [], users: {} } };

function load() {
  try {
    db = JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    db = { guilds: {}, meta: {}, access: { roles: [], users: {} } };
  }
  if (!db.guilds) db.guilds = {};
  if (!db.meta) db.meta = {};
  if (!db.access || typeof db.access !== 'object') db.access = { roles: [], users: {} };
  if (!Array.isArray(db.access.roles)) db.access.roles = [];
  if (!db.access.users || typeof db.access.users !== 'object') db.access.users = {};
}
load();

function defaults() {
  return {
    welcome: {
      channelId: null,
      leaveChannelId: null,
      autoroleId: null,
      title: null,
      text: null,
    },
    logging: {
      channelId: null,
    },
    moderation: {
      cases: [],
      tempBans: [],
      warnLevels: [
        { warns: 3, action: 'timeout', durationMs: 60 * 60 * 1000, label: '1 Stunde Timeout' },
        { warns: 5, action: 'kick', label: 'Kick' },
        { warns: 7, action: 'ban', label: 'Bann' },
      ],
    },
    tickets: {
      panelChannelId: null,
      panelMessageId: null,
      supportRoleId: null,
      categoryId: null,
      categories: [],
      title: null,
      text: null,
      open: {},
      closed: [],
      blocked: {},
    },
    verification: {
      channelId: null,
      messageId: null,
      roleId: null,
      unverifiedRoleId: null,
      text: null,
    },
    protection: {
      lockdown: false,
      lockedChannels: [],
      honeypotChannelId: null,
      raid: { enabled: false, joins: 5, seconds: 10, action: 'kick' },
      joingate: { enabled: false, minAgeDays: 0, blockBots: false, blockLinks: false },
      raidModeUntil: 0,
    },
    suggestions: {
      channelId: null,
    },
    giveaways: {
      items: {},
    },
    serverstats: {
      categoryId: null,
      channels: {},
    },
    privatevoice: {
      hubChannelId: null,
      categoryId: null,
      name: 'Privat',
    },
    rewards: [],
    register: {
      channelId: null,
      roleId: null,
      text: null,
    },
    premium: {
      active: false,
      until: null,
      grantedBy: null,
      grantedAt: null,
    },
    branding: {
      logoFile: null,
      gifFile: null,
      logoUpdatedAt: 0,
      gifUpdatedAt: 0,
    },
    support: {
      waitingChannelId: null,
      teamRoleId: null,
      categoryId: null,
      cases: {},
    },
    team: {
      roleId: null,
      application: {
        panelChannelId: null,
        panelMessageId: null,
        reviewChannelId: null,
        questions: [],
      },
      applications: [],
      warnings: [],
    },
    news: {
      scheduled: [],
    },
    social: {
      youtube: [],
      twitch: [],
    },
  };
}

function mergeDefaults(target, src) {
  for (const [key, value] of Object.entries(src)) {
    if (target[key] === undefined) {
      target[key] = value;
    } else if (
      value &&
      typeof value === 'object' &&
      !Array.isArray(value) &&
      target[key] &&
      typeof target[key] === 'object' &&
      !Array.isArray(target[key])
    ) {
      mergeDefaults(target[key], value);
    }
  }
}

function getGuild(id) {
  if (!db.guilds[id]) db.guilds[id] = defaults();
  const g = db.guilds[id];
  mergeDefaults(g, defaults());
  return g;
}

function guildIds() {
  return Object.keys(db.guilds);
}

/** Dashboard-Rollen und ihre Zuordnung zu Discord-Usern (global). */
function getAccess() {
  if (!db.access || typeof db.access !== 'object') db.access = { roles: [], users: {} };
  if (!Array.isArray(db.access.roles)) db.access.roles = [];
  if (!db.access.users || typeof db.access.users !== 'object') db.access.users = {};
  return db.access;
}

let timer = null;
function save() {
  if (timer) return;
  timer = setTimeout(() => {
    timer = null;
    flush();
  }, 200);
  if (timer.unref) timer.unref();
}

function flush() {
  if (timer) {
    clearTimeout(timer);
    timer = null;
  }
  try {
    fs.mkdirSync(dataDir, { recursive: true });
    const tmp = `${file}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(db, null, 2));
    fs.renameSync(tmp, file);
  } catch (err) {
    console.error('[NexBot] Speichern fehlgeschlagen:', err);
  }
}

process.on('exit', () => {
  try {
    flush();
  } catch {}
});

module.exports = { getGuild, guildIds, getAccess, save, flush, dataDir };
