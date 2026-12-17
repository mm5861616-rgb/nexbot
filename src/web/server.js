/**
 * NexBot Web-Dashboard (Landing-Page + Panel).
 * Startet mit dem Bot (src/index.js) und nutzt denselben Store wie die Commands.
 * Login per Discord OAuth2 (Scopes: identify, guilds).
 */
const express = require('express');
const crypto = require('node:crypto');
const path = require('node:path');
const store = require('../lib/store');
const { send } = require('../lib/respond');
const { embed, parseDuration, newCaseId } = require('../lib/helpers');
const { FEATURES, CEO_USER_ID, premiumSource, isCeo, isBotOwner } = require('../lib/premium');
const branding = require('../lib/branding');
const ticketMod = require('../commands/tickets');
const protectionMod = require('../commands/protection');
const registerMod = require('../commands/register');
const teamMod = require('../commands/team');
const socialMod = require('../commands/social');
const { parseWhen } = require('../commands/news');

const WEB_DIR = path.join(__dirname, '..', '..', 'web');
const SESSION_TTL = 24 * 60 * 60 * 1000;
const TEXT_TYPES = [0, 5];
const VOICE_TYPES = [2, 13];
const CATEGORY_TYPES = [4];
const CHANNEL_KINDS = { text: TEXT_TYPES, voice: VOICE_TYPES, category: CATEGORY_TYPES };

/** Rechte, die im Admin-Panel an Dashboard-Rollen vergeben werden koennen. */
const PERMISSIONS = [
  { key: 'welcome', label: 'Willkommen' },
  { key: 'tickets', label: 'Tickets' },
  { key: 'support', label: 'Support' },
  { key: 'team', label: 'Teamverwaltung' },
  { key: 'verification', label: 'Verifizierung' },
  { key: 'protection', label: 'Server-Schutz (inkl. Lockdown)' },
  { key: 'moderation', label: 'Moderation (ansehen)' },
  { key: 'suggestions', label: 'Vorschläge' },
  { key: 'giveaways', label: 'Giveaways (ansehen)' },
  { key: 'serverstats', label: 'Server-Statistiken' },
  { key: 'privatevoice', label: 'Private Sprachkanäle' },
  { key: 'rewards', label: 'Rewards' },
  { key: 'news', label: 'Neuigkeiten' },
  { key: 'social', label: 'Social Media' },
  { key: 'register', label: 'Registrierung' },
  { key: 'logging', label: 'Logging' },
  { key: 'say', label: 'Nachrichten senden (/say)' },
  { key: 'branding', label: 'Eigenes Branding (Logo/GIF)' },
  { key: 'premium', label: 'Premium vergeben und beenden' },
  { key: 'staff', label: 'Rollen und Rechte verwalten' },
];
const PERM_KEYS = PERMISSIONS.map((p) => p.key);
const MODULE_PERMS = PERM_KEYS.filter((k) => k !== 'premium' && k !== 'staff');
const SETTINGS_SECTIONS = new Set(['welcome', 'logging', 'suggestions', 'register', 'verification', 'protection', 'tickets', 'support', 'team', 'privatevoice']);
const ACTION_PERMS = {
  'protection.lockdown': 'protection',
  'protection.unlock': 'protection',
  'verification.disable': 'verification',
  'news.create': 'news',
  'news.cancel': 'news',
  'social.add': 'social',
  'social.remove': 'social',
  'reward.add': 'rewards',
  'reward.remove': 'rewards',
  'say.send': 'say',
  'premium.grant': 'premium',
  'premium.revoke': 'premium',
};
const PANEL_PERMS = { ticket: 'tickets', verification: 'verification', register: 'register', team: 'team' };

function actionPermission(body) {
  if (body.action === 'panel.send') return PANEL_PERMS[body.type] || null;
  return ACTION_PERMS[body.action] || null;
}

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function clientId() {
  const id = (process.env.DISCORD_CLIENT_ID || '').trim();
  return /^\d{15,25}$/.test(id) ? id : '';
}

function clientSecret() {
  return (process.env.DISCORD_CLIENT_SECRET || '').trim();
}

function inviteUrl(guildId) {
  const cid = clientId();
  if (!cid) return null;
  let url = `https://discord.com/oauth2/authorize?client_id=${cid}&permissions=8&scope=bot%20applications.commands`;
  if (guildId) url += `&guild_id=${encodeURIComponent(guildId)}`;
  return url;
}

/**
 * DASHBOARD_URL sauber machen: Anfuehrungszeichen/Leerzeichen weg, https ergaenzen,
 * Slash am Ende und versehentliches /auth/callback entfernen.
 */
function dashboardUrl() {
  let raw = String(process.env.DASHBOARD_URL || '').trim().replace(/^["']+|["']+$/g, '').trim();
  if (!raw) return '';
  if (!/^https?:\/\//i.test(raw)) raw = `https://${raw}`;
  raw = raw.replace(/\/+$/, '').replace(/\/auth\/callback$/i, '');
  try {
    const u = new URL(raw);
    if (!u.hostname || !u.hostname.includes('.')) return '';
    return raw;
  } catch {
    return '';
  }
}

function baseUrl(req) {
  const configured = dashboardUrl();
  if (configured) return configured;
  return `${req.protocol}://${req.get('host')}`;
}

function parseCookies(req) {
  const out = {};
  for (const part of String(req.headers.cookie || '').split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    out[part.slice(0, idx).trim()] = decodeURIComponent(part.slice(idx + 1).trim());
  }
  return out;
}

function managePermission(guild) {
  if (!guild) return false;
  if (guild.owner) return true;
  let perms = 0n;
  try {
    perms = BigInt(guild.permissions || '0');
  } catch {
    perms = 0n;
  }
  const MANAGE_GUILD = 0x20n;
  const ADMINISTRATOR = 0x8n;
  return (perms & MANAGE_GUILD) !== 0n || (perms & ADMINISTRATOR) !== 0n;
}

/* ------------------------------------------------------------------ */
/* Zugriff: CEO, Server-Admins und Dashboard-Rollen                    */
/* ------------------------------------------------------------------ */

function staffRolesFor(userId) {
  const access = store.getAccess();
  const ids = Array.isArray(access.users[userId]) ? access.users[userId] : [];
  return access.roles.filter((r) => ids.includes(r.id));
}

function staffPermsFor(userId) {
  const set = new Set();
  for (const role of staffRolesFor(userId)) {
    for (const p of role.permissions || []) {
      if (PERM_KEYS.includes(p)) set.add(p);
    }
  }
  return set;
}

/**
 * Zugriff eines Users auf einen Server:
 *  - CEO: alles
 *  - Server-Admin (Discord-Recht „Server verwalten“): alle Module, aber kein Premium/Admin-Panel
 *  - Dashboard-Rolle: nur die eingestellten Rechte
 */
function resolveGuildAccess(session, guildId) {
  const userId = session.user.id;
  if (isCeo(userId)) return { level: 'ceo', perms: new Set(PERM_KEYS), roleNames: ['CEO'] };
  const entry = session.guilds.find((g) => g.id === guildId);
  if ((entry && managePermission(entry)) || (session.botAdmin && session.botAdmin.has(guildId))) {
    return { level: 'admin', perms: new Set(MODULE_PERMS), roleNames: ['Server-Admin'] };
  }
  const roles = staffRolesFor(userId);
  if (roles.length) {
    const perms = staffPermsFor(userId);
    if (perms.size) return { level: 'staff', perms, roleNames: roles.map((r) => r.name) };
  }
  return null;
}

function hasStaffPermission(session) {
  return isCeo(session.user.id) || staffPermsFor(session.user.id).has('staff');
}

/* ------------------------------------------------------------------ */
/* Einstellungen: Validierung & Speichern                              */
/* ------------------------------------------------------------------ */

function pickChannel(guild, value, kind) {
  if (!value) return null;
  const ch = guild.channels.cache.get(String(value));
  if (!ch) throw new HttpError(400, 'Kanal nicht gefunden. Lade die Seite neu und versuche es noch einmal.');
  if (!CHANNEL_KINDS[kind].includes(ch.type)) throw new HttpError(400, `Der Kanal #${ch.name} hat den falschen Typ.`);
  return ch.id;
}

function pickRole(guild, value) {
  if (!value) return null;
  const role = guild.roles.cache.get(String(value));
  if (!role) throw new HttpError(400, 'Rolle nicht gefunden. Lade die Seite neu und versuche es noch einmal.');
  if (role.id === guild.id || role.managed) throw new HttpError(400, 'Diese Rolle kann nicht verwendet werden.');
  return role.id;
}

function cleanText(value, max, { required = false, label = 'Text' } = {}) {
  const s = value === null || value === undefined ? '' : String(value).trim();
  if (!s) {
    if (required) throw new HttpError(400, `${label} darf nicht leer sein.`);
    return null;
  }
  return s.slice(0, max);
}

function clampInt(value, min, max, fallback) {
  const n = Number.parseInt(value, 10);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}

/**
 * Wendet Einstellungen eines Bereichs an. Wirft HttpError bei ungueltigen Werten.
 * Wird auch von den Tests aufgerufen.
 */
function applySettings(g, section, input, guild) {
  const body = input && typeof input === 'object' ? input : {};
  switch (section) {
    case 'welcome':
      g.welcome = {
        channelId: pickChannel(guild, body.channelId, 'text'),
        leaveChannelId: pickChannel(guild, body.leaveChannelId, 'text'),
        autoroleId: pickRole(guild, body.autoroleId),
        title: cleanText(body.title, 256),
        text: cleanText(body.text, 2000),
      };
      return g.welcome;
    case 'logging':
      g.logging.channelId = pickChannel(guild, body.channelId, 'text');
      return g.logging;
    case 'suggestions':
      g.suggestions.channelId = pickChannel(guild, body.channelId, 'text');
      return g.suggestions;
    case 'register':
      g.register = {
        channelId: pickChannel(guild, body.channelId, 'text'),
        roleId: pickRole(guild, body.roleId),
        text: cleanText(body.text, 2000),
      };
      return g.register;
    case 'verification': {
      const roleId = pickRole(guild, body.roleId);
      if (!roleId) {
        g.verification = { channelId: null, messageId: null, roleId: null, unverifiedRoleId: null, text: null };
        return g.verification;
      }
      g.verification.roleId = roleId;
      g.verification.unverifiedRoleId = pickRole(guild, body.unverifiedRoleId);
      g.verification.text = cleanText(body.text, 2000);
      return g.verification;
    }
    case 'protection': {
      const p = g.protection;
      if ('honeypotChannelId' in body) p.honeypotChannelId = pickChannel(guild, body.honeypotChannelId, 'text');
      if (body.raid && typeof body.raid === 'object') {
        p.raid = {
          enabled: !!body.raid.enabled,
          joins: clampInt(body.raid.joins, 2, 50, p.raid.joins ?? 5),
          seconds: clampInt(body.raid.seconds, 3, 120, p.raid.seconds ?? 10),
          action: ['kick', 'ban', 'lockdown'].includes(body.raid.action) ? body.raid.action : p.raid.action || 'kick',
        };
        if (!p.raid.enabled) p.raidModeUntil = 0;
      }
      if (body.joingate && typeof body.joingate === 'object') {
        p.joingate = {
          enabled: !!body.joingate.enabled,
          minAgeDays: clampInt(body.joingate.minAgeDays, 0, 365, p.joingate.minAgeDays ?? 0),
          blockBots: !!body.joingate.blockBots,
          blockLinks: !!body.joingate.blockLinks,
        };
      }
      return { honeypotChannelId: p.honeypotChannelId, raid: p.raid, joingate: p.joingate };
    }
    case 'tickets': {
      const t = g.tickets;
      t.supportRoleId = pickRole(guild, body.supportRoleId);
      t.categoryId = pickChannel(guild, body.categoryId, 'category');
      t.title = cleanText(body.title, 256);
      t.text = cleanText(body.text, 2000);
      if (Array.isArray(body.categories)) {
        const cats = [];
        for (const raw of body.categories.slice(0, 25)) {
          const name = String(raw ?? '').trim().slice(0, 100);
          if (!name) continue;
          if (cats.some((c) => c.toLowerCase() === name.toLowerCase())) throw new HttpError(400, `Die Kategorie "${name}" gibt es doppelt.`);
          cats.push(name);
        }
        if (!cats.length) throw new HttpError(400, 'Mindestens eine Ticket-Kategorie ist nötig.');
        t.categories = cats;
      }
      return {
        supportRoleId: t.supportRoleId,
        categoryId: t.categoryId,
        title: t.title,
        text: t.text,
        categories: t.categories.length ? t.categories : ['Allgemein', 'Support', 'Bug'],
      };
    }
    case 'support':
      g.support.waitingChannelId = pickChannel(guild, body.waitingChannelId, 'voice');
      g.support.teamRoleId = pickRole(guild, body.teamRoleId);
      g.support.categoryId = pickChannel(guild, body.categoryId, 'category');
      return { waitingChannelId: g.support.waitingChannelId, teamRoleId: g.support.teamRoleId, categoryId: g.support.categoryId };
    case 'team': {
      g.team.roleId = pickRole(guild, body.roleId);
      const app = body.application && typeof body.application === 'object' ? body.application : {};
      if ('reviewChannelId' in app) g.team.application.reviewChannelId = pickChannel(guild, app.reviewChannelId, 'text');
      if (Array.isArray(app.questions)) {
        const qs = app.questions
          .map((q) => String(q ?? '').trim().slice(0, 200))
          .filter(Boolean)
          .slice(0, 5);
        g.team.application.questions = qs;
      }
      return { roleId: g.team.roleId, application: g.team.application };
    }
    case 'privatevoice':
      g.privatevoice = {
        hubChannelId: pickChannel(guild, body.hubChannelId, 'voice'),
        categoryId: pickChannel(guild, body.categoryId, 'category'),
        name: cleanText(body.name, 80) || 'Privat',
      };
      return g.privatevoice;
    default:
      throw new HttpError(400, 'Unbekannter Einstellungsbereich.');
  }
}

/* ------------------------------------------------------------------ */
/* Daten fuer das Dashboard                                            */
/* ------------------------------------------------------------------ */

/**
 * Filtert die Serverdaten auf die Module, fuer die der User ein Recht hat.
 * Eine Rolle nur fuer Tickets bekommt z. B. keine Moderations-Faelle oder Bewerbungen.
 */
function filterGuildPayload(payload, perms) {
  const cfg = payload.config;
  const allowed = (perm) => perms.has(perm);
  const config = {};
  const moduleKeys = [
    ['welcome', 'welcome'],
    ['logging', 'logging'],
    ['suggestions', 'suggestions'],
    ['serverstats', 'serverstats'],
    ['register', 'register'],
    ['verification', 'verification'],
    ['privatevoice', 'privatevoice'],
    ['protection', 'protection'],
    ['tickets', 'tickets'],
    ['support', 'support'],
    ['team', 'team'],
    ['rewards', 'rewards'],
    ['news', 'news'],
    ['social', 'social'],
    ['giveaways', 'giveaways'],
    ['moderation', 'moderation'],
  ];
  for (const [key, perm] of moduleKeys) {
    if (allowed(perm) && cfg[key] !== undefined) config[key] = cfg[key];
  }
  const counts = {};
  if (allowed('tickets')) {
    counts.ticketsOpen = cfg.counts.ticketsOpen;
    counts.ticketsClosed = cfg.counts.ticketsClosed;
    counts.ticketsBlocked = cfg.counts.ticketsBlocked;
  }
  if (allowed('team')) {
    counts.teamOpen = cfg.counts.teamOpen;
    counts.teamWarnings = cfg.counts.teamWarnings;
  }
  if (allowed('team') && cfg.teamApplications !== undefined) config.teamApplications = cfg.teamApplications;
  config.counts = counts;
  const out = { ...payload, config };
  if (!allowed('branding')) delete out.branding;
  return out;
}

function guildPayload(client, guild, perms) {
  const g = store.getGuild(guild.id);
  const now = Date.now();

  const channels = [...guild.channels.cache.values()]
    .filter((c) => [0, 2, 4, 5, 13, 15].includes(c.type))
    .map((c) => ({ id: c.id, name: c.name || '?', type: c.type, parentId: c.parentId || null }))
    .sort((a, b) => a.type - b.type || a.name.localeCompare(b.name, 'de'));

  const roles = [...guild.roles.cache.values()]
    .filter((r) => r.id !== guild.id)
    .sort((a, b) => (b.position || 0) - (a.position || 0))
    .map((r) => ({ id: r.id, name: r.name, color: r.hexColor && r.hexColor !== '#000000' ? r.hexColor : null }));

  const source = premiumSource(guild.id);
  const ticketsOpen = Object.values(g.tickets.open || {});
  const cases = Array.isArray(g.moderation.cases) ? g.moderation.cases : [];
  const apps = Array.isArray(g.team.applications) ? g.team.applications : [];

  const giveaways = Object.values(g.giveaways.items || {}).map((i) => ({
    id: i.id || i.messageId || null,
    title: i.prize || i.title || 'Giveaway',
    channelId: i.channelId || null,
    endsAt: i.endsAt || null,
    ended: !!i.ended,
    winners: Array.isArray(i.winners) ? i.winners.length : 0,
  }));

  const payload = {
    guild: {
      id: guild.id,
      name: guild.name,
      icon: guild.iconURL?.({ size: 128 }) || null,
      memberCount: guild.memberCount ?? guild.members?.cache?.size ?? 0,
      ownerId: guild.ownerId || null,
    },
    channels,
    roles,
    premium: {
      active: !!source,
      source: source || null,
      until: g.premium.until || null,
      grantedBy: g.premium.grantedBy || null,
      features: FEATURES.map((f) => ({ name: f.name, description: f.description })),
    },
    branding: branding.summary(guild.id),
    config: {
      welcome: g.welcome,
      logging: g.logging,
      suggestions: g.suggestions,
      serverstats: {
        categoryId: g.serverstats.categoryId || null,
        channels: g.serverstats.channels || {},
      },
      register: g.register,
      verification: g.verification,
      privatevoice: g.privatevoice,
      protection: {
        lockdown: !!g.protection.lockdown,
        honeypotChannelId: g.protection.honeypotChannelId,
        raid: g.protection.raid,
        joingate: g.protection.joingate,
      },
      tickets: {
        panelChannelId: g.tickets.panelChannelId,
        supportRoleId: g.tickets.supportRoleId,
        categoryId: g.tickets.categoryId,
        title: g.tickets.title,
        text: g.tickets.text,
        categories: g.tickets.categories && g.tickets.categories.length ? g.tickets.categories : ['Allgemein', 'Support', 'Bug'],
      },
      support: {
        waitingChannelId: g.support.waitingChannelId,
        teamRoleId: g.support.teamRoleId,
        categoryId: g.support.categoryId,
      },
      team: {
        roleId: g.team.roleId,
        panelChannelId: g.team.application.panelChannelId,
        reviewChannelId: g.team.application.reviewChannelId,
        questions: g.team.application.questions || [],
      },
      rewards: (g.rewards || []).map((r) => ({ roleId: r.roleId, text: r.text })),
      news: (g.news.scheduled || [])
        .filter((n) => !n.sent)
        .sort((a, b) => a.sendAt - b.sendAt)
        .map((n) => ({ id: n.id, channelId: n.channelId, title: n.title, text: n.text, roleId: n.roleId || null, sendAt: n.sendAt })),
      social: {
        youtube: (g.social.youtube || []).map((s) => ({
          ytChannelId: s.ytChannelId,
          name: s.name || s.ytChannelId,
          discordChannelId: s.discordChannelId,
          pingRoleId: s.pingRoleId || null,
        })),
        twitch: (g.social.twitch || []).map((s) => ({
          login: s.login,
          name: s.name || s.login,
          discordChannelId: s.discordChannelId,
          pingRoleId: s.pingRoleId || null,
          isLive: !!s.isLive,
        })),
        twitchConfigured: socialMod.twitchConfigured(),
      },
      giveaways,
      moderation: {
        warnLevels: g.moderation.warnLevels || [],
        caseCount: cases.length,
        tempBanCount: (g.moderation.tempBans || []).filter((t) => !t.done && (!t.until || t.until > now)).length,
        recentCases: cases
          .slice(-15)
          .reverse()
          .map((c) => ({
            id: c.id || null,
            type: c.type || 'case',
            userId: c.userId || null,
            userTag: c.userTag || null,
            modId: c.moderatorId || c.modId || null,
            reason: c.reason || null,
            createdAt: c.createdAt || null,
          })),
      },
      teamApplications: apps.slice(-20).reverse().map((a) => ({
        id: a.id,
        userId: a.userId,
        userTag: a.userTag || null,
        status: a.status,
        createdAt: a.createdAt || null,
      })),
      counts: {
        ticketsOpen: ticketsOpen.length,
        ticketsClosed: (g.tickets.closed || []).length,
        ticketsBlocked: Object.keys(g.tickets.blocked || {}).length,
        teamOpen: apps.filter((a) => a.status === 'open').length,
        teamWarnings: (g.team.warnings || []).length,
      },
    },
  };
  if (!perms) return payload;
  return filterGuildPayload(payload, perms instanceof Set ? perms : new Set(perms));
}

async function handleAction(client, session, guild, body, req, access = {}) {
  const g = store.getGuild(guild.id);
  const action = String(body.action || '');

  if (action === 'say.send') {
    const channel = guild.channels.cache.get(String(body.channelId || ''));
    if (!channel || !TEXT_TYPES.includes(channel.type)) throw new HttpError(400, 'Bitte einen Textkanal auswählen.');
    const text = cleanText(body.text, 2000, { required: true, label: 'Nachricht' });
    try {
      const msg = await send(channel, { content: text, allowedMentions: { parse: ['users', 'roles'] } });
      return { ok: true, message: `Nachricht in #${channel.name} gesendet. [Zur Nachricht](${msg.url})` };
    } catch (err) {
      throw new HttpError(400, `Konnte nicht senden: ${err.message}`);
    }
  }

  if (action === 'panel.send') {
    const channel = guild.channels.cache.get(String(body.channelId || ''));
    if (!channel || !TEXT_TYPES.includes(channel.type)) throw new HttpError(400, 'Bitte einen Textkanal auswählen.');
    let msg;
    if (body.type === 'ticket') {
      msg = await send(channel, { embeds: [ticketMod.panel.embed(g)], components: [ticketMod.panel.row(g)] });
      g.tickets.panelChannelId = channel.id;
      g.tickets.panelMessageId = msg.id;
    } else if (body.type === 'verification') {
      if (!g.verification.roleId) throw new HttpError(400, 'Lege zuerst die Verifizierungs-Rolle fest und drücke auf Speichern.');
      msg = await send(channel, protectionMod.panel.payload(g.verification, guild.id));
      g.verification.channelId = channel.id;
      g.verification.messageId = msg.id;
    } else if (body.type === 'register') {
      if (!g.register.roleId) throw new HttpError(400, 'Lege zuerst die Registrierungs-Rolle fest und drücke auf Speichern.');
      msg = await send(channel, { embeds: [registerMod.panel.embed(g.register.text)], components: [registerMod.panel.row()] });
      g.register.channelId = channel.id;
    } else if (body.type === 'team') {
      if (!g.team.roleId) throw new HttpError(400, 'Lege zuerst die Team-Rolle fest und drücke auf Speichern.');
      msg = await send(channel, { embeds: [teamMod.panel.embed(g)], components: [teamMod.panel.row()] });
      g.team.application.panelChannelId = channel.id;
      g.team.application.panelMessageId = msg.id;
    } else {
      throw new HttpError(400, 'Unbekannter Panel-Typ.');
    }
    store.save();
    return { ok: true, message: `Panel wurde in #${channel.name} gesendet.` };
  }

  if (action === 'protection.lockdown' || action === 'protection.unlock') {
    const lock = action === 'protection.lockdown';
    if (lock && g.protection.lockdown) throw new HttpError(400, 'Der Lockdown ist bereits aktiv.');
    if (!lock && !g.protection.lockdown) throw new HttpError(400, 'Es ist kein Lockdown aktiv.');
    const count = lock ? await protectionMod.lockdown(guild, g) : await protectionMod.unlock(guild, g);
    return { ok: true, message: lock ? `Lockdown aktiviert: ${count} Kanäle gesperrt.` : `Lockdown beendet: ${count} Kanäle entsperrt.` };
  }

  if (action === 'verification.disable') {
    g.verification = { channelId: null, messageId: null, roleId: null, unverifiedRoleId: null, text: null };
    store.save();
    return { ok: true, message: 'Verifizierung wurde deaktiviert.' };
  }

  if (action === 'news.create') {
    const channel = guild.channels.cache.get(String(body.channelId || ''));
    if (!channel || !TEXT_TYPES.includes(channel.type)) throw new HttpError(400, 'Bitte einen Textkanal auswählen.');
    const title = cleanText(body.title, 256, { required: true, label: 'Titel' });
    const text = cleanText(body.text, 2000, { required: true, label: 'Text' });
    const sendAt = parseWhen(body.when);
    if (!sendAt) throw new HttpError(400, 'Ungültige Zeitangabe. Beispiele: 30m, 2h, 1d oder 24.12.2026 18:00.');
    if (sendAt <= Date.now() + 5000) throw new HttpError(400, 'Der Zeitpunkt muss in der Zukunft liegen.');
    if (sendAt > Date.now() + 366 * 24 * 60 * 60 * 1000) throw new HttpError(400, 'Der Zeitpunkt darf höchstens 1 Jahr in der Zukunft liegen.');
    const roleId = pickRole(guild, body.roleId);
    const item = {
      id: newCaseId('N'),
      channelId: channel.id,
      title,
      text,
      roleId,
      sendAt,
      createdBy: session.user.id,
      createdAt: Date.now(),
      sent: false,
    };
    g.news.scheduled.push(item);
    store.save();
    return { ok: true, message: `Neuigkeit #${item.id} wurde geplant.`, item };
  }

  if (action === 'news.cancel') {
    const id = String(body.id || '').replace(/^#/, '');
    const idx = g.news.scheduled.findIndex((n) => n.id === id && !n.sent);
    if (idx === -1) throw new HttpError(404, 'Geplante Neuigkeit nicht gefunden.');
    g.news.scheduled.splice(idx, 1);
    store.save();
    return { ok: true, message: `Geplante Neuigkeit #${id} wurde abgesagt.` };
  }

  if (action === 'social.add') {
    const platform = body.platform;
    const channel = guild.channels.cache.get(String(body.discordChannelId || ''));
    if (!channel || !TEXT_TYPES.includes(channel.type)) throw new HttpError(400, 'Bitte einen Textkanal als Ziel auswählen.');
    const pingRoleId = pickRole(guild, body.pingRoleId);
    if (platform === 'youtube') {
      const ytChannelId = String(body.ytChannelId || '').trim();
      if (!/^[A-Za-z0-9_-]{10,64}$/.test(ytChannelId)) throw new HttpError(400, 'Ungültige YouTube-Kanal-ID.');
      if (g.social.youtube.some((s) => s.ytChannelId === ytChannelId)) throw new HttpError(400, 'Für diesen YouTube-Kanal gibt es bereits ein Abo.');
      let name = cleanText(body.name, 100);
      let lastVideoId = null;
      let note = '';
      try {
        const entries = await socialMod.fetchYouTubeFeed(ytChannelId);
        lastVideoId = entries[0]?.id || null;
        if (!name && entries[0]?.author) name = entries[0].author;
        note = entries.length ? ' Feed gelesen.' : ' Feed ist leer.';
      } catch (err) {
        note = ` ⚠️ Feed konnte noch nicht gelesen werden: ${err.message}`;
      }
      g.social.youtube.push({ ytChannelId, discordChannelId: channel.id, pingRoleId, name, lastVideoId });
      store.save();
      return { ok: true, message: `YouTube-Abo für ${name || ytChannelId} eingerichtet.${note}` };
    }
    if (platform === 'twitch') {
      const login = String(body.login || '').trim().replace(/^@/, '').toLowerCase();
      if (!/^[a-z0-9_]{3,25}$/.test(login)) throw new HttpError(400, 'Ungültiger Twitch-Name (3–25 Zeichen: Buchstaben, Zahlen, _).');
      if (!socialMod.twitchConfigured()) throw new HttpError(400, 'Twitch ist noch nicht eingerichtet. Trage TWITCH_CLIENT_ID und TWITCH_CLIENT_SECRET in die .env ein.');
      if (g.social.twitch.some((s) => s.login === login)) throw new HttpError(400, 'Für diesen Twitch-Kanal gibt es bereits ein Abo.');
      const user = await socialMod.fetchTwitchUser(login);
      if (!user) throw new HttpError(404, `Twitch-Kanal ${login} wurde nicht gefunden.`);
      const name = cleanText(body.name, 100) || user.display_name || user.login;
      g.social.twitch.push({ login: user.login, name, discordChannelId: channel.id, pingRoleId, isLive: false, lastStartedAt: null });
      store.save();
      return { ok: true, message: `Twitch-Abo für ${name} eingerichtet.` };
    }
    throw new HttpError(400, 'Unbekannte Plattform.');
  }

  if (action === 'social.remove') {
    if (body.platform === 'youtube') {
      const before = g.social.youtube.length;
      g.social.youtube = g.social.youtube.filter((s) => s.ytChannelId !== String(body.id || ''));
      if (g.social.youtube.length === before) throw new HttpError(404, 'Dieses YouTube-Abo existiert nicht.');
    } else if (body.platform === 'twitch') {
      const before = g.social.twitch.length;
      g.social.twitch = g.social.twitch.filter((s) => s.login !== String(body.id || ''));
      if (g.social.twitch.length === before) throw new HttpError(404, 'Dieses Twitch-Abo existiert nicht.');
    } else {
      throw new HttpError(400, 'Unbekannte Plattform.');
    }
    store.save();
    return { ok: true, message: 'Abo wurde entfernt.' };
  }

  if (action === 'reward.add') {
    const roleId = pickRole(guild, body.roleId);
    if (!roleId) throw new HttpError(400, 'Bitte eine Rolle auswählen.');
    const role = guild.roles.cache.get(roleId);
    if (guild.members?.me && role.position >= guild.members.me.roles.highest.position) {
      throw new HttpError(400, 'Die Rolle liegt über der höchsten Rolle von NexBot.');
    }
    const text = cleanText(body.text, 100, { required: true, label: 'Status-Text' });
    g.rewards = g.rewards.filter((r) => r.roleId !== roleId);
    g.rewards.push({ roleId, text });
    store.save();
    const note = process.env.ENABLE_PRESENCE === 'true' ? '' : ' Hinweis: Aktiviere ENABLE_PRESENCE=true in der .env, damit Rewards automatisch vergeben werden.';
    return { ok: true, message: `Reward-Regel gespeichert.${note}` };
  }

  if (action === 'reward.remove') {
    const before = g.rewards.length;
    g.rewards = g.rewards.filter((r) => r.roleId !== String(body.roleId || ''));
    if (g.rewards.length === before) throw new HttpError(404, 'Diese Reward-Regel existiert nicht.');
    store.save();
    return { ok: true, message: 'Reward-Regel wurde entfernt.' };
  }

  if (action === 'premium.grant' || action === 'premium.revoke') {
    if (!access.canPremium && !isBotOwner(session.user.id)) throw new HttpError(403, 'Keine Berechtigung, Premium zu vergeben.');
    // Ziel-Server: leer = aktueller Server, sonst jede Server-ID, auf der NexBot ist
    const targetId = body.guildId ? String(body.guildId).trim() : guild.id;
    let targetGuild = guild;
    if (targetId !== guild.id) {
      if (!/^\d{15,25}$/.test(targetId)) throw new HttpError(400, 'Ungültige Server-ID.');
      targetGuild = client.guilds.cache.get(targetId);
      if (!targetGuild) throw new HttpError(404, 'Server nicht gefunden. NexBot muss auf dem Server sein.');
    }
    const target = store.getGuild(targetId);
    const targetName = targetGuild.name || targetId;
    if (action === 'premium.revoke') {
      target.premium = { active: false, until: null, grantedBy: null, grantedAt: null };
      store.save();
      const envNote = (process.env.PREMIUM_GUILD_IDS || '').split(',').map((s) => s.trim()).includes(targetId)
        ? ' Hinweis: Der Server steht noch in PREMIUM_GUILD_IDS in der .env.'
        : '';
      return { ok: true, message: `Premium für **${targetName}** wurde beendet.${envNote}` };
    }
    let until = null;
    let durationMs = null;
    if (body.duration) {
      durationMs = parseDuration(body.duration);
      if (!durationMs) throw new HttpError(400, 'Ungültige Dauer. Beispiele: 30d, 2w, 12h.');
      until = Date.now() + durationMs;
    }
    target.premium = { active: true, until, grantedBy: session.user.id, grantedAt: Date.now() };
    store.save();
    return {
      ok: true,
      message: until ? `Premium für **${targetName}** wurde für ${body.duration} aktiviert.` : `Premium für **${targetName}** wurde dauerhaft aktiviert.`,
    };
  }

  throw new HttpError(400, 'Unbekannte Aktion.');
}

/* ------------------------------------------------------------------ */
/* Admin-Panel: Rollen und Rechte                                      */
/* ------------------------------------------------------------------ */

async function handleStaffAction(session, body) {
  if (!hasStaffPermission(session)) {
    throw new HttpError(403, 'Nur der CEO oder ein Mitglied mit dem Recht „Rollen und Rechte verwalten“ kann Rollen ändern.');
  }
  const access = store.getAccess();
  const action = String(body.action || '');

  const cleanPerms = (input) => {
    const out = [];
    for (const p of Array.isArray(input) ? input : []) {
      if (PERM_KEYS.includes(p) && !out.includes(p)) out.push(p);
    }
    return out;
  };
  const cleanRoleName = (v) => cleanText(v, 40, { required: true, label: 'Rollenname' });
  const findRole = (id) => access.roles.find((r) => r.id === String(id || ''));

  if (action === 'role.create') {
    const name = cleanRoleName(body.name);
    if (access.roles.some((r) => r.name.toLowerCase() === name.toLowerCase())) throw new HttpError(400, 'Eine Rolle mit diesem Namen gibt es schon.');
    const role = { id: newCaseId('R'), name, permissions: cleanPerms(body.permissions), createdAt: Date.now(), createdBy: session.user.id };
    access.roles.push(role);
    store.save();
    return { ok: true, message: `Rolle „${role.name}“ wurde erstellt.`, role };
  }

  if (action === 'role.update') {
    const role = findRole(body.id);
    if (!role) throw new HttpError(404, 'Rolle nicht gefunden.');
    if (body.name !== undefined) {
      const name = cleanRoleName(body.name);
      if (access.roles.some((r) => r.id !== role.id && r.name.toLowerCase() === name.toLowerCase())) throw new HttpError(400, 'Eine Rolle mit diesem Namen gibt es schon.');
      role.name = name;
    }
    if (body.permissions !== undefined) role.permissions = cleanPerms(body.permissions);
    role.updatedAt = Date.now();
    store.save();
    return { ok: true, message: `Rolle „${role.name}“ wurde gespeichert.` };
  }

  if (action === 'role.delete') {
    const idx = access.roles.findIndex((r) => r.id === String(body.id || ''));
    if (idx === -1) throw new HttpError(404, 'Rolle nicht gefunden.');
    const [removed] = access.roles.splice(idx, 1);
    for (const [userId, ids] of Object.entries(access.users)) {
      const left = (ids || []).filter((rid) => rid !== removed.id);
      if (left.length) access.users[userId] = left;
      else delete access.users[userId];
    }
    store.save();
    return { ok: true, message: `Rolle „${removed.name}“ wurde gelöscht.` };
  }

  if (action === 'user.assign') {
    const userId = String(body.userId || '').trim();
    if (!/^\d{15,25}$/.test(userId)) throw new HttpError(400, 'Ungültige Discord-User-ID (nur Zahlen, 15–25 Stellen).');
    if (isCeo(userId)) throw new HttpError(400, 'Der CEO hat bereits alle Rechte.');
    const role = findRole(body.roleId);
    if (!role) throw new HttpError(404, 'Rolle nicht gefunden.');
    const ids = Array.isArray(access.users[userId]) ? access.users[userId] : [];
    if (!ids.includes(role.id)) ids.push(role.id);
    access.users[userId] = ids;
    store.save();
    return { ok: true, message: `Rolle „${role.name}“ wurde an \`${userId}\` vergeben.` };
  }

  if (action === 'user.unassign') {
    const userId = String(body.userId || '').trim();
    const roleId = String(body.roleId || '');
    const ids = Array.isArray(access.users[userId]) ? access.users[userId] : [];
    const left = ids.filter((rid) => rid !== roleId);
    if (left.length) access.users[userId] = left;
    else delete access.users[userId];
    store.save();
    return { ok: true, message: 'Rolle wurde entfernt.' };
  }

  throw new HttpError(400, 'Unbekannte Aktion.');
}

/* ------------------------------------------------------------------ */
/* Express-App                                                         */
/* ------------------------------------------------------------------ */

function createApp(client) {
  const app = express();
  const sessions = new Map();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '200kb' }));

  function getSession(req) {
    const sid = parseCookies(req).nexbot_sid;
    if (!sid) return null;
    const s = sessions.get(sid);
    if (!s) return null;
    if (s.expiresAt < Date.now()) {
      sessions.delete(sid);
      return null;
    }
    return s;
  }

  function requireApi(req, res, next) {
    const session = getSession(req);
    if (!session) return res.status(401).json({ error: 'Nicht angemeldet.' });
    req.session = session;
    next();
  }

  function resolveGuild(req, res, next) {
    const guild = client.guilds.cache.get(req.params.id);
    if (!guild) return res.status(404).json({ error: 'NexBot ist nicht auf diesem Server.' });
    const access = resolveGuildAccess(req.session, guild.id);
    if (!access) return res.status(403).json({ error: 'Du hast keine Berechtigung für diesen Server.' });
    req.guild = guild;
    req.access = access;
    next();
  }

  app.use(express.static(WEB_DIR, { index: false }));

  app.get('/', (req, res) => res.sendFile(path.join(WEB_DIR, 'index.html')));

  app.get('/health', (req, res) => res.json({ ok: true, bot: client?.user ? 'online' : 'starting' }));

  // Standard-GIF fuer die Chat-Vorschau im Dashboard
  app.get('/branding-default.gif', (req, res) => {
    const file = require('../lib/gif').resolveGif();
    if (!file) return res.status(404).end();
    res.type('image/gif').sendFile(file);
  });

  app.get('/api/public', (req, res) => {
    const cid = clientId();
    const guilds = [...(client.guilds?.cache?.values?.() || [])];
    res.json({
      botName: client.user?.username || 'NexBot',
      botAvatar: client.user?.displayAvatarURL?.({ size: 128 }) || null,
      guildCount: guilds.length,
      memberCount: guilds.reduce((n, g) => n + (g.memberCount || 0), 0),
      inviteUrl: inviteUrl(),
      loginConfigured: !!(cid && clientSecret()),
      version: require('../../package.json').version,
    });
  });

  app.get('/auth/debug', (req, res) => {
    const configured = dashboardUrl();
    const redirectUri = `${baseUrl(req)}/auth/callback`;
    const cid = clientId();
    let guildInfo = '';
    const session = getSession(req);
    if (session) {
      const rows = [];
      for (const live of client.guilds.cache.values()) {
        const entry = session.guilds.find((g) => g.id === live.id);
        const access = resolveGuildAccess(session, live.id);
        rows.push(`<tr><td>${escapeHtml(live.name || live.id)}<br><small>${escapeHtml(live.id)}</small></td><td>ja</td><td>${entry?.owner ? 'ja' : 'nein'}</td><td>${entry && managePermission(entry) ? 'ja' : 'nein'}</td><td>${session.botAdmin?.has(live.id) ? 'ja' : 'nein'}</td><td>${access ? escapeHtml(access.level) : 'nein'}</td></tr>`);
      }
      for (const entry of session.guilds) {
        if (client.guilds.cache.has(entry.id)) continue;
        rows.push(`<tr><td>${escapeHtml(entry.name || entry.id)}<br><small>${escapeHtml(entry.id)}</small></td><td>nein</td><td>${entry.owner ? 'ja' : 'nein'}</td><td>${managePermission(entry) ? 'ja' : 'nein'}</td><td>nein</td><td>${managePermission(entry) ? 'admin (Bot fehlt)' : 'nein'}</td></tr>`);
      }
      guildInfo = `<h2 style="margin-top:20px">Deine Server</h2><p>Angemeldet als <b>${escapeHtml(session.user.username)}</b> (${escapeHtml(session.user.id)}).</p><table style="width:100%;text-align:left;border-collapse:collapse;font-size:13px"><tr><th>Server</th><th>Bot da</th><th>Inhaber</th><th>Verwalten-Recht</th><th>Bot-Admin</th><th>Zugriff</th></tr>${rows.join('') || '<tr><td colspan="6">Keine Server gefunden.</td></tr>'}</table><p style="margin-top:10px"><b>Wichtig:</b> Damit du einen Server im Dashboard bearbeiten kannst, brauchst du dort das Discord-Recht <b>Server verwalten</b> oder <b>Administrator</b> (z. B. ueber deine Admin-Rolle), oder du bist Inhaber. Eine Rolle, die nur &bdquo;Admin&ldquo; heisst, aber diese Rechte nicht hat, zaehlt nicht.</p>`;
    }
    res.type('html').send(`<!doctype html><html lang="de"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Login-Pruefung</title><link rel="stylesheet" href="/style.css"></head><body class="auth-page"><div class="auth-card" style="max-width:760px"><h1>Login-Pruefung</h1><p>Diese Werte nutzt NexBot gerade fuer den Discord-Login:</p><table style="width:100%;text-align:left;border-collapse:collapse"><tr><td><b>Redirect-URL</b></td><td><code>${escapeHtml(redirectUri)}</code></td></tr><tr><td><b>Client-ID</b></td><td><code>${escapeHtml(cid || 'fehlt')}</code></td></tr><tr><td><b>DASHBOARD_URL</b></td><td><code>${escapeHtml(configured || 'nicht gesetzt (nutzt aktuelle Adresse)')}</code></td></tr><tr><td><b>Aufgerufen ueber</b></td><td><code>${escapeHtml(`${req.protocol}://${req.get('host')}`)}</code></td></tr></table><p style="margin-top:14px">So muss es im Discord Developer Portal aussehen:</p><ol><li>Richtige App oeffnen (die App mit der Client-ID oben).</li><li><b>OAuth2</b> -&gt; <b>Redirects</b> -&gt; <b>Add Redirect</b>.</li><li>Exakt die Redirect-URL oben einfuegen (gleiches https, gleiche Domain, gleicher Pfad).</li><li><b>Save Changes</b> klicken.</li></ol>${guildInfo}<p style="margin-top:14px">Zusaetzlich kann die Adresse <code>http://localhost:3000/auth/callback</code> fuer lokale Tests in der Liste stehen.</p><a class="btn btn-primary" href="/auth/login">Login erneut versuchen</a> <a class="btn" href="/dashboard" style="margin-left:8px">Zum Dashboard</a></div></body></html>`);
  });

  app.get('/auth/login', (req, res) => {
    const cid = clientId();
    const secret = clientSecret();
    if (!cid || !secret) {
      return res.status(503).type('html').send(`<!doctype html><html lang="de"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Dashboard – Login nicht eingerichtet</title><link rel="stylesheet" href="/style.css"></head><body class="auth-page"><div class="auth-card"><h1>Dashboard-Login ist noch nicht eingerichtet</h1><p>Trage in der <code>.env</code> diese Werte ein und starte NexBot neu:</p><pre>DISCORD_CLIENT_ID=deine-app-id
DISCORD_CLIENT_SECRET=dein-client-secret</pre><p>Die App-ID und das Client-Secret findest du im <a href="https://discord.com/developers/applications" target="_blank" rel="noopener">Discord Developer Portal</a> unter deiner App → <b>OAuth2</b>. Trage dort unter <b>Redirects</b> diese Adresse ein:</p><pre>${baseUrl(req)}/auth/callback</pre><p>Auf der gleichen Seite kannst du optional auch das Bot-Token zurücksetzen. Danach funktioniert die Anmeldung mit Discord.</p><a class="btn btn-primary" href="/">Zur Startseite</a></div></body></html>`);
    }
    const state = crypto.randomBytes(16).toString('hex');
    const redirectUri = `${baseUrl(req)}/auth/callback`;
    console.log(`[NexBot] Login-Redirect-URL: ${redirectUri}${dashboardUrl() ? '' : ' (DASHBOARD_URL fehlt oder ist ungueltig - bitte z. B. https://deine-domain.up.railway.app setzen)'}`);
    const secure = redirectUri.startsWith('https://');
    res.cookie('nexbot_state', state, { httpOnly: true, sameSite: 'lax', secure, maxAge: 10 * 60 * 1000, path: '/' });
    const url = new URL('https://discord.com/oauth2/authorize');
    url.searchParams.set('client_id', cid);
    url.searchParams.set('response_type', 'code');
    url.searchParams.set('redirect_uri', redirectUri);
    url.searchParams.set('scope', 'identify guilds');
    url.searchParams.set('state', state);
    url.searchParams.set('prompt', 'none');
    res.redirect(url.toString());
  });

  app.get('/auth/callback', async (req, res) => {
    const cid = clientId();
    const secret = clientSecret();
    try {
      if (!cid || !secret) throw new Error('OAuth ist nicht eingerichtet.');
      const state = parseCookies(req).nexbot_state;
      if (!state || state !== req.query.state || !req.query.code) throw new Error('Ungültige Anmeldung. Bitte versuche es noch einmal.');
      const redirectUri = `${baseUrl(req)}/auth/callback`;
      const tokenRes = await fetch('https://discord.com/api/oauth2/token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ client_id: cid, client_secret: secret, grant_type: 'authorization_code', code: String(req.query.code), redirect_uri: redirectUri }),
        signal: AbortSignal.timeout(10000),
      });
      if (!tokenRes.ok) throw new Error('Anmeldung bei Discord fehlgeschlagen.');
      const token = await tokenRes.json();
      const headers = { Authorization: `Bearer ${token.access_token}` };
      const [userRes, guildsRes] = await Promise.all([
        fetch('https://discord.com/api/users/@me', { headers, signal: AbortSignal.timeout(10000) }),
        fetch('https://discord.com/api/users/@me/guilds?limit=200', { headers, signal: AbortSignal.timeout(10000) }),
      ]);
      if (!userRes.ok || !guildsRes.ok) throw new Error('Discord-Daten konnten nicht geladen werden.');
      const user = await userRes.json();
      const guilds = await guildsRes.json();
      const sid = crypto.randomBytes(32).toString('hex');
      const now = Date.now();
      sessions.set(sid, {
        user: {
          id: user.id,
          username: user.global_name || user.username,
          globalName: user.global_name || null,
          tag: user.discriminator && user.discriminator !== '0' ? `${user.username}#${user.discriminator}` : `@${user.username}`,
          avatar: user.avatar ? `https://cdn.discordapp.com/avatars/${user.id}/${user.avatar}.png?size=128` : null,
        },
        accessToken: token.access_token,
        guilds: Array.isArray(guilds) ? guilds : [],
        guildsFetchedAt: now,
        expiresAt: now + SESSION_TTL,
      });
      res.clearCookie('nexbot_state', { path: '/' });
      res.cookie('nexbot_sid', sid, {
        httpOnly: true,
        sameSite: 'lax',
        secure: redirectUri.startsWith('https://'),
        maxAge: SESSION_TTL,
        path: '/',
      });
      res.redirect('/dashboard');
    } catch (err) {
      res.status(400).type('html').send(`<!doctype html><html lang="de"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Login fehlgeschlagen</title><link rel="stylesheet" href="/style.css"></head><body class="auth-page"><div class="auth-card"><h1>Anmeldung fehlgeschlagen</h1><p>${escapeHtml(err.message || 'Unbekannter Fehler')}</p><a class="btn btn-primary" href="/auth/login">Erneut versuchen</a></div></body></html>`);
    }
  });

  app.post('/auth/logout', (req, res) => {
    const sid = parseCookies(req).nexbot_sid;
    if (sid) sessions.delete(sid);
    res.clearCookie('nexbot_sid', { path: '/' });
    res.json({ ok: true });
  });

  app.get('/dashboard', (req, res) => {
    if (!getSession(req)) return res.redirect('/auth/login');
    res.sendFile(path.join(WEB_DIR, 'dashboard.html'));
  });

  app.get('/api/me', requireApi, async (req, res) => {
    const session = req.session;
    if (Date.now() - session.guildsFetchedAt > 60000 && session.accessToken) {
      try {
        const r = await fetch('https://discord.com/api/users/@me/guilds?limit=200', {
          headers: { Authorization: `Bearer ${session.accessToken}` },
          signal: AbortSignal.timeout(8000),
        });
        if (r.ok) {
          const guilds = await r.json();
          if (Array.isArray(guilds)) {
            session.guilds = guilds;
            session.guildsFetchedAt = Date.now();
          }
        }
      } catch {}
    }
    const userId = session.user.id;
    // Zusaetzlich die echten Server-Rechte ueber den Bot pruefen (zuverlaessiger als die
    // OAuth-Serverliste, z. B. wenn der User Admin-Rechte nur ueber eine Rolle hat).
    const botAdmin = new Set();
    if (!isCeo(userId)) {
      await Promise.all(
        [...client.guilds.cache.values()].map(async (live) => {
          const entry = session.guilds.find((g) => g.id === live.id);
          if (entry && managePermission(entry)) return;
          try {
            if (live.ownerId === userId) { botAdmin.add(live.id); return; }
            const member = await live.members?.fetch?.(userId);
            const p = member?.permissions;
            if (p && (p.has?.('Administrator') || p.has?.('ManageGuild'))) botAdmin.add(live.id);
          } catch {}
        }),
      );
    }
    session.botAdmin = botAdmin;
    const staffRoles = isCeo(userId) ? ['CEO'] : staffRolesFor(userId).map((r) => r.name);
    const guilds = [];
    const seen = new Set();
    for (const live of client.guilds.cache.values()) {
      const access = resolveGuildAccess(session, live.id);
      if (!access) continue;
      seen.add(live.id);
      guilds.push({
        id: live.id,
        name: live.name || live.id,
        icon: live.iconURL?.({ size: 128 }) || null,
        level: access.level,
        perms: [...access.perms],
        roleNames: access.roleNames,
        bot: true,
        inviteUrl: null,
      });
    }
    // Eigene Server (Admin-Recht), auf denen NexBot noch nicht ist: anzeigen mit Einladen-Knopf
    for (const entry of session.guilds) {
      if (seen.has(entry.id) || client.guilds.cache.has(entry.id) || !managePermission(entry)) continue;
      seen.add(entry.id);
      guilds.push({
        id: entry.id,
        name: entry.name || entry.id,
        icon: entry.icon ? `https://cdn.discordapp.com/icons/${entry.id}/${entry.icon}.png?size=128` : null,
        level: 'admin',
        perms: [],
        roleNames: ['Server-Admin'],
        bot: false,
        inviteUrl: inviteUrl(entry.id),
      });
    }
    guilds.sort((a, b) => a.name.localeCompare(b.name, 'de'));
    const adminAny = guilds.some((g) => g.level === 'admin');
    const roleLabel = isCeo(userId) ? 'CEO' : [...staffRoles, ...(adminAny ? ['Server-Admin'] : [])].join(', ') || '—';
    res.json({
      user: session.user,
      isBotOwner: isBotOwner(userId),
      isCeo: isCeo(userId),
      canStaff: hasStaffPermission(session),
      staffRoles,
      roleLabel,
      permissionList: PERMISSIONS,
      inviteUrl: inviteUrl(),
      guilds,
    });
  });

  app.get('/api/guilds/:id', requireApi, resolveGuild, (req, res) => {
    res.json(guildPayload(client, req.guild, req.access.perms));
  });

  // Eigenes Branding (Logo/GIF) fuer Premium-Server
  const rawImage = express.raw({ type: ['image/png', 'image/jpeg', 'image/webp', 'image/gif'], limit: '8mb' });
  app.get('/api/guilds/:id/branding/:kind', requireApi, resolveGuild, (req, res) => {
    const kind = req.params.kind;
    if (!['logo', 'gif'].includes(kind)) return res.status(404).json({ error: 'Nicht gefunden.' });
    if (!req.access.perms.has('branding')) return res.status(403).json({ error: 'Keine Berechtigung für das Branding.' });
    if (!branding.isBrandingActive(req.guild.id)) return res.status(404).json({ error: 'Eigenes Branding ist nur mit Premium verfügbar.' });
    const file = branding.fileInfo(req.guild.id, kind);
    if (!file) return res.status(404).json({ error: 'Datei nicht gefunden.' });
    const mime = { png: 'image/png', jpg: 'image/jpeg', webp: 'image/webp', gif: 'image/gif' }[file.ext] || 'application/octet-stream';
    res.set('Cache-Control', 'no-store');
    res.type(mime).sendFile(file.path);
  });

  app.post('/api/guilds/:id/branding/:kind', requireApi, resolveGuild, rawImage, (req, res, next) => {
    try {
      const kind = req.params.kind;
      if (!['logo', 'gif'].includes(kind)) throw new HttpError(400, 'Unbekannter Branding-Typ.');
      if (!req.access.perms.has('branding')) throw new HttpError(403, 'Keine Berechtigung für das Branding.');
      if (!branding.isBrandingActive(req.guild.id)) throw new HttpError(403, 'Eigenes Branding ist eine Premium-Funktion. Aktiviere zuerst Premium für diesen Server.');
      try {
        branding.saveBranding(req.guild.id, kind, req.body);
      } catch (err) {
        throw new HttpError(400, err.message || 'Upload fehlgeschlagen.');
      }
      res.json({
        ok: true,
        message: kind === 'logo' ? 'Logo wurde gespeichert.' : 'GIF wurde gespeichert.',
        branding: branding.summary(req.guild.id),
      });
    } catch (err) {
      next(err);
    }
  });

  app.delete('/api/guilds/:id/branding/:kind', requireApi, resolveGuild, (req, res, next) => {
    try {
      const kind = req.params.kind;
      if (!['logo', 'gif'].includes(kind)) throw new HttpError(400, 'Unbekannter Branding-Typ.');
      if (!req.access.perms.has('branding')) throw new HttpError(403, 'Keine Berechtigung für das Branding.');
      branding.deleteBranding(req.guild.id, kind);
      res.json({
        ok: true,
        message: kind === 'logo' ? 'Logo wurde entfernt.' : 'GIF wurde entfernt.',
        branding: branding.summary(req.guild.id),
      });
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/guilds/:id/settings/:section', requireApi, resolveGuild, async (req, res, next) => {
    try {
      if (!SETTINGS_SECTIONS.has(req.params.section) || !req.access.perms.has(req.params.section)) {
        return res.status(403).json({ error: 'Keine Berechtigung für diesen Bereich.' });
      }
      const g = store.getGuild(req.guild.id);
      const snapshot = JSON.stringify(g[req.params.section] ?? null);
      let result;
      try {
        result = applySettings(g, req.params.section, req.body, req.guild);
      } catch (err) {
        // Bei Fehler nichts halb gespeichert lassen
        if (req.params.section !== 'verification') g[req.params.section] = JSON.parse(snapshot);
        throw err;
      }
      store.save();
      if (req.params.section === 'tickets' && g.tickets.panelChannelId) {
        await ticketMod.panel.refresh(client, req.guild, g).catch(() => {});
      }
      res.json({ ok: true, message: 'Gespeichert.', section: result });
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/guilds/:id/action', requireApi, resolveGuild, async (req, res, next) => {
    try {
      const body = req.body || {};
      const perm = actionPermission(body);
      if (!perm) return res.status(400).json({ error: 'Unbekannte Aktion.' });
      if (!req.access.perms.has(perm)) return res.status(403).json({ error: 'Keine Berechtigung für diese Aktion.' });
      const result = await handleAction(client, req.session, req.guild, body, req, { canPremium: req.access.perms.has('premium') });
      res.json(result);
    } catch (err) {
      next(err);
    }
  });

  app.get('/api/staff', requireApi, (req, res) => {
    if (!hasStaffPermission(req.session)) return res.status(403).json({ error: 'Keine Berechtigung für das Admin-Panel.' });
    const access = store.getAccess();
    res.json({ ceoId: CEO_USER_ID, permissionList: PERMISSIONS, roles: access.roles, users: access.users });
  });

  app.post('/api/staff/action', requireApi, async (req, res, next) => {
    try {
      const result = await handleStaffAction(req.session, req.body || {});
      res.json(result);
    } catch (err) {
      next(err);
    }
  });

  app.use('/api', (req, res) => res.status(404).json({ error: 'Nicht gefunden.' }));

  // eslint-disable-next-line no-unused-vars
  app.use((err, req, res, next) => {
    if (err && err.type === 'entity.parse.failed') return res.status(400).json({ error: 'Ungültige Anfrage.' });
    if (err && err.type === 'entity.too.large') return res.status(413).json({ error: 'Die Datei ist zu groß.' });
    if (err instanceof HttpError || (err && err.status === 400)) return res.status(err.status || 400).json({ error: err.message });
    console.error('[NexBot] Dashboard-Fehler:', err);
    res.status(500).json({ error: 'Interner Serverfehler.' });
  });

  return app;
}

function escapeHtml(str) {
  return String(str).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

/**
 * Host/Port fuer das Dashboard. Fuer Hosting (Railway, Render, ...) ist der
 * Standard 0.0.0.0 und der Port kommt aus PORT (oder DASHBOARD_PORT).
 */
function listenConfig() {
  const rawPort = process.env.PORT || process.env.DASHBOARD_PORT || 3000;
  const port = Number(rawPort);
  return {
    port: Number.isInteger(port) && port > 0 && port < 65536 ? port : 3000,
    host: process.env.DASHBOARD_HOST || '0.0.0.0',
  };
}

function startWebServer(client) {
  if (process.env.DASHBOARD_ENABLED === 'false') {
    console.log('[NexBot] Dashboard ist deaktiviert (DASHBOARD_ENABLED=false).');
    return null;
  }
  const { port, host } = listenConfig();
  const app = createApp(client);
  app.set('trust proxy', 1);
  const server = app.listen(port, host, () => {
    const base = (process.env.DASHBOARD_URL || `http://localhost:${port}`).replace(/\/+$/, '');
    console.log(`[NexBot] Webseite & Dashboard laufen auf http://${host}:${port} (${base})`);
    if (!clientId() || !clientSecret()) {
      console.log('[NexBot] Hinweis: Dashboard-Login benoetigt DISCORD_CLIENT_ID und DISCORD_CLIENT_SECRET in der .env.');
    }
    console.log(`[NexBot] Login-Redirect-URL fuer Discord (OAuth2 -> Redirects): ${dashboardUrl() ? base : base.replace(/^https?:\/\/localhost(?::\d+)?/, 'https://DEINE-ADRESSE')}/auth/callback`);
  });
  server.on('error', (err) => {
    console.error(`[NexBot] Dashboard konnte nicht starten (${host}:${port}): ${err.message}`);
  });
  return server;
}

module.exports = {
  createApp,
  startWebServer,
  applySettings,
  guildPayload,
  filterGuildPayload,
  handleAction,
  handleStaffAction,
  resolveGuildAccess,
  hasStaffPermission,
  PERMISSIONS,
  CEO_USER_ID,
  listenConfig,
  dashboardUrl,
  HttpError,
};
