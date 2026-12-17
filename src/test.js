/**
 * NexBot Mock-Test: prueft alle Module ohne Discord-Verbindung.
 * Ausfuehren mit: npm test
 *
 * Legt Test-Daten in einem temporaeren Ordner im System-Temp an (nicht im Projekt).
 */
const assert = require('node:assert');
const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');

const d = require('discord.js');
const { PermissionFlagsBits: P, ChannelType, ActivityType } = d;

const root = path.join(__dirname, '..');
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nexbot-test-'));
process.env.NEXBOT_DATA_DIR = dataDir;
process.env.BOT_OWNER_ID = '100000000000000000';
process.env.PREMIUM_GUILD_IDS = '';
process.env.TWITCH_CLIENT_ID = 'testid';
process.env.TWITCH_CLIENT_SECRET = 'testsecret';

const gifFile = path.join(root, 'assets', '__test_nexbot__.gif');
fs.writeFileSync(gifFile, Buffer.from('R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==', 'base64'));

const realSetTimeout = global.setTimeout;
global.setTimeout = (fn, _ms, ...args) => {
  try {
    const r = fn(...args);
    if (r && typeof r.catch === 'function') r.catch(() => {});
  } catch {}
  return 0;
};

const store = require('./lib/store');

// ---------------------------------------------------------------------------
// Mock-Helfer
// ---------------------------------------------------------------------------

class FC extends Map {
  filter(fn) {
    const out = new FC();
    for (const [k, v] of this) if (fn(v, k, this)) out.set(k, v);
    return out;
  }
  map(fn) {
    const out = [];
    for (const [k, v] of this) out.push(fn(v, k, this));
    return out;
  }
  some(fn) {
    for (const [k, v] of this) if (fn(v, k, this)) return true;
    return false;
  }
  find(fn) {
    for (const [k, v] of this) if (fn(v, k, this)) return v;
    return undefined;
  }
  reduce(fn, init) {
    let acc = init;
    for (const [k, v] of this) acc = fn(acc, v, k, this);
    return acc;
  }
  last() {
    const a = [...this.values()];
    return a[a.length - 1];
  }
  first() {
    return this.values().next().value;
  }
}

function perms(bits = []) {
  return { has: (bit) => bits.includes(bit) || bits.includes(P.Administrator) };
}

function hasGif(payload) {
  return !!(payload && Array.isArray(payload.files) && payload.files.some((f) => String(f.name || '').toLowerCase().endsWith('.gif')));
}

const channelSends = [];
const dms = [];
const users = new Map();

function makeUser(id, username, opts = {}) {
  const u = {
    id,
    username,
    tag: `${username}#0001`,
    bot: !!opts.bot,
    globalName: username,
    createdTimestamp: opts.createdTimestamp ?? Date.now() - 400 * 86400000,
    displayAvatarURL: () => 'https://example.test/avatar.png',
    send: async (p) => {
      dms.push({ to: id, payload: p });
      return makeMessage({ id: `dm${dms.length}`, content: typeof p === 'string' ? p : p.content || '' });
    },
  };
  users.set(id, u);
  return u;
}

let msgCounter = 0;
function makeMessage({ id, channel, guild, author, content = '', embeds = [], createdTimestamp = Date.now() }) {
  const msg = {
    id: id || `m${++msgCounter}`,
    channelId: channel ? channel.id : null,
    guild,
    author: author || makeUser('999999999999999999', 'System'),
    content,
    embeds,
    attachments: new FC(),
    createdTimestamp,
    url: `https://discord.test/${guild ? guild.id : 'x'}/${channel ? channel.id : 'x'}/${id || msgCounter}`,
    edits: [],
    edit: async (p) => {
      msg.edits.push(p);
      return msg;
    },
    delete: async () => {
      if (channel && channel._messages) channel._messages = channel._messages.filter((m) => m.id !== msg.id);
      msg.deleted = true;
      return msg;
    },
    react: async () => ({}),
  };
  return msg;
}

let chCounter = 0;
function makeTextChannel(guild, opts = {}) {
  const ch = {
    id: opts.id || `3000000000000000${String(++chCounter).padStart(2, '0')}`,
    name: opts.name || `channel-${chCounter}`,
    type: opts.type ?? ChannelType.GuildText,
    guild,
    parentId: opts.parentId ?? null,
    topic: opts.topic || null,
    _messages: [],
    edits: [],
    overwrites: [],
    renames: [],
    deletes: 0,
    isTextBased: () => true,
    isThread: () => false,
    permissionOverwrites: {
      cache: new FC(),
      edit: async (target, options, o) => {
        ch.overwrites.push({ target: target.id || target, options, reason: o && o.reason });
        return ch;
      },
      delete: async (target, reason) => {
        ch.overwrites.push({ target: target.id || target, del: true, reason });
        return ch;
      },
    },
    messages: {
      fetch: async (arg) => {
        if (typeof arg === 'string') return ch._messages.find((m) => m.id === arg) || null;
        const o = arg || {};
        const limit = o.limit ?? 50;
        if (limit > 100) {
          const err = new Error('Invalid Form Body: limit must be <= 100');
          err.code = 50035;
          throw err;
        }
        let list = [...ch._messages];
        if (o.before) {
          const idx = list.findIndex((m) => m.id === o.before);
          if (idx >= 0) list = list.slice(0, idx);
        }
        const slice = list.slice(-limit);
        return new FC(slice.map((m) => [m.id, m]));
      },
    },
    send: async (payload) => {
      if (ch.deleted) throw new Error('Unknown Channel');
      channelSends.push({ channel: ch, payload });
      const m = makeMessage({
        channel: ch,
        guild,
        author: guild.client.user,
        content: typeof payload === 'string' ? payload : payload.content || '',
        embeds: typeof payload === 'string' ? [] : payload.embeds || [],
      });
      ch._messages.push(m);
      return m;
    },
    bulkDelete: async (arr) => {
      const ids = new Set([...arr.values()].map((m) => m.id));
      const deleted = new FC();
      ch._messages = ch._messages.filter((m) => {
        if (ids.has(m.id)) {
          deleted.set(m.id, m);
          return false;
        }
        return true;
      });
      return deleted;
    },
    setName: async (n) => {
      ch.name = n;
      ch.renames.push(n);
      return ch;
    },
    setRateLimitPerUser: async (s) => {
      ch.slowmode = s;
      return ch;
    },
    delete: async () => {
      ch.deletes++;
      ch.deleted = true;
      guild.channels.cache.delete(ch.id);
      return ch;
    },
    permissionsFor: () => perms([P.Administrator]),
  };
  return ch;
}

function makeVoiceChannel(guild, opts = {}) {
  const ch = {
    id: opts.id || `4000000000000000${String(++chCounter).padStart(2, '0')}`,
    name: opts.name || `voice-${chCounter}`,
    type: ChannelType.GuildVoice,
    guild,
    parentId: opts.parentId ?? null,
    members: new FC(),
    overwrites: [],
    deletes: 0,
    isTextBased: () => false,
    isThread: () => false,
    permissionOverwrites: {
      cache: new FC(),
      edit: async () => ch,
      delete: async () => ch,
    },
    setName: async (n) => {
      ch.name = n;
      return ch;
    },
    delete: async () => {
      ch.deletes++;
      ch.deleted = true;
      guild.channels.cache.delete(ch.id);
      return ch;
    },
  };
  return ch;
}

function makeRole(guild, id, name, position) {
  return { id, name, position, managed: false, guild, toString: () => `<@&${id}>` };
}

function makeMember(guild, user, { roleIds = [], admin = false } = {}) {
  const actions = [];
  const member = {
    id: user.id,
    user,
    guild,
    displayName: user.username,
    joinedTimestamp: Date.now() - 100 * 86400000,
    actions,
    nickname: null,
    timeoutMs: null,
    roles: {
      cache: new FC(),
      add: async (role) => {
        member.roles.cache.set(role.id, role);
        actions.push(['role+', role.id]);
        return member;
      },
      remove: async (role) => {
        member.roles.cache.delete(role.id);
        actions.push(['role-', role.id]);
        return member;
      },
    },
    permissions: perms(admin ? [P.Administrator] : []),
    permissionsIn: () => perms([P.Administrator]),
    bannable: true,
    kickable: true,
    moderatable: true,
    ban: async (o) => {
      actions.push(['ban', o]);
      return member;
    },
    kick: async (reason) => {
      actions.push(['kick', reason]);
      return member;
    },
    timeout: async (ms, reason) => {
      member.timeoutMs = ms;
      actions.push(['timeout', ms, reason]);
      return member;
    },
    isCommunicationDisabled: () => member.timeoutMs != null,
    setNickname: async (name) => {
      member.nickname = name;
      actions.push(['nick', name]);
      return member;
    },
    voice: {
      channelId: null,
      setChannel: async (ch) => {
        member.voice.channelId = ch ? ch.id : null;
        if (ch && ch.members) ch.members.set(member.id, member);
        actions.push(['voice', ch ? ch.id : null]);
        return member;
      },
    },
    send: user.send,
  };
  Object.defineProperty(member.roles, 'highest', {
    get: () => {
      const rs = [...member.roles.cache.values()].sort((a, b) => b.position - a.position);
      return rs[0] || { position: 0, id: '0' };
    },
  });
  member.roles.cache.set(guild.roles.everyone.id, guild.roles.everyone);
  for (const rid of roleIds) {
    const r = guild.roles.cache.get(rid);
    if (r) member.roles.cache.set(r.id, r);
  }
  return member;
}

// ---------------------------------------------------------------------------
// Guild & Client
// ---------------------------------------------------------------------------

const GUILD_ID = '200000000000000001';
const OWNER = '100000000000000000';
const ADMIN = '100000000000000002';
const MEMBER = '100000000000000003';
const MEMBER2 = '100000000000000004';
const TEAM = '100000000000000005';
const VICTIM = '100000000000000006';
const BOT = '100000000000000007';
const MEMBER3 = '100000000000000008';
const SUPPORT = '100000000000000009';

const client = {
  user: makeUser(BOT, 'NexBot', { bot: true }),
  users: { fetch: async (id) => users.get(id) || makeUser(id, `User${id}`) },
  guilds: { cache: new FC(), fetch: async (id) => client.guilds.cache.get(id) || null },
  ws: { ping: 42 },
  destroy: () => {},
};

const guild = {
  id: GUILD_ID,
  name: 'Testserver',
  ownerId: OWNER,
  client,
  createdTimestamp: Date.now() - 500 * 86400000,
  joinedTimestamp: Date.now() - 400 * 86400000,
  memberCount: 12,
  premiumSubscriptionCount: 2,
  premiumTier: 1,
  iconURL: () => null,
  channels: { cache: new FC(), create: null, fetch: async (id) => guild.channels.cache.get(id) || null },
  roles: { cache: new FC(), everyone: null },
  members: { cache: new FC(), me: null, fetch: null, unban: null, ban: null },
  bans: { map: new Map(), fetch: async (id) => guild.bans.map.get(id) || null },
  actions: [],
  fetchOwner: async () => guild.members.cache.get(OWNER),
  fetch: async () => guild,
};
guild.roles.everyone = makeRole(guild, GUILD_ID, '@everyone', 0);
guild.roles.cache.set(GUILD_ID, guild.roles.everyone);

guild.members.fetch = async (id) => guild.members.cache.get(id) || null;
guild.members.ban = async (id, opts) => {
  guild.bans.map.set(id, { user: users.get(id) || makeUser(id, `User${id}`), reason: opts && opts.reason });
  guild.actions.push(['ban', id, opts]);
  return {};
};
guild.members.unban = async (id, reason) => {
  guild.bans.map.delete(id);
  guild.actions.push(['unban', id, reason]);
};
guild.channels.create = async (opts) => {
  let ch;
  if (opts.type === ChannelType.GuildVoice) {
    ch = makeVoiceChannel(guild, { name: opts.name, parentId: opts.parent ?? null });
  } else {
    ch = makeTextChannel(guild, { name: opts.name, type: opts.type ?? ChannelType.GuildText, parentId: opts.parent ?? null, topic: opts.topic });
  }
  ch.overwrites.push({ created: opts.permissionOverwrites || null });
  guild.channels.cache.set(ch.id, ch);
  guild.actions.push(['channelCreate', ch.id, opts.name, opts.type]);
  return ch;
};
client.guilds.cache.set(GUILD_ID, guild);

function addRole(id, name, position) {
  const r = makeRole(guild, id, name, position);
  guild.roles.cache.set(id, r);
  return r;
}

const adminRole = addRole('500000000000000001', 'Admin', 90);
const botRole = addRole('500000000000000002', 'Bot', 100);
const supportRole = addRole('500000000000000010', 'Support', 10);
const teamRole = addRole('500000000000000011', 'Team', 15);
const verifyRole = addRole('500000000000000012', 'Verifiziert', 5);
const autoRole = addRole('500000000000000013', 'Mitglied', 4);
const registerRole = addRole('500000000000000014', 'Registriert', 4);
const rewardRole = addRole('500000000000000015', 'NexBot-Fan', 4);
const pingRole = addRole('500000000000000016', 'Benachrichtigungen', 4);
const roleA = addRole('500000000000000017', 'Rolle A', 6);
const roleB = addRole('500000000000000018', 'Rolle B', 6);

const ownerUser = makeUser(OWNER, 'Owner');
const adminUser = makeUser(ADMIN, 'Admin');
const memberUser = makeUser(MEMBER, 'Member');
const member2User = makeUser(MEMBER2, 'MemberTwo');
const teamUser = makeUser(TEAM, 'Teamler');
const victimUser = makeUser(VICTIM, 'Victim');
const member3User = makeUser(MEMBER3, 'MemberThree');
const supportUser = makeUser(SUPPORT, 'Supporter');

const ownerMember = makeMember(guild, ownerUser, { admin: true, roleIds: [adminRole.id] });
const adminMember = makeMember(guild, adminUser, { admin: true, roleIds: [adminRole.id] });
const member1 = makeMember(guild, memberUser);
const member2 = makeMember(guild, member2User, { roleIds: [supportRole.id] });
const teamMember = makeMember(guild, teamUser, { roleIds: [teamRole.id] });
const victimMember = makeMember(guild, victimUser);
const member3 = makeMember(guild, member3User);
const supportMember = makeMember(guild, supportUser, { roleIds: [supportRole.id] });
const botMember = makeMember(guild, client.user, { admin: true, roleIds: [botRole.id, adminRole.id] });

for (const m of [ownerMember, adminMember, member1, member2, teamMember, victimMember, member3, supportMember, botMember]) {
  guild.members.cache.set(m.id, m);
}
guild.members.me = botMember;

// ---------------------------------------------------------------------------
// Interactions & Module
// ---------------------------------------------------------------------------

const MODULE_FILES = [
  'general',
  'moderation',
  'tickets',
  'protection',
  'welcome',
  'logging',
  'suggestions',
  'giveaways',
  'serverstats',
  'privatevoice',
  'rewards',
  'news',
  'register',
  'social',
  'support',
  'team',
  'premium',
];
const modules = {};
for (const name of MODULE_FILES) modules[name] = require(`./commands/${name}`);

function findCommand(name) {
  for (const m of Object.values(modules)) for (const c of m.commands || []) if (c.data.name === name) return c;
  throw new Error(`Command fehlt: ${name}`);
}

let ic = 0;
function makeInteraction({ member, commandName, sub, group, options = {}, channel }) {
  const ch = channel || guild.channels.cache.values().next().value;
  const it = {
    id: `i${++ic}`,
    guild,
    member,
    user: member.user,
    channel: ch,
    client,
    commandName,
    memberPermissions: member.permissions,
    inGuild: () => true,
    isRepliable: () => true,
    deferred: false,
    replied: false,
    createdTimestamp: Date.now(),
    __replies: [],
    __edits: [],
    __updates: [],
    options: {
      getSubcommand: () => sub,
      getSubcommandGroup: () => group || null,
      getString: (k) => options[k] ?? null,
      getInteger: (k) => options[k] ?? null,
      getBoolean: (k) => options[k] ?? null,
      getUser: (k) => options[k] ?? null,
      getChannel: (k) => options[k] ?? null,
      getRole: (k) => options[k] ?? null,
    },
    reply: async (p) => {
      it.replied = true;
      it.__replies.push(p);
      return makeMessage({ channel: ch, guild, author: client.user, content: typeof p === 'string' ? p : p.content || '' });
    },
    deferReply: async (o) => {
      it.deferred = true;
      it.__deferOpts = o;
    },
    editReply: async (p) => {
      it.__edits.push(p);
      return makeMessage({ channel: ch, guild, author: client.user });
    },
    followUp: async (p) => {
      it.__replies.push(p);
      return makeMessage({ channel: ch, guild, author: client.user });
    },
  };
  return it;
}

async function runCmd(name, { member, sub, group, options, channel }) {
  const cmd = findCommand(name);
  const it = makeInteraction({ member, sub, group, options, channel, commandName: name });
  await cmd.execute(it, client);
  return it;
}

function makeComponentInteraction({ member, customId, channel, values = [], message, fields }) {
  const it = makeInteraction({ member, channel: message?.channel || channel, commandName: '' });
  it.customId = customId;
  it.values = values;
  it.message = message || null;
  it.update = async (p) => {
    it.__updates.push(p);
    it.replied = true;
  };
  it.deferUpdate = async () => {
    it.deferred = true;
  };
  it.showModal = async (m) => {
    it.shownModal = m;
  };
  it.fields = { getTextInputValue: (k) => (fields && fields[k] !== undefined ? fields[k] : '') };
  return it;
}

function findComponent(customId) {
  for (const m of Object.values(modules)) {
    for (const c of m.components || []) {
      if (c.customId ? c.customId === customId : customId.startsWith(c.prefix)) return c.handle;
    }
  }
  throw new Error(`Component-Handler fehlt: ${customId}`);
}

function findModal(customId) {
  for (const m of Object.values(modules)) {
    for (const c of m.modals || []) {
      if (c.customId ? c.customId === customId : customId.startsWith(c.prefix)) return c.handle;
    }
  }
  throw new Error(`Modal-Handler fehlt: ${customId}`);
}

async function runEvent(eventName, ...args) {
  for (const m of Object.values(modules)) {
    const fn = m.events && m.events[eventName];
    if (typeof fn === 'function') await fn(...args, client);
  }
}

async function runComponent(customId, opts) {
  const it = makeComponentInteraction({ ...opts, customId });
  await findComponent(customId)(it, client);
  return it;
}

async function runModal(customId, opts) {
  const it = makeComponentInteraction({ ...opts, customId });
  await findModal(customId)(it, client);
  return it;
}

function assertReplyGif(it, label) {
  const list = [...it.__replies, ...it.__edits];
  assert.ok(list.length > 0, `Keine Antwort bei ${label}`);
  assert.ok(list.some(hasGif), `GIF fehlt in Antwort bei ${label}`);
}

function ok(label) {
  console.log(`  ✓ ${label}`);
}

// ---------------------------------------------------------------------------
// Tests pro Modul
// ---------------------------------------------------------------------------

async function main() {
  // Gemeinsame Kanaele
  const general = makeTextChannel(guild, { name: 'general' });
  const logsChannel = makeTextChannel(guild, { name: 'logs' });
  const modChannel = makeTextChannel(guild, { name: 'mod' });
  const ticketPanelChannel = makeTextChannel(guild, { name: 'ticket-panel' });
  const ticketCategory = { id: '600000000000000001', name: 'Tickets', type: ChannelType.GuildCategory, guild };
  const verifyChannel = makeTextChannel(guild, { name: 'verify' });
  const honeyChannel = makeTextChannel(guild, { name: 'honeypot' });
  const welcomeChannel = makeTextChannel(guild, { name: 'welcome' });
  const leaveChannel = makeTextChannel(guild, { name: 'leave' });
  const suggestChannel = makeTextChannel(guild, { name: 'suggestions' });
  const giveawayChannel = makeTextChannel(guild, { name: 'giveaways' });
  const socialChannel = makeTextChannel(guild, { name: 'social' });
  const newsChannel = makeTextChannel(guild, { name: 'news' });
  const registerChannel = makeTextChannel(guild, { name: 'register' });
  const teamPanelChannel = makeTextChannel(guild, { name: 'team-panel' });
  const teamReviewChannel = makeTextChannel(guild, { name: 'team-review' });
  const statsCategory = { id: '600000000000000002', name: 'Statistik', type: ChannelType.GuildCategory, guild };
  const waitingVoice = makeVoiceChannel(guild, { name: 'Support Warteraum', parentId: null });
  const pvHub = makeVoiceChannel(guild, { name: 'Raum erstellen' });

  for (const c of [
    general,
    logsChannel,
    modChannel,
    ticketPanelChannel,
    verifyChannel,
    honeyChannel,
    welcomeChannel,
    leaveChannel,
    suggestChannel,
    giveawayChannel,
    socialChannel,
    newsChannel,
    registerChannel,
    teamPanelChannel,
    teamReviewChannel,
  ]) {
    guild.channels.cache.set(c.id, c);
  }
  guild.channels.cache.set(waitingVoice.id, waitingVoice);
  guild.channels.cache.set(pvHub.id, pvHub);
  guild.systemChannel = general;
  const g = store.getGuild(GUILD_ID);

  // ---------------- general ----------------
  console.log('general');
  let it = await runCmd('help', { member: member1 });
  assertReplyGif(it, '/help');
  it = await runCmd('ping', { member: member1 });
  assertReplyGif(it, '/ping');
  it = await runCmd('say', { member: adminMember, options: { text: 'Hallo von NexBot', kanal: general } });
  assertReplyGif(it, '/say');
  assert.ok(hasGif(channelSends[channelSends.length - 1].payload), '/say Nachricht hat GIF');
  it = await runCmd('embed', { member: adminMember, options: { titel: 'Titel', beschreibung: 'Text', kanal: general, farbe: '#FF0000', bild: 'https://example.test/b.png' } });
  assertReplyGif(it, '/embed');
  it = await runCmd('poll', { member: member1, channel: general, options: { frage: 'Frage?', option1: 'Ja', option2: 'Nein' } });
  assertReplyGif(it, '/poll');
  it = await runCmd('serverinfo', { member: member1 });
  assertReplyGif(it, '/serverinfo');
  it = await runCmd('userinfo', { member: member1, options: { mitglied: memberUser } });
  assertReplyGif(it, '/userinfo');
  it = await runCmd('avatar', { member: member1, options: { mitglied: memberUser } });
  assertReplyGif(it, '/avatar');
  ok('8 Befehle');

  // ---------------- logging (zuerst, damit alle Module Logs senden) ----------------
  console.log('logging');
  it = await runCmd('logging', { member: adminMember, sub: 'setup', options: { kanal: logsChannel } });
  assertReplyGif(it, '/logging setup');
  assert.strictEqual(g.logging.channelId, logsChannel.id);
  it = await runCmd('logging', { member: adminMember, sub: 'setup', options: { kanal: logsChannel } });
  ok('/logging setup');

  // ---------------- moderation ----------------
  console.log('moderation');
  it = await runCmd('warn', { member: adminMember, options: { mitglied: victimUser, grund: 'Regel 1' } });
  assertReplyGif(it, '/warn 1');
  await runCmd('warn', { member: adminMember, options: { mitglied: victimUser, grund: 'Regel 2' } });
  it = await runCmd('warn', { member: adminMember, options: { mitglied: victimUser, grund: 'Regel 3' } });
  assertReplyGif(it, '/warn 3');
  assert.ok(victimMember.actions.some((a) => a[0] === 'timeout'), 'Warnstufe 3 loest Timeout aus');
  const warns = g.moderation.cases.filter((c) => c.type === 'warn' && c.userId === VICTIM);
  assert.strictEqual(warns.length, 3);
  it = await runCmd('warnings', { member: adminMember, options: { mitglied: victimUser } });
  assertReplyGif(it, '/warnings');
  it = await runCmd('delwarn', { member: adminMember, options: { mitglied: victimUser, warn_id: warns[0].id } });
  assertReplyGif(it, '/delwarn');
  it = await runCmd('modlogs', { member: adminMember, options: { mitglied: victimUser } });
  assertReplyGif(it, '/modlogs');
  it = await runCmd('mute', { member: adminMember, options: { mitglied: victimUser, dauer: '10m', grund: 'Test' } });
  assertReplyGif(it, '/mute');
  it = await runCmd('unmute', { member: adminMember, options: { mitglied: victimUser, grund: 'Test' } });
  assertReplyGif(it, '/unmute');
  it = await runCmd('kick', { member: adminMember, options: { mitglied: victimUser, grund: 'Test' } });
  assertReplyGif(it, '/kick');
  assert.ok(victimMember.actions.some((a) => a[0] === 'kick'));
  it = await runCmd('ban', { member: adminMember, options: { mitglied: victimUser, grund: 'Test', dauer: '1h', nachrichten_loeschen: 1 } });
  assertReplyGif(it, '/ban');
  assert.strictEqual(g.moderation.tempBans.length, 1);
  it = await runCmd('unban', { member: adminMember, options: { user_id: VICTIM, grund: 'Test' } });
  assertReplyGif(it, '/unban');
  it = await runCmd('softban', { member: adminMember, options: { mitglied: victimUser, grund: 'Test' } });
  assertReplyGif(it, '/softban');

  for (let i = 0; i < 6; i++) {
    modChannel._messages.push(makeMessage({ channel: modChannel, guild, author: member1.user, content: `Nachricht ${i}` }));
  }
  it = await runCmd('clear', { member: adminMember, channel: modChannel, options: { anzahl: 5 } });
  assertReplyGif(it, '/clear');
  assert.strictEqual(modChannel._messages.length, 1);
  it = await runCmd('slowmode', { member: adminMember, options: { sekunden: 10, kanal: modChannel } });
  assertReplyGif(it, '/slowmode');
  it = await runCmd('lock', { member: adminMember, options: { kanal: modChannel, grund: 'Test' } });
  assertReplyGif(it, '/lock');
  assert.ok(modChannel.overwrites.some((o) => o.options && o.options.SendMessages === false));
  it = await runCmd('unlock', { member: adminMember, options: { kanal: modChannel } });
  assertReplyGif(it, '/unlock');
  it = await runCmd('nickname', { member: adminMember, options: { mitglied: memberUser, name: 'Neuer Name' } });
  assertReplyGif(it, '/nickname');
  assert.strictEqual(member1.nickname, 'Neuer Name');
  it = await runCmd('role', { member: adminMember, options: { aktion: 'add', mitglied: memberUser, rolle: roleA } });
  assertReplyGif(it, '/role add');
  assert.ok(member1.roles.cache.has(roleA.id));
  it = await runCmd('role', { member: adminMember, options: { aktion: 'remove', mitglied: memberUser, rolle: roleA } });
  assertReplyGif(it, '/role remove');
  assert.ok(!member1.roles.cache.has(roleA.id));
  ok('16 Befehle, Warnstufen und Faelle');

  // Logging-Events ausloesen
  await runEvent('messageDelete', makeMessage({ channel: general, guild, author: memberUser, content: 'Geloeschte Nachricht' }), client);
  await runEvent(
    'messageUpdate',
    makeMessage({ channel: general, guild, author: memberUser, content: 'Alt' }),
    makeMessage({ channel: general, guild, author: memberUser, content: 'Neu' }),
    client,
  );
  await runEvent('channelCreate', general, client);
  await runEvent('channelDelete', { guild, name: 'weg', type: ChannelType.GuildText, id: 'x1' }, client);
  await runEvent('roleCreate', { guild, name: 'Neue Rolle', id: 'r1' }, client);
  await runEvent('roleDelete', { guild, name: 'Alte Rolle', id: 'r2' }, client);
  await runEvent('voiceStateUpdate', { channelId: null, guild, member: member1 }, { channelId: pvHub.id, guild, member: member1 }, client);
  assert.ok(logsChannel._messages.length >= 6, 'Log-Nachrichten gesendet');
  ok('Logging-Events');

  // ---------------- suggestions ----------------
  console.log('suggestions');
  it = await runCmd('suggestions', { member: adminMember, options: { kanal: suggestChannel } });
  assertReplyGif(it, '/suggestions');
  it = await runCmd('suggest', { member: member1, options: { vorschlag: 'Mehr Events' } });
  assertReplyGif(it, '/suggest');
  assert.ok(suggestChannel._messages.length === 1);
  assert.ok(hasGif(channelSends.find((s) => s.channel === suggestChannel).payload));
  ok('/suggestions + /suggest');

  // ---------------- giveaways ----------------
  console.log('giveaways');
  it = await runCmd('giveaway', {
    member: adminMember,
    sub: 'start',
    options: { kanal: giveawayChannel, preis: 'Nitro', dauer: '1h', gewinner: 1, titel: 'Eigenes Design' },
  });
  assertReplyGif(it, 'Giveaway-Design ohne Premium');
  assert.strictEqual(Object.keys(g.giveaways.items).length, 0, 'Design ohne Premium abgelehnt');

  it = await runCmd('giveaway', { member: adminMember, sub: 'start', options: { kanal: giveawayChannel, preis: 'Nitro', dauer: '1h', gewinner: 1 } });
  assertReplyGif(it, '/giveaway start');
  const gwMsg = giveawayChannel._messages[giveawayChannel._messages.length - 1];
  assert.ok(hasGif(channelSends[channelSends.length - 1].payload), 'Giveaway-Nachricht hat GIF');
  const gwItem = g.giveaways.items[gwMsg.id];
  assert.ok(gwItem && !gwItem.ended);

  it = await runComponent(`giveaway:join:${gwMsg.id}`, { member: member1, channel: giveawayChannel, message: gwMsg });
  assertReplyGif(it, 'Giveaway beitreten');
  assert.strictEqual(gwItem.entries.length, 1);
  it = await runComponent(`giveaway:join:${gwMsg.id}`, { member: member1, channel: giveawayChannel, message: gwMsg });
  assertReplyGif(it, 'Giveaway verlassen');
  assert.strictEqual(gwItem.entries.length, 0);
  it = await runComponent(`giveaway:join:${gwMsg.id}`, { member: member1, channel: giveawayChannel, message: gwMsg });
  assert.strictEqual(gwItem.entries.length, 1);

  it = await runCmd('giveaway', { member: adminMember, sub: 'end', options: { nachricht_id: gwMsg.id } });
  assertReplyGif(it, '/giveaway end');
  assert.ok(gwItem.ended);
  assert.deepStrictEqual(gwItem.winners, [MEMBER]);
  const endMsg = giveawayChannel._messages[giveawayChannel._messages.length - 1];
  assert.ok(endMsg.content.includes('<@' + MEMBER + '>') && hasGif(channelSends[channelSends.length - 1].payload));
  it = await runCmd('giveaway', { member: adminMember, sub: 'reroll', options: { nachricht_id: gwMsg.id } });
  assertReplyGif(it, '/giveaway reroll');
  ok('start, Button, end, reroll, Premium-Sperre');

  // ---------------- support ----------------
  console.log('support');
  it = await runCmd('support', { member: adminMember, sub: 'setup', options: { warte_kanal: waitingVoice, team_rolle: supportRole } });
  assertReplyGif(it, '/support setup');
  assert.strictEqual(g.support.waitingChannelId, waitingVoice.id);

  // member2 betritt den Warteraum
  member2.voice.channelId = waitingVoice.id;
  await runEvent(
    'voiceStateUpdate',
    { channelId: null, guild, member: member2 },
    { channelId: waitingVoice.id, guild, member: member2 },
    client,
  );
  const caseIds = Object.keys(g.support.cases);
  assert.strictEqual(caseIds.length, 1, 'Support-Case geoeffnet');
  const caseCh = guild.channels.cache.get(caseIds[0]);
  assert.ok(caseCh && hasGif(channelSends.find((s) => s.channel === caseCh).payload), 'Case-Nachricht hat GIF');
  assert.ok(dms.some((dm) => dm.to === MEMBER2 && hasGif(dm.payload)), 'DM an Mitglied mit GIF');

  it = await runCmd('support', { member: supportMember, sub: 'cases' });
  assertReplyGif(it, '/support cases');
  it = await runComponent('support:claim', { member: supportMember, channel: caseCh });
  assertReplyGif(it, 'support:claim');
  assert.strictEqual(g.support.cases[caseCh.id].claimedBy, SUPPORT);
  assert.ok(g.support.cases[caseCh.id].voiceChannelId, 'Sprach-Support-Raum erstellt');
  assert.ok(member2.actions.some((a) => a[0] === 'voice' && a[1] === g.support.cases[caseCh.id].voiceChannelId));

  it = await runCmd('support', { member: supportMember, sub: 'close', channel: caseCh, options: { grund: 'geloest' } });
  assertReplyGif(it, '/support close');
  assert.strictEqual(Object.keys(g.support.cases).length, 0);
  assert.ok(caseCh.deleted, 'Case-Kanal geloescht');

  // Zweiter Fall: verlassen ohne Uebernahme -> Abbruch
  await runEvent(
    'voiceStateUpdate',
    { channelId: null, guild, member: member3 },
    { channelId: waitingVoice.id, guild, member: member3 },
    client,
  );
  const case2Id = Object.keys(g.support.cases)[0];
  assert.ok(case2Id, 'Zweiter Case geoeffnet');
  await runEvent(
    'voiceStateUpdate',
    { channelId: waitingVoice.id, guild, member: member3 },
    { channelId: general.id, guild, member: member3 },
    client,
  );
  assert.strictEqual(Object.keys(g.support.cases).length, 0, 'Case bei Verlassen abgebrochen');
  assert.ok(guild.channels.cache.get(case2Id)?.deleted || !guild.channels.cache.get(case2Id));
  it = await runCmd('support', { member: adminMember, sub: 'disable' });
  assertReplyGif(it, '/support disable');
  ok('Warteraum, Case, Claim mit Sprachraum, Close, Abbruch');

  // ---------------- team ----------------
  console.log('team');
  it = await runCmd('team', {
    member: adminMember,
    sub: 'application-setup',
    options: { panel_channel: teamPanelChannel, review_channel: teamReviewChannel, rolle: teamRole, frage1: 'Frage eins?' },
  });
  assertReplyGif(it, '/team application-setup');
  assert.strictEqual(g.team.roleId, teamRole.id);
  assert.strictEqual(g.team.application.questions[0], 'Frage eins?');
  assert.ok(hasGif(channelSends.find((s) => s.channel === teamPanelChannel).payload));

  it = await runComponent('team:apply', { member: member1, channel: teamPanelChannel });
  assert.ok(it.shownModal, 'Bewerbungs-Modal geoeffnet');
  assert.strictEqual(it.shownModal.components.length, 5);

  it = await runModal('team:apply-modal', {
    member: member1,
    channel: teamPanelChannel,
    fields: { team_apply_q0: 'Max, 20', team_apply_q1: 'Weil', team_apply_q2: '10h', team_apply_q3: 'Keine', team_apply_q4: 'Motivation' },
  });
  assertReplyGif(it, 'Bewerbung absenden');
  const app1 = g.team.applications[0];
  assert.ok(app1 && app1.status === 'open');
  assert.ok(hasGif(channelSends.find((s) => s.channel === teamReviewChannel).payload), 'Bewertungs-Nachricht hat GIF');

  it = await runComponent(`team:accept:${app1.id}`, { member: teamMember, channel: teamReviewChannel });
  const listAccept = [...it.__replies, ...it.__updates, ...it.__edits];
  assert.ok(listAccept.some(hasGif), 'GIF bei team:accept');
  assert.strictEqual(app1.status, 'accepted');
  assert.ok(member1.roles.cache.has(teamRole.id), 'Team-Rolle vergeben');
  assert.ok(dms.some((dm) => dm.to === MEMBER && hasGif(dm.payload)), 'Annahme-DM mit GIF');

  await runModal('team:apply-modal', {
    member: member2,
    channel: teamPanelChannel,
    fields: { team_apply_q0: 'Erika', team_apply_q1: 'Weil', team_apply_q2: '5h', team_apply_q3: 'Etwas', team_apply_q4: 'Teamgeist' },
  });
  const app2 = g.team.applications[1];
  it = await runComponent(`team:reject:${app2.id}`, { member: teamMember, channel: teamReviewChannel });
  assert.ok(it.shownModal && it.shownModal.data.custom_id === `team:reject-modal:${app2.id}`);
  it = await runModal(`team:reject-modal:${app2.id}`, { member: teamMember, channel: teamReviewChannel, fields: { reason: 'Kein Interesse' } });
  assertReplyGif(it, 'Bewerbung ablehnen');
  assert.strictEqual(app2.status, 'rejected');
  assert.strictEqual(app2.reason, 'Kein Interesse');

  it = await runCmd('team', { member: teamMember, sub: 'application-list' });
  assertReplyGif(it, '/team application-list');
  it = await runCmd('team', { member: teamMember, sub: 'warn', options: { mitglied: memberUser, grund: 'Zu spaet' } });
  assertReplyGif(it, '/team warn');
  assert.strictEqual(g.team.warnings.length, 1);
  assert.ok(dms.some((dm) => dm.to === MEMBER && hasGif(dm.payload)), 'Team-Verwarnung per DM mit GIF');
  it = await runCmd('team', { member: teamMember, sub: 'warnings', options: { mitglied: memberUser } });
  assertReplyGif(it, '/team warnings');
  it = await runCmd('team', { member: teamMember, sub: 'delwarn', options: { warn_id: g.team.warnings[0].id } });
  assertReplyGif(it, '/team delwarn');
  it = await runCmd('team', { member: teamMember, sub: 'stats', options: { mitglied: teamUser } });
  assertReplyGif(it, '/team stats');
  ok('Panel, Bewerbung, Annehmen, Ablehnen, Verwarnungen, Statistik');

  // ---------------- protection ----------------
  console.log('protection');
  it = await runCmd('verification', { member: adminMember, sub: 'setup', options: { kanal: verifyChannel, rolle: verifyRole } });
  assertReplyGif(it, '/verification setup');
  assert.ok(hasGif(channelSends.find((s) => s.channel === verifyChannel).payload));
  it = await runComponent('verify:click', { member: member1, channel: verifyChannel });
  assertReplyGif(it, 'verify:click');
  assert.ok(member1.roles.cache.has(verifyRole.id));

  it = await runCmd('protection', { member: adminMember, sub: 'lockdown', options: { grund: 'Test' } });
  assertReplyGif(it, '/protection lockdown');
  assert.ok(g.protection.lockdown);
  it = await runCmd('protection', { member: adminMember, sub: 'unlock' });
  assertReplyGif(it, '/protection unlock');
  assert.ok(!g.protection.lockdown);

  it = await runCmd('protection', { member: adminMember, sub: 'honeypot', options: { kanal: honeyChannel } });
  assertReplyGif(it, '/protection honeypot');
  const honeyMsg = makeMessage({ channel: honeyChannel, guild, author: member3User, content: 'Spam' });
  await runEvent('messageCreate', honeyMsg, client);
  assert.ok(honeyMsg.deleted, 'Honeypot-Nachricht geloescht');
  assert.ok(guild.bans.map.has(MEMBER3), 'Honeypot-Ban');

  it = await runCmd('protection', { member: adminMember, sub: 'raid', options: { aktiv: true, joins: 2, sekunden: 10, aktion: 'kick' } });
  assertReplyGif(it, '/protection raid');
  const raid1 = makeMember(guild, makeUser('700000000000000001', 'RaidOne'));
  const raid2 = makeMember(guild, makeUser('700000000000000002', 'RaidTwo'));
  await runEvent('guildMemberAdd', raid1, client);
  await runEvent('guildMemberAdd', raid2, client);
  assert.ok(raid2.actions.some((a) => a[0] === 'kick'), 'Raid-Mitglied gekickt');
  it = await runCmd('protection', { member: adminMember, sub: 'raid', options: { aktiv: false } });
  assertReplyGif(it, '/protection raid off');

  it = await runCmd('protection', {
    member: adminMember,
    sub: 'joingate',
    options: { aktiv: true, min_alter_tage: 7, bots_blocken: true, links_blocken: true },
  });
  assertReplyGif(it, '/protection joingate');
  const youngMember = makeMember(guild, makeUser('700000000000000003', 'Young', { createdTimestamp: Date.now() - 2 * 86400000 }));
  await runEvent('guildMemberAdd', youngMember, client);
  assert.ok(youngMember.actions.some((a) => a[0] === 'kick'), 'Junges Konto gekickt');
  const botJoin = makeMember(guild, makeUser('700000000000000004', 'SpamBot', { bot: true }));
  await runEvent('guildMemberAdd', botJoin, client);
  assert.ok(botJoin.actions.some((a) => a[0] === 'kick'), 'Bot gekickt');
  it = await runCmd('protection', { member: adminMember, sub: 'status' });
  assertReplyGif(it, '/protection status');
  await runCmd('protection', { member: adminMember, sub: 'joingate', options: { aktiv: false } });
  ok('Verifizierung, Lockdown, Honeypot, Raid, Join Gate, Status');

  // ---------------- welcome ----------------
  console.log('welcome');
  it = await runCmd('welcome', {
    member: adminMember,
    sub: 'setup',
    options: { kanal: welcomeChannel, verabschieden_kanal: leaveChannel, autorole: autoRole, titel: 'Willkommen {user}', text: 'Hi {user} auf {server} ({count})' },
  });
  assertReplyGif(it, '/welcome setup');
  it = await runCmd('welcome', { member: adminMember, sub: 'test' });
  assertReplyGif(it, '/welcome test');
  assert.ok(hasGif(channelSends[channelSends.length - 1].payload));
  const newbie = makeMember(guild, makeUser('700000000000000005', 'Newbie'));
  const beforeJoin = channelSends.length;
  await runEvent('guildMemberAdd', newbie, client);
  assert.ok(newbie.roles.cache.has(autoRole.id), 'Auto-Rolle vergeben');
  assert.ok(
    channelSends.slice(beforeJoin).some((s) => s.channel === welcomeChannel && hasGif(s.payload) && s.payload.embeds[0].data.title.includes('Willkommen')),
    'Willkommensnachricht mit GIF',
  );
  const beforeLeave = channelSends.length;
  await runEvent('guildMemberRemove', newbie, client);
  assert.ok(channelSends.slice(beforeLeave).some((s) => s.channel === leaveChannel && hasGif(s.payload)), 'Abschiedsnachricht mit GIF');
  it = await runCmd('welcome', { member: adminMember, sub: 'disable' });
  assertReplyGif(it, '/welcome disable');
  ok('Setup, Test, Join, Leave, Auto-Rolle');

  // ---------------- register ----------------
  console.log('register');
  it = await runCmd('register', { member: adminMember, sub: 'setup', options: { kanal: registerChannel, rolle: registerRole, text: 'Registriere dich' } });
  assertReplyGif(it, '/register setup');
  it = await runComponent('register:start', { member: member1, channel: registerChannel });
  assert.ok(it.shownModal && it.shownModal.data.custom_id === 'register:modal');
  it = await runModal('register:modal', { member: member1, channel: registerChannel, fields: { name: 'Max Mustermann' } });
  assertReplyGif(it, 'Registrierung');
  assert.strictEqual(member1.nickname, 'Max Mustermann');
  assert.ok(member1.roles.cache.has(registerRole.id));
  ok('Panel, Button, Modal, Rolle, Spitzname');

  // ---------------- rewards ----------------
  console.log('rewards');
  it = await runCmd('rewards', { member: adminMember, sub: 'add', options: { rolle: rewardRole, text: 'NexBot' } });
  assertReplyGif(it, '/rewards add');
  await runEvent('presenceUpdate', null, { guild, member: member1, activities: [{ type: ActivityType.Custom, state: 'Ich liebe NexBot' }] }, client);
  assert.ok(member1.roles.cache.has(rewardRole.id), 'Reward-Rolle vergeben');
  await runEvent('presenceUpdate', null, { guild, member: member1, activities: [{ type: ActivityType.Custom, state: 'Hallo' }] }, client);
  assert.ok(!member1.roles.cache.has(rewardRole.id), 'Reward-Rolle entfernt');
  it = await runCmd('rewards', { member: adminMember, sub: 'list' });
  assertReplyGif(it, '/rewards list');
  it = await runCmd('rewards', { member: adminMember, sub: 'remove', options: { rolle: rewardRole } });
  assertReplyGif(it, '/rewards remove');
  ok('Rolle bei Status-Text, Liste, Entfernen');

  // ---------------- serverstats ----------------
  console.log('serverstats');
  it = await runCmd('serverstats', { member: adminMember, sub: 'setup', options: { kategorie: statsCategory } });
  assertReplyGif(it, '/serverstats setup');
  assert.strictEqual(Object.keys(g.serverstats.channels).length, 4);
  const statChannels = Object.values(g.serverstats.channels).map((id) => guild.channels.cache.get(id));
  assert.ok(statChannels.every((c) => c && c.name.match(/Mitglieder|Bots|Channels|Boosts/)));
  it = await runCmd('serverstats', { member: adminMember, sub: 'disable' });
  assertReplyGif(it, '/serverstats disable');
  assert.ok(statChannels.every((c) => c.deleted));
  ok('4 Statistik-Kanaele erstellt und entfernt');

  // ---------------- privatevoice ----------------
  console.log('privatevoice');
  it = await runCmd('privatevoice', { member: adminMember, sub: 'setup', options: { hub: pvHub, kategorie: statsCategory, name: 'Mein Raum' } });
  assertReplyGif(it, '/privatevoice setup');
  await runEvent(
    'voiceStateUpdate',
    { channelId: null, guild, member: member1 },
    { channelId: pvHub.id, guild, member: member1 },
    client,
  );
  assert.ok(member1.voice.channelId, 'In privaten Kanal verschoben');
  const pvChannel = guild.channels.cache.get(member1.voice.channelId);
  assert.ok(pvChannel && pvChannel.name.includes('Mein Raum'));
  member1.voice.channelId = null;
  pvChannel.members.delete(member1.id);
  await runEvent(
    'voiceStateUpdate',
    { channelId: pvChannel.id, guild, member: member1 },
    { channelId: null, guild, member: member1 },
    client,
  );
  assert.ok(pvChannel.deleted, 'Leerer privater Kanal geloescht');
  it = await runCmd('privatevoice', { member: adminMember, sub: 'disable' });
  assertReplyGif(it, '/privatevoice disable');
  ok('Hub erstellt Kanal, leerer Kanal wird geloescht');

  // ---------------- social ----------------
  console.log('social');
  let ytMode = 'vid1';
  global.fetch = async (url) => {
    const u = String(url);
    if (u.includes('oauth2/token')) return { ok: true, status: 200, json: async () => ({ access_token: 'tok', expires_in: 3600 }) };
    if (u.includes('helix/users')) return { ok: true, status: 200, json: async () => ({ data: [{ login: 'tester', display_name: 'Tester' }] }) };
    if (u.includes('helix/streams')) {
      if (ytMode === 'offline') return { ok: true, status: 200, json: async () => ({ data: [] }) };
      const started = ytMode === 'live1' ? '2026-12-17T18:00:00Z' : '2026-12-17T19:00:00Z';
      return {
        ok: true,
        status: 200,
        json: async () => ({
          data: [
            {
              user_login: 'tester',
              user_name: 'Tester',
              title: 'Teststream ' + ytMode,
              game_name: 'Game',
              viewer_count: 42,
              started_at: started,
              thumbnail_url: 'https://img.example/{width}x{height}.jpg',
            },
          ],
        }),
      };
    }
    if (u.includes('youtube.com/feeds/videos.xml')) {
      const entries =
        ytMode === 'vid1'
          ? `<entry><yt:videoId>vid1</yt:videoId><title>Video 1</title><author><name>Kanal</name></author><published>2026-12-17T00:00:00Z</published></entry>`
          : `<entry><yt:videoId>vid2</yt:videoId><title>Video 2</title><author><name>Kanal</name></author><published>2026-12-18T00:00:00Z</published></entry><entry><yt:videoId>vid1</yt:videoId><title>Video 1</title><author><name>Kanal</name></author><published>2026-12-17T00:00:00Z</published></entry>`;
      return { ok: true, status: 200, text: async () => `<feed>${entries}</feed>` };
    }
    throw new Error('Unerwartete URL im Test: ' + u);
  };

  it = await runCmd('social', {
    member: adminMember,
    group: 'youtube',
    sub: 'add',
    options: { channel_id: 'UC1234567890abcdefghijkl', ziel_channel: socialChannel, ping_role: pingRole },
  });
  assertReplyGif(it, '/social youtube add');
  const ytSub = g.social.youtube[0];
  assert.ok(ytSub && ytSub.lastVideoId === 'vid1');
  const ytSendsBefore = socialChannel._messages.length;
  ytMode = 'vid2';
  await modules.social.pollYouTube(client);
  assert.strictEqual(socialChannel._messages.length, ytSendsBefore + 1, 'Neues Video gemeldet');
  const ytPayload = channelSends[channelSends.length - 1].payload;
  assert.ok(hasGif(ytPayload) && ytPayload.content === `<@&${pingRole.id}>`);
  await modules.social.pollYouTube(client);
  assert.strictEqual(socialChannel._messages.length, ytSendsBefore + 1, 'Kein Doppel-Ping');

  it = await runCmd('social', {
    member: adminMember,
    group: 'twitch',
    sub: 'add',
    options: { streamer: 'tester', ziel_channel: socialChannel, ping_role: pingRole },
  });
  assertReplyGif(it, '/social twitch add');
  const twSub = g.social.twitch[0];
  assert.ok(twSub && twSub.login === 'tester');
  ytMode = 'live1';
  await modules.social.pollTwitch(client);
  assert.ok(channelSends[channelSends.length - 1].payload.embeds[0].data.title.includes('LIVE'), 'Twitch Live-Meldung');
  assert.ok(hasGif(channelSends[channelSends.length - 1].payload));
  const twCount = socialChannel._messages.length;
  await modules.social.pollTwitch(client);
  assert.strictEqual(socialChannel._messages.length, twCount, 'Kein doppelter Twitch-Ping');
  ytMode = 'offline';
  await modules.social.pollTwitch(client);
  ytMode = 'live2';
  await modules.social.pollTwitch(client);
  assert.strictEqual(socialChannel._messages.length, twCount + 1, 'Neuer Stream meldet wieder');

  it = await runCmd('social', { member: adminMember, group: 'youtube', sub: 'list' });
  assertReplyGif(it, '/social youtube list');
  it = await runCmd('social', { member: adminMember, group: 'twitch', sub: 'list' });
  assertReplyGif(it, '/social twitch list');
  it = await runCmd('social', { member: adminMember, group: 'youtube', sub: 'remove', options: { channel_id: 'UC1234567890abcdefghijkl' } });
  assertReplyGif(it, '/social youtube remove');
  it = await runCmd('social', { member: adminMember, group: 'twitch', sub: 'remove', options: { streamer: 'tester' } });
  assertReplyGif(it, '/social twitch remove');
  ok('YouTube RSS, Twitch Live/Offline, Listen, Entfernen');

  // ---------------- news ----------------
  console.log('news');
  it = await runCmd('news', { member: adminMember, sub: 'send', options: { kanal: newsChannel, titel: 'Update', text: 'Es gibt Neues' } });
  assertReplyGif(it, '/news send');
  assert.ok(hasGif(channelSends[channelSends.length - 1].payload));
  it = await runCmd('news', { member: adminMember, sub: 'schedule', options: { kanal: newsChannel, titel: 'Geplant', text: 'Morgen', wann: '30m' } });
  assertReplyGif(it, '/news schedule');
  assert.strictEqual(g.news.scheduled.filter((i) => !i.sent).length, 1);
  const scheduledId = g.news.scheduled.find((i) => !i.sent).id;
  it = await runCmd('news', { member: adminMember, sub: 'list' });
  assertReplyGif(it, '/news list');
  it = await runCmd('news', { member: adminMember, sub: 'cancel', options: { id: scheduledId } });
  assertReplyGif(it, '/news cancel');
  assert.strictEqual(g.news.scheduled.filter((i) => !i.sent).length, 0);
  it = await runCmd('news', { member: adminMember, sub: 'schedule', options: { kanal: newsChannel, titel: 'Kaputt', text: 'x', wann: 'abc' } });
  assertReplyGif(it, '/news schedule ungueltig');
  await runCmd('news', { member: adminMember, sub: 'schedule', options: { kanal: newsChannel, titel: 'Faellig', text: 'Jetzt', wann: '1h' } });
  const due = g.news.scheduled.find((i) => !i.sent);
  due.sendAt = Date.now() - 1000;
  const newsBefore = newsChannel._messages.length;
  await modules.news.sweepScheduledNews(client);
  assert.strictEqual(newsChannel._messages.length, newsBefore + 1, 'Geplante News gesendet');
  assert.ok(hasGif(channelSends[channelSends.length - 1].payload));
  assert.strictEqual(due.sent, true);
  await modules.news.sweepScheduledNews(client);
  assert.strictEqual(newsChannel._messages.length, newsBefore + 1, 'Kein Doppelversand');
  ok('send, schedule, list, cancel, automatischer Versand mit GIF');

  // ---------------- tickets (frei) ----------------
  console.log('tickets');
  it = await runCmd('ticket', {
    member: adminMember,
    sub: 'setup',
    options: { kanal: ticketPanelChannel, support_rolle: supportRole, kategorie: ticketCategory, titel: 'Support', text: 'Waehle eine Kategorie' },
  });
  assertReplyGif(it, '/ticket setup');
  assert.ok(hasGif(channelSends.find((s) => s.channel === ticketPanelChannel).payload));
  it = await runCmd('ticket', { member: adminMember, sub: 'category-add', options: { name: 'Bug' } });
  assertReplyGif(it, '/ticket category-add');
  it = await runCmd('ticket', { member: adminMember, sub: 'category-remove', options: { name: 'Bug' } });
  assertReplyGif(it, '/ticket category-remove');

  it = await runComponent('ticket:select', { member: member1, channel: ticketPanelChannel, values: ['Support'] });
  assertReplyGif(it, 'ticket:select');
  const ticketIds = Object.keys(g.tickets.open);
  assert.strictEqual(ticketIds.length, 1, 'Ticket geoeffnet');
  const ticketCh = guild.channels.cache.get(ticketIds[0]);
  assert.ok(ticketCh && hasGif(channelSends.find((s) => s.channel === ticketCh).payload));

  it = await runComponent('ticket:claim', { member: supportMember, channel: ticketCh });
  assertReplyGif(it, 'ticket:claim');
  assert.strictEqual(g.tickets.open[ticketCh.id].claimedBy, SUPPORT);
  it = await runCmd('ticket', { member: supportMember, sub: 'add', channel: ticketCh, options: { mitglied: member2User } });
  assertReplyGif(it, '/ticket add');
  it = await runCmd('ticket', { member: supportMember, sub: 'remove', channel: ticketCh, options: { mitglied: member2User } });
  assertReplyGif(it, '/ticket remove');
  it = await runCmd('ticket', { member: supportMember, sub: 'prio', channel: ticketCh, options: { 'priorität': 'high' } });
  assertReplyGif(it, '/ticket prio');
  assert.ok(ticketCh.name.startsWith('🟠-'));
  it = await runCmd('ticket', { member: supportMember, sub: 'rename', channel: ticketCh, options: { name: 'Neues Ticket' } });
  assertReplyGif(it, '/ticket rename');
  it = await runCmd('ticket', { member: supportMember, sub: 'list' });
  assertReplyGif(it, '/ticket list');
  it = await runCmd('ticket', { member: supportMember, sub: 'transcript', channel: ticketCh });
  assertReplyGif(it, '/ticket transcript');
  const transPayload = channelSends[channelSends.length - 1].payload;
  assert.ok(hasGif(transPayload) && transPayload.files.some((f) => String(f.name || '').endsWith('.txt')));

  it = await runCmd('ticket', { member: adminMember, sub: 'block', options: { mitglied: member3User, grund: 'Spam', dauer: '1d' } });
  assertReplyGif(it, '/ticket block');
  it = await runCmd('ticket', { member: member3, sub: 'open', options: { kategorie: 'Support' } });
  assertReplyGif(it, '/ticket blockiert');
  it = await runCmd('ticket', { member: adminMember, sub: 'unblock', options: { mitglied: member3User } });
  assertReplyGif(it, '/ticket unblock');

  // Freies Ticket schliessen (Limit 500, Pagination <= 100 pro Anfrage)
  it = await runCmd('ticket', { member: adminMember, sub: 'close', channel: ticketCh, options: { grund: 'Fertig' } });
  assertReplyGif(it, '/ticket close');
  assert.strictEqual(Object.keys(g.tickets.open).length, 0);
  assert.strictEqual(g.tickets.closed.length, 1);
  assert.ok(ticketCh.deleted);
  ok('Setup, Panel, Claim, Add/Remove, Prio, Rename, Transcript, Block, Close');

  // ---------------- premium ----------------
  console.log('premium');
  it = await runCmd('premium', { member: adminMember, sub: 'grant' });
  assertReplyGif(it, 'grant ohne Bot-Betreiber');
  assert.ok(!g.premium.active, 'Nicht-Betreiber kann kein Premium vergeben');
  it = await runCmd('premium', { member: ownerMember, sub: 'grant', options: { dauer: '30d' } });
  assertReplyGif(it, '/premium grant');
  assert.ok(g.premium.active && g.premium.until > Date.now());
  it = await runCmd('premium', { member: adminMember, sub: 'status', options: { server_id: GUILD_ID } });
  assertReplyGif(it, '/premium status');
  assert.ok(it.__replies[0].embeds[0].data.fields.some((f) => f.value.includes('Premium aktiv')));
  it = await runCmd('premium', { member: ownerMember, sub: 'list' });
  assertReplyGif(it, '/premium list');
  it = await runCmd('premium', { member: ownerMember, sub: 'revoke' });
  assertReplyGif(it, '/premium revoke');
  assert.ok(!g.premium.active);
  it = await runCmd('premium', { member: ownerMember, sub: 'grant', options: { dauer: 'abc' } });
  assertReplyGif(it, '/premium grant ungueltige Dauer');
  assert.ok(!g.premium.active);
  g.premium = { active: true, until: Date.now() - 1000, grantedBy: OWNER, grantedAt: Date.now() - 5000 };
  it = await runCmd('premium', { member: ownerMember, sub: 'status' });
  assertReplyGif(it, '/premium status abgelaufen');
  assert.ok(it.__replies[0].embeds[0].data.fields.some((f) => f.value.includes('Abgelaufen')), 'Abgelaufenes Premium wird angezeigt');
  assert.ok(it.__replies[0].embeds[0].data.fields.some((f) => f.value.includes('/premium grant')), 'Quelle bei abgelaufenem Grant');
  it = await runCmd('premium', { member: ownerMember, sub: 'grant' });
  assertReplyGif(it, '/premium grant dauerhaft');
  assert.ok(g.premium.active && g.premium.until === null);
  ok('Grant (Bot-Betreiber), Status, Liste, Revoke');

  // ---------------- Giveaway-Design mit Premium ----------------
  console.log('giveaways (premium)');
  it = await runCmd('giveaway', {
    member: adminMember,
    sub: 'start',
    options: { kanal: giveawayChannel, preis: 'Steam-Gutschein', dauer: '1h', gewinner: 2, titel: 'Eigenes Design', beschreibung: 'Viel Glueck!', farbe: '#123456', bild: 'https://example.test/banner.png' },
  });
  assertReplyGif(it, '/giveaway start mit Design');
  const designMsg = giveawayChannel._messages[giveawayChannel._messages.length - 1];
  const designItem = g.giveaways.items[designMsg.id];
  assert.ok(designItem && designItem.design && designItem.design.title === 'Eigenes Design');
  const embedData = channelSends[channelSends.length - 1].payload.embeds[0].data;
  assert.strictEqual(embedData.title, 'Eigenes Design');
  assert.strictEqual(embedData.description, 'Viel Glueck!');
  assert.strictEqual(embedData.color, parseInt('123456', 16));
  assert.strictEqual(embedData.image.url, 'https://example.test/banner.png');
  assert.ok(hasGif(channelSends[channelSends.length - 1].payload));
  ok('Design nur mit Premium, Embed nutzt Titel/Farbe/Bild');

  // ---------------- Tickets mit Premium-Transcript ----------------
  console.log('tickets (premium transcript)');
  it = await runCmd('ticket', { member: member2, sub: 'open', options: { kategorie: 'Allgemein' } });
  assertReplyGif(it, '/ticket open');
  const premTicketCh = Object.values(g.tickets.open).map((t) => guild.channels.cache.get(t.channelId))[0];
  assert.ok(premTicketCh);
  for (let i = 1; i <= 520; i++) {
    premTicketCh._messages.push(
      makeMessage({ id: `hist-${i}`, channel: premTicketCh, guild, author: member2User, content: `Nachricht ${i}`, createdTimestamp: Date.now() - (1000 - i) * 1000 }),
    );
  }
  it = await runCmd('ticket', { member: adminMember, sub: 'close', channel: premTicketCh });
  assertReplyGif(it, 'Premium-Ticket close');
  const transcriptDir = path.join(dataDir, 'transcripts');
  const findTranscript = (marker) => {
    for (const f of fs.readdirSync(transcriptDir)) {
      const text = fs.readFileSync(path.join(transcriptDir, f), 'utf8');
      if (text.includes(marker)) return text;
    }
    return null;
  };
  const lineRe = (txt) => new RegExp(`: ${txt}(\\r?\\n|$)`);
  const premTranscript = findTranscript('Nachricht 520');
  assert.ok(premTranscript, 'Premium-Transcript gefunden');
  assert.ok(lineRe('Nachricht 1').test(premTranscript), 'Aelteste Nachricht (1) im Premium-Transcript');
  assert.ok(lineRe('Nachricht 520').test(premTranscript), 'Neueste Nachricht (520) im Premium-Transcript');
  assert.ok(lineRe('Nachricht 21').test(premTranscript) && lineRe('Nachricht 20').test(premTranscript), 'Alle 520 Nachrichten gespeichert');

  // Premium entziehen -> Limit 500
  await runCmd('premium', { member: ownerMember, sub: 'revoke' });
  it = await runCmd('ticket', { member: adminMember, sub: 'open', options: { kategorie: 'Allgemein' } });
  assertReplyGif(it, 'Freies Ticket oeffnen');
  const freeTicketCh = guild.channels.cache.get(Object.values(g.tickets.open)[0].channelId);
  assert.ok(freeTicketCh, 'Freies Ticket geoeffnet');
  for (let i = 1; i <= 520; i++) {
    freeTicketCh._messages.push(
      makeMessage({ id: `free-${i}`, channel: freeTicketCh, guild, author: member2User, content: `Frei ${i}`, createdTimestamp: Date.now() - (1000 - i) * 1000 }),
    );
  }
  it = await runCmd('ticket', { member: adminMember, sub: 'close', channel: freeTicketCh });
  assertReplyGif(it, 'Freies Ticket close');
  const freeTranscript = findTranscript('Frei 520');
  assert.ok(freeTranscript, 'Freies Transcript gefunden');
  assert.ok(lineRe('Frei 520').test(freeTranscript), 'Neueste Nachricht vorhanden');
  assert.ok(lineRe('Frei 21').test(freeTranscript), '500ste Nachricht vorhanden');
  assert.ok(!lineRe('Frei 20').test(freeTranscript), 'Aelteste 20 Nachrichten abgeschnitten (Limit 500)');
  assert.ok(!lineRe('Frei 1').test(freeTranscript), 'Sehr alte Nachricht abgeschnitten');
  ok('Premium: bis 5000 Nachrichten, frei: 500');

  // ---------------- Webseite & Dashboard ----------------
  console.log('webseite & dashboard');
  const webMod = require('./web/server');
  const gcfg = store.getGuild(GUILD_ID);
  const textChId = [...guild.channels.cache.values()].find((c) => c.type === ChannelType.GuildText && !c.deleted)?.id;
  assert.ok(textChId, 'Textkanal fuer Dashboard-Test');
  webMod.applySettings(gcfg, 'welcome', { channelId: textChId, leaveChannelId: null, autoroleId: roleA.id, title: 'Hallo {user}', text: null }, guild);
  assert.strictEqual(gcfg.welcome.channelId, textChId);
  assert.strictEqual(gcfg.welcome.title, 'Hallo {user}');
  assert.strictEqual(gcfg.welcome.autoroleId, roleA.id);
  assert.throws(() => webMod.applySettings(gcfg, 'welcome', { channelId: '999999999999999999' }, guild), /Kanal nicht gefunden/);
  assert.throws(() => webMod.applySettings(gcfg, 'tickets', { categories: ['A', 'a'] }, guild), /doppelt/);
  assert.throws(() => webMod.applySettings(gcfg, 'tickets', { categories: [] }, guild), /Mindestens eine/);
  assert.throws(() => webMod.applySettings(gcfg, 'welcome', { autoroleId: GUILD_ID }, guild), /nicht verwendet/);
  webMod.applySettings(gcfg, 'tickets', { supportRoleId: supportRole.id, categoryId: null, title: 'Tickets', text: null, categories: ['Support', 'Bug'] }, guild);
  assert.deepStrictEqual(gcfg.tickets.categories, ['Support', 'Bug']);
  webMod.applySettings(gcfg, 'protection', { raid: { enabled: true, joins: 999, seconds: 1, action: 'ban' }, joingate: { enabled: true, minAgeDays: 999, blockBots: true, blockLinks: false } }, guild);
  assert.strictEqual(gcfg.protection.raid.joins, 50, 'Raid-Joins werden begrenzt');
  assert.strictEqual(gcfg.protection.raid.seconds, 3, 'Raid-Sekunden werden begrenzt');
  assert.strictEqual(gcfg.protection.joingate.minAgeDays, 365, 'Join-Gate-Alter wird begrenzt');
  assert.strictEqual(gcfg.protection.raid.action, 'ban');
  assert.throws(() => webMod.applySettings(gcfg, 'unbekannt', {}, guild), /Unbekannter Einstellungsbereich/);
  const payload = webMod.guildPayload(client, guild);
  assert.ok(payload.channels.length > 0 && payload.roles.length > 0, 'Dashboard-Daten enthalten Kanaele und Rollen');
  assert.ok(typeof payload.config.serverstats === 'object' && typeof payload.config.serverstats.channels === 'object', 'Serverstats in Dashboard-Daten');
  assert.ok(Array.isArray(payload.config.giveaways) && Array.isArray(payload.config.news), 'Giveaways und News in Dashboard-Daten');
  assert.strictEqual(payload.config.welcome.channelId, textChId);
  assert.ok(payload.premium.features.length >= 2, 'Premium-Funktionen in Dashboard-Daten');
  ok('Einstellungen speichern, begrenzen und pruefen');

  // Dashboard-Aktionen direkt pruefen (Panel senden, Rewards, News, Premium)
  const actSession = { user: { id: OWNER } };
  let actRes = await webMod.handleAction(client, actSession, guild, { action: 'panel.send', type: 'ticket', channelId: textChId }, {});
  assert.ok(actRes.ok, 'Ticket-Panel per Dashboard gesendet');
  assert.ok(hasGif(channelSends[channelSends.length - 1].payload), 'Panel-Nachricht hat GIF');
  assert.strictEqual(gcfg.tickets.panelChannelId, textChId);
  assert.ok(gcfg.tickets.panelMessageId, 'Panel-Nachricht-ID gespeichert');
  gcfg.verification = { channelId: null, messageId: null, roleId: null, unverifiedRoleId: null, text: null };
  await assert.rejects(() => webMod.handleAction(client, actSession, guild, { action: 'panel.send', type: 'verification', channelId: textChId }, {}), /Verifizierungs-Rolle/);
  await assert.rejects(() => webMod.handleAction(client, actSession, guild, { action: 'panel.send', type: 'ticket', channelId: '999' }, {}), /Textkanal/);

  actRes = await webMod.handleAction(client, actSession, guild, { action: 'reward.add', roleId: rewardRole.id, text: 'nexbot' }, {});
  assert.ok(actRes.ok && gcfg.rewards.some((r) => r.roleId === rewardRole.id));
  actRes = await webMod.handleAction(client, actSession, guild, { action: 'reward.remove', roleId: rewardRole.id }, {});
  assert.ok(actRes.ok && !gcfg.rewards.some((r) => r.roleId === rewardRole.id));
  await assert.rejects(() => webMod.handleAction(client, actSession, guild, { action: 'reward.remove', roleId: rewardRole.id }, {}), /existiert nicht/);

  actRes = await webMod.handleAction(client, actSession, guild, { action: 'news.create', channelId: textChId, title: 'Dashboard-News', text: 'Text', when: '2h', roleId: null }, {});
  assert.ok(actRes.ok && actRes.item && actRes.item.sent === false, 'News per Dashboard geplant');
  assert.ok(gcfg.news.scheduled.some((n) => n.id === actRes.item.id));
  const newsId = actRes.item.id;
  await assert.rejects(() => webMod.handleAction(client, actSession, guild, { action: 'news.create', channelId: textChId, title: 'X', text: 'Y', when: 'bald' }, {}), /Zeitangabe/);
  actRes = await webMod.handleAction(client, actSession, guild, { action: 'news.cancel', id: newsId }, {});
  assert.ok(actRes.ok && !gcfg.news.scheduled.some((n) => n.id === newsId));

  await assert.rejects(() => webMod.handleAction(client, { user: { id: ADMIN } }, guild, { action: 'premium.grant' }, {}), /Premium zu vergeben/);
  actRes = await webMod.handleAction(client, actSession, guild, { action: 'premium.grant', duration: '30d' }, {});
  assert.ok(actRes.ok && gcfg.premium.active && gcfg.premium.until > Date.now());
  await assert.rejects(() => webMod.handleAction(client, actSession, guild, { action: 'premium.grant', duration: 'xyz' }, {}), /Dauer/);
  actRes = await webMod.handleAction(client, actSession, guild, { action: 'premium.revoke' }, {});
  assert.ok(actRes.ok && !gcfg.premium.active);
  ok('Dashboard-Aktionen: Panel, Rewards, News, Premium');

  // CEO, Dashboard-Rollen und Premium fuer andere Server
  const { isCeo, isBotOwner: isOwnerFn, CEO_USER_ID } = require('./lib/premium');
  assert.ok(isCeo(CEO_USER_ID) && isOwnerFn(CEO_USER_ID), 'CEO ist immer Bot-Betreiber');
  assert.strictEqual(CEO_USER_ID, '1030398392968425522');
  const ceoSession = { user: { id: CEO_USER_ID }, guilds: [] };
  const ceoAccess = webMod.resolveGuildAccess(ceoSession, GUILD_ID);
  assert.ok(ceoAccess && ceoAccess.level === 'ceo' && ceoAccess.perms.has('premium') && ceoAccess.perms.has('staff'), 'CEO hat alle Rechte');
  const plainSession = { user: { id: '100000000000000099' }, guilds: [] };
  assert.strictEqual(webMod.resolveGuildAccess(plainSession, GUILD_ID), null, 'Ohne Rolle kein Zugriff');
  await assert.rejects(() => webMod.handleStaffAction(plainSession, { action: 'role.create', name: 'X', permissions: [] }), /Nur der CEO/);
  let staffRes = await webMod.handleStaffAction(ceoSession, { action: 'role.create', name: 'Moderator', permissions: ['tickets', 'news', 'unbekannt'] });
  assert.ok(staffRes.ok && staffRes.role && staffRes.role.id.startsWith('R-'), 'Rolle erstellt');
  assert.deepStrictEqual(staffRes.role.permissions, ['tickets', 'news'], 'Nur bekannte Rechte werden gespeichert');
  await assert.rejects(() => webMod.handleStaffAction(ceoSession, { action: 'role.create', name: 'moderator', permissions: [] }), /gibt es schon/);
  const modRole = staffRes.role;
  const modSession = { user: { id: ADMIN }, guilds: [] };
  staffRes = await webMod.handleStaffAction(ceoSession, { action: 'user.assign', userId: ADMIN, roleId: modRole.id });
  assert.ok(staffRes.ok);
  await assert.rejects(() => webMod.handleStaffAction(ceoSession, { action: 'user.assign', userId: CEO_USER_ID, roleId: modRole.id }), /CEO hat bereits/);
  await assert.rejects(() => webMod.handleStaffAction(ceoSession, { action: 'user.assign', userId: 'abc', roleId: modRole.id }), /User-ID/);
  let modAccess = webMod.resolveGuildAccess(modSession, GUILD_ID);
  assert.ok(modAccess && modAccess.level === 'staff' && modAccess.perms.has('tickets') && !modAccess.perms.has('protection') && !modAccess.perms.has('premium'), 'Rolle begrenzt Rechte');
  assert.ok(webMod.hasStaffPermission(ceoSession) && !webMod.hasStaffPermission(modSession), 'Kein Admin-Panel ohne staff-Recht');
  staffRes = await webMod.handleStaffAction(ceoSession, { action: 'role.update', id: modRole.id, name: 'Support-Team', permissions: ['tickets', 'news', 'protection'] });
  assert.ok(staffRes.ok);
  modAccess = webMod.resolveGuildAccess(modSession, GUILD_ID);
  assert.ok(modAccess.perms.has('protection') && modAccess.perms.has('tickets'));
  assert.deepStrictEqual(modAccess.roleNames, ['Support-Team']);
  staffRes = await webMod.handleStaffAction(ceoSession, { action: 'role.delete', id: modRole.id });
  assert.ok(staffRes.ok);
  assert.strictEqual(webMod.resolveGuildAccess(modSession, GUILD_ID), null, 'Nach Rollen-Loeschung kein Zugriff');
  assert.ok(!Object.keys(store.getAccess().users).includes(ADMIN), 'Zuordnung wurde entfernt');

  // Premium fuer anderen Server durch CEO (kostenlos)
  const guild2Id = '200000000000000999';
  const guild2 = { id: guild2Id, name: 'Zweiter Server', channels: { cache: new FC() }, roles: { cache: new FC() } };
  client.guilds.cache.set(guild2Id, guild2);
  try {
    const g2 = store.getGuild(guild2Id);
    assert.strictEqual(g2.premium.active, false);
    let premRes = await webMod.handleAction(client, ceoSession, guild, { action: 'premium.grant', guildId: guild2Id }, {}, { canPremium: true });
    assert.ok(premRes.ok && g2.premium.active === true && g2.premium.grantedBy === CEO_USER_ID, 'CEO vergibt Premium an anderen Server');
    await assert.rejects(() => webMod.handleAction(client, ceoSession, guild, { action: 'premium.grant', guildId: '999999999999999999' }, {}, { canPremium: true }), /Server nicht gefunden/);
    await assert.rejects(() => webMod.handleAction(client, modSession, guild, { action: 'premium.grant', guildId: guild2Id }, {}, { canPremium: false }), /Keine Berechtigung/);
    premRes = await webMod.handleAction(client, ceoSession, guild, { action: 'premium.revoke', guildId: guild2Id }, {}, { canPremium: true });
    assert.ok(premRes.ok && g2.premium.active === false, 'CEO beendet Premium');
  } finally {
    client.guilds.cache.delete(guild2Id);
  }
  ok('CEO, Rollen & Rechte, Premium fuer andere Server');

  // Serverdaten nach Rechten filtern (direkt)
  const fullPayload = webMod.guildPayload(client, guild);
  const ticketOnly = webMod.guildPayload(client, guild, new Set(['tickets']));
  assert.ok(ticketOnly.config.tickets && Array.isArray(ticketOnly.config.tickets.categories), 'Tickets-Daten sichtbar');
  assert.strictEqual(ticketOnly.config.moderation, undefined, 'Keine Moderationsdaten');
  assert.strictEqual(ticketOnly.config.team, undefined, 'Keine Teamdaten');
  assert.strictEqual(ticketOnly.config.teamApplications, undefined, 'Keine Bewerbungen');
  for (const key of ['welcome', 'logging', 'suggestions', 'serverstats', 'register', 'verification', 'privatevoice', 'protection', 'support', 'rewards', 'news', 'social', 'giveaways']) {
    assert.strictEqual(ticketOnly.config[key], undefined, `Keine Daten fuer ${key} ohne Recht`);
  }
  assert.strictEqual(ticketOnly.config.counts.ticketsOpen, fullPayload.config.counts.ticketsOpen);
  assert.strictEqual(ticketOnly.config.counts.teamOpen, undefined, 'Keine Team-Zaehler');
  assert.ok(ticketOnly.channels.length > 0 && ticketOnly.roles.length > 0, 'Kanaele und Rollen fuer Auswahl bleiben');
  assert.ok(ticketOnly.premium && Array.isArray(ticketOnly.premium.features), 'Premium-Status bleibt sichtbar');
  const adminAccess = webMod.resolveGuildAccess({ user: { id: ADMIN }, guilds: [{ id: GUILD_ID, owner: true, permissions: '0' }] }, GUILD_ID);
  assert.ok(adminAccess && adminAccess.level === 'admin' && !adminAccess.perms.has('premium') && !adminAccess.perms.has('staff'), 'Server-Admin ohne Premium/Admin-Panel');
  const adminPayload = webMod.guildPayload(client, guild, adminAccess.perms);
  assert.ok(adminPayload.config.moderation && adminPayload.config.team && Array.isArray(adminPayload.config.teamApplications), 'Server-Admin sieht Modul-Daten');
  ok('Serverdaten nach Rechten gefiltert');

  // HTTP-Server mit Mock-Client starten (echte Timer fuer Express)
  global.setTimeout = realSetTimeout;
  const server = await new Promise((resolve) => {
    const s = webMod.createApp(client).listen(0, '127.0.0.1', () => resolve(s));
  });
  const base = `http://127.0.0.1:${server.address().port}`;
  const httpGet = (urlPath) =>
    new Promise((resolve, reject) => {
      const req = require('node:http').get(base + urlPath, { headers: { connection: 'close' } }, (res) => {
        let body = '';
        res.setEncoding('utf8');
        res.on('data', (d) => (body += d));
        res.on('end', () => resolve({ status: res.statusCode, location: res.headers.location, body }));
      });
      req.on('error', reject);
    });
  const httpReq = (urlPath, { method = 'GET', headers = {}, body = null } = {}) =>
    new Promise((resolve, reject) => {
      const req = require('node:http').request(base + urlPath, { method, headers: { connection: 'close', ...headers } }, (res) => {
        let data = '';
        res.setEncoding('utf8');
        res.on('data', (d) => (data += d));
        res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: data }));
      });
      req.on('error', reject);
      if (body) req.write(body);
      req.end();
    });
  const cookieValue = (res, name) => {
    const line = (res.headers['set-cookie'] || []).find((c) => c.startsWith(`${name}=`));
    return line ? line.split(';')[0].slice(name.length + 1) : null;
  };
  try {
    const landing = await httpGet('/');
    assert.strictEqual(landing.status, 200);
    assert.ok(landing.body.includes('Verwalte deine ganze Community'), 'Landing-Page wird ausgeliefert');
    const styleRes = await httpGet('/style.css');
    assert.strictEqual(styleRes.status, 200, 'CSS wird ausgeliefert');
    const dashJs = await httpGet('/dashboard.js');
    assert.strictEqual(dashJs.status, 200, 'Dashboard-JS wird ausgeliefert');
    const pub = JSON.parse((await httpGet('/api/public')).body);
    assert.strictEqual(pub.botName, 'NexBot');
    assert.strictEqual(pub.guildCount, 1);
    assert.ok(pub.version, 'Version in /api/public');
    assert.strictEqual((await httpGet('/api/me')).status, 401, 'API ohne Login gesperrt');
    assert.strictEqual((await httpGet(`/api/guilds/${GUILD_ID}`)).status, 401, 'Guild-API ohne Login gesperrt');
    assert.strictEqual((await httpGet('/api/staff')).status, 401, 'Admin-Panel-API ohne Login gesperrt');
    const dash = await httpGet('/dashboard');
    assert.strictEqual(dash.status, 302, '/dashboard leitet ohne Login um');
    assert.strictEqual(dash.location, '/auth/login');
    const login = await httpGet('/auth/login');
    assert.strictEqual(login.status, 503, 'Login ohne OAuth-Konfiguration zeigt Hinweis');
    assert.ok(login.body.includes('Dashboard-Login ist noch nicht eingerichtet'));

    // Serverseitige Rechtepruefung mit echtem Login (OAuth gemockt) und Tickets-Rolle
    const restricted = await webMod.handleStaffAction(ceoSession, { action: 'role.create', name: 'Nur Tickets', permissions: ['tickets'] });
    await webMod.handleStaffAction(ceoSession, { action: 'user.assign', userId: MEMBER, roleId: restricted.role.id });
    process.env.DISCORD_CLIENT_ID = '123456789012345678';
    process.env.DISCORD_CLIENT_SECRET = 'testsecret';
    const prevFetch = global.fetch;
    let oauthUser = MEMBER;
    let oauthGuilds = [{ id: '300000000000000001', name: 'Ohne Bot', owner: true, permissions: '0', icon: null }];
    global.fetch = async (url) => {
      const u = String(url);
      const json = (obj) => ({ ok: true, status: 200, json: async () => obj });
      if (u.includes('oauth2/token')) return json({ access_token: 'tok' });
      if (u.includes('/users/@me/guilds')) return json(oauthGuilds);
      if (u.includes('/users/@me')) return json({ id: oauthUser, username: 'user', global_name: 'User', discriminator: '0', avatar: null });
      throw new Error('Unerwartete URL im Web-Test: ' + u);
    };
    try {
      const oauth = await httpReq('/auth/login');
      assert.strictEqual(oauth.status, 302, 'OAuth-Weiterleitung');
      const state = cookieValue(oauth, 'nexbot_state');
      assert.ok(state, 'State-Cookie gesetzt');
      const cb = await httpReq(`/auth/callback?code=test&state=${state}`, { headers: { Cookie: `nexbot_state=${state}` } });
      assert.strictEqual(cb.status, 302, 'OAuth-Callback: ' + cb.body.slice(0, 200));
      assert.strictEqual(cb.headers.location, '/dashboard');
      const sid = cookieValue(cb, 'nexbot_sid');
      assert.ok(sid, 'Session-Cookie gesetzt');
      const cookie = `nexbot_sid=${sid}`;
      const me = JSON.parse((await httpReq('/api/me', { headers: { Cookie: cookie } })).body);
      const meGuild = me.guilds.find((g) => g.id === GUILD_ID);
      assert.ok(meGuild && meGuild.level === 'staff' && meGuild.perms.includes('tickets') && !meGuild.perms.includes('moderation'), 'Staff-Zugriff nur mit Tickets-Recht');
      assert.strictEqual(me.canStaff, false, 'Kein Admin-Panel fuer Tickets-Rolle');
      const missing = me.guilds.find((g) => g.id === '300000000000000001');
      assert.ok(missing && missing.bot === false && missing.perms.length === 0, 'Server ohne Bot wird angezeigt');
      assert.ok(missing.inviteUrl && missing.inviteUrl.includes('guild_id=300000000000000001'), 'Einladungslink fuer Server ohne Bot');
      assert.ok(me.inviteUrl && me.inviteUrl.includes('client_id=123456789012345678'), 'Allgemeiner Einladungslink');
      assert.strictEqual((await httpReq('/api/guilds/300000000000000001', { headers: { Cookie: cookie } })).status, 404, 'Server ohne Bot hat keine Guild-API');
      const gRes = await httpReq(`/api/guilds/${GUILD_ID}`, { headers: { Cookie: cookie } });
      assert.strictEqual(gRes.status, 200);
      const gBody = JSON.parse(gRes.body);
      assert.ok(gBody.config.tickets && Array.isArray(gBody.config.tickets.categories), 'API liefert Tickets-Daten');
      assert.strictEqual(gBody.config.moderation, undefined, 'API liefert keine Moderations-Faelle');
      assert.strictEqual(gBody.config.team, undefined, 'API liefert keine Team-Daten');
      assert.strictEqual(gBody.config.teamApplications, undefined, 'API liefert keine Bewerbungen');
      assert.strictEqual(gBody.config.welcome, undefined, 'API liefert keine Willkommens-Daten');
      assert.strictEqual(gBody.config.protection, undefined, 'API liefert keine Schutz-Daten');
      assert.strictEqual(gBody.config.counts.teamOpen, undefined, 'API liefert keine Team-Zaehler');
      const postJson = (urlPath, obj) => httpReq(urlPath, { method: 'POST', headers: { Cookie: cookie, 'Content-Type': 'application/json' }, body: JSON.stringify(obj) });
      let r = await postJson(`/api/guilds/${GUILD_ID}/settings/tickets`, { supportRoleId: supportRole.id, categoryId: null, title: 'Nur Tickets', text: null, categories: ['Support'] });
      assert.strictEqual(r.status, 200, 'Tickets speichern erlaubt');
      r = await postJson(`/api/guilds/${GUILD_ID}/settings/protection`, { raid: { enabled: true } });
      assert.strictEqual(r.status, 403, 'Schutz speichern verboten');
      r = await postJson(`/api/guilds/${GUILD_ID}/action`, { action: 'protection.lockdown' });
      assert.strictEqual(r.status, 403, 'Lockdown verboten');
      r = await postJson(`/api/guilds/${GUILD_ID}/action`, { action: 'news.create', channelId: textChId, title: 'X', text: 'Y', when: '2h' });
      assert.strictEqual(r.status, 403, 'News erstellen verboten');
      r = await postJson(`/api/guilds/${GUILD_ID}/action`, { action: 'premium.grant' });
      assert.strictEqual(r.status, 403, 'Premium vergeben verboten');
      r = await postJson('/api/staff/action', { action: 'role.create', name: 'Hack', permissions: ['staff'] });
      assert.strictEqual(r.status, 403, 'Admin-Panel verboten');
      r = await postJson(`/api/guilds/${GUILD_ID}/settings/tickets`, { supportRoleId: '1' });
      assert.strictEqual(r.status, 400, 'Ungueltige Rolle wird abgelehnt');

      // Admin-Recht nur ueber die Discord-Rolle, nicht in der OAuth-Liste: Bot prueft die echten Rechte
      oauthUser = ADMIN;
      oauthGuilds = [];
      const oauth2 = await httpReq('/auth/login');
      const state2 = cookieValue(oauth2, 'nexbot_state');
      const cb2 = await httpReq(`/auth/callback?code=test&state=${state2}`, { headers: { Cookie: `nexbot_state=${state2}` } });
      const cookie2 = `nexbot_sid=${cookieValue(cb2, 'nexbot_sid')}`;
      const me2 = JSON.parse((await httpReq('/api/me', { headers: { Cookie: cookie2 } })).body);
      const adminGuild = me2.guilds.find((g) => g.id === GUILD_ID);
      assert.ok(adminGuild && adminGuild.bot === true && adminGuild.level === 'admin' && adminGuild.perms.includes('moderation'), 'Admin-Recht ueber Discord-Rolle erkannt (Bot-Pruefung)');
      const gRes2 = await httpReq(`/api/guilds/${GUILD_ID}`, { headers: { Cookie: cookie2 } });
      assert.strictEqual(gRes2.status, 200, 'Admin bekommt Guild-Daten');
      assert.ok(JSON.parse(gRes2.body).config.moderation, 'Admin sieht Moderationsdaten');
      ok('Rechte greifen serverseitig (API-Filter und 403)');
    } finally {
      global.fetch = prevFetch;
      delete process.env.DISCORD_CLIENT_ID;
      delete process.env.DISCORD_CLIENT_SECRET;
      await webMod.handleStaffAction(ceoSession, { action: 'role.delete', id: restricted.role.id });
    }
  } finally {
    await new Promise((resolve) => {
      server.close(resolve);
      if (server.closeAllConnections) server.closeAllConnections();
    });
  }
  ok('Webseite, /api/public, Login-Schutz');

  // ---------------- Invarianten ----------------
  console.log('Invarianten');
  const badSends = channelSends.filter((s) => !hasGif(s.payload));
  assert.strictEqual(badSends.length, 0, `Nachrichten ohne GIF: ${badSends.length}`);
  const badDms = dms.filter((m) => !hasGif(m.payload));
  assert.strictEqual(badDms.length, 0, `DMs ohne GIF: ${badDms.length}`);
  ok(`${channelSends.length} Kanal-Nachrichten und ${dms.length} DMs geprueft: alle mit GIF`);
}

function finish(code) {
  global.setTimeout = realSetTimeout;
  try {
    fs.rmSync(gifFile, { force: true });
    fs.rmSync(dataDir, { recursive: true, force: true });
  } catch {}
  process.exit(code);
}

main()
  .then(() => {
    console.log('\nALLE MODULE OK');
    finish(0);
  })
  .catch((err) => {
    console.error('\nTEST FEHLGESCHLAGEN:', err);
    finish(1);
  });
