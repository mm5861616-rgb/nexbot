const fs = require('node:fs');
const path = require('node:path');
const { AttachmentBuilder } = require('discord.js');
const store = require('./store');
const { isPremiumGuild } = require('./premium');

/**
 * Eigenes Branding fuer Premium-Server: Logo und/oder GIF hochladen.
 * Die Dateien liegen im Datenordner unter branding/<serverId>/.
 * Logo: PNG, JPG oder WEBP (max. 2 MB). GIF: GIF (max. 8 MB).
 */
const LIMITS = {
  logo: {
    label: 'Logo',
    maxBytes: 2 * 1024 * 1024,
    exts: ['png', 'jpg', 'webp'],
  },
  gif: {
    label: 'GIF',
    maxBytes: 8 * 1024 * 1024,
    exts: ['gif'],
  },
};

function detectImage(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 12) return null;
  if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) return { ext: 'png', mime: 'image/png' };
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return { ext: 'jpg', mime: 'image/jpeg' };
  if (buf.subarray(0, 4).toString('ascii') === 'RIFF' && buf.subarray(8, 12).toString('ascii') === 'WEBP') return { ext: 'webp', mime: 'image/webp' };
  const head = buf.subarray(0, 6).toString('ascii');
  if (head === 'GIF87a' || head === 'GIF89a') return { ext: 'gif', mime: 'image/gif' };
  return null;
}

function brandingDir(guildId) {
  return path.join(store.dataDir, 'branding', String(guildId));
}

function cleanFileName(name) {
  const s = String(name || '');
  return /^[a-z0-9][a-z0-9._-]*$/i.test(s) ? s : null;
}

function filePath(guildId, kind) {
  if (!LIMITS[kind]) return null;
  const g = store.getGuild(guildId);
  const name = cleanFileName(g.branding && g.branding[`${kind}File`]);
  if (!name) return null;
  const p = path.join(brandingDir(guildId), name);
  try {
    if (fs.statSync(p).isFile()) return p;
  } catch {}
  return null;
}

function fileInfo(guildId, kind) {
  const p = filePath(guildId, kind);
  if (!p) return null;
  const g = store.getGuild(guildId);
  return {
    path: p,
    ext: path.extname(p).slice(1).toLowerCase(),
    updatedAt: (g.branding && g.branding[`${kind}UpdatedAt`]) || 0,
  };
}

/** Logo/GIF nur zurueckgeben, wenn der Server Premium hat. */
function brandingInfo(guildId) {
  if (!isPremiumGuild(guildId)) return { logo: null, gif: null };
  return { logo: fileInfo(guildId, 'logo'), gif: fileInfo(guildId, 'gif') };
}

function isBrandingActive(guildId) {
  return isPremiumGuild(guildId);
}

function saveBranding(guildId, kind, buffer) {
  const limit = LIMITS[kind];
  if (!limit) throw new Error('Unbekannter Branding-Typ.');
  if (!Buffer.isBuffer(buffer) || !buffer.length) throw new Error('Die Datei ist leer.');
  if (buffer.length > limit.maxBytes) {
    throw new Error(`${limit.label} ist zu groß (max. ${Math.round(limit.maxBytes / (1024 * 1024))} MB).`);
  }
  const detected = detectImage(buffer);
  if (!detected) {
    throw new Error(kind === 'gif' ? 'Bitte eine echte GIF-Datei hochladen.' : 'Bitte ein Bild als PNG, JPG oder WEBP hochladen.');
  }
  if (!limit.exts.includes(detected.ext)) {
    throw new Error(
      kind === 'gif'
        ? 'Für die GIF bitte eine .gif-Datei hochladen.'
        : 'Für das Logo bitte PNG, JPG oder WEBP hochladen (keine GIF).',
    );
  }
  const g = store.getGuild(guildId);
  if (!g.branding || typeof g.branding !== 'object') {
    g.branding = { logoFile: null, gifFile: null, logoUpdatedAt: 0, gifUpdatedAt: 0 };
  }
  const dir = brandingDir(guildId);
  fs.mkdirSync(dir, { recursive: true });
  // Alte Dateien desselben Typs entfernen (Logo kann z. B. vorher PNG und jetzt JPG sein).
  for (const old of fs.readdirSync(dir)) {
    if (kind === 'logo' ? old.startsWith('logo.') : old === 'gif.gif') {
      try {
        fs.rmSync(path.join(dir, old), { force: true });
      } catch {}
    }
  }
  const fileName = kind === 'logo' ? `logo.${detected.ext}` : 'gif.gif';
  fs.writeFileSync(path.join(dir, fileName), buffer);
  g.branding[`${kind}File`] = fileName;
  g.branding[`${kind}UpdatedAt`] = Date.now();
  store.save();
  return g.branding;
}

function deleteBranding(guildId, kind) {
  if (!LIMITS[kind]) throw new Error('Unbekannter Branding-Typ.');
  const g = store.getGuild(guildId);
  const dir = brandingDir(guildId);
  try {
    for (const old of fs.readdirSync(dir)) {
      if (kind === 'logo' ? old.startsWith('logo.') : old === 'gif.gif') {
        fs.rmSync(path.join(dir, old), { force: true });
      }
    }
  } catch {}
  if (g.branding) {
    g.branding[`${kind}File`] = null;
    g.branding[`${kind}UpdatedAt`] = 0;
  }
  store.save();
}

function attachmentName(kind, info) {
  return kind === 'logo' ? `branding-logo.${info.ext}` : 'branding.gif';
}

/**
 * Anhang fuer normale Nachrichten: eigene GIF zuerst, sonst eigenes Logo.
 * null = Standard-GIF von NexBot verwenden.
 */
function brandingAttachment(guildId) {
  const info = brandingInfo(guildId);
  if (info.gif) {
    const name = attachmentName('gif', info.gif);
    return { attachment: new AttachmentBuilder(info.gif.path, { name }), url: `attachment://${name}`, kind: 'gif' };
  }
  if (info.logo) {
    const name = attachmentName('logo', info.logo);
    return { attachment: new AttachmentBuilder(info.logo.path, { name }), url: `attachment://${name}`, kind: 'logo' };
  }
  return null;
}

/** Logo fuer das Verifizierungs-Panel (auch wenn zusaetzlich eine GIF existiert). */
function logoAttachment(guildId) {
  const info = brandingInfo(guildId);
  if (!info.logo) return null;
  const name = attachmentName('logo', info.logo);
  return { attachment: new AttachmentBuilder(info.logo.path, { name }), url: `attachment://${name}` };
}

/** Angaben fuer das Dashboard. */
function summary(guildId) {
  const active = isPremiumGuild(guildId);
  const info = active ? brandingInfo(guildId) : { logo: null, gif: null };
  return {
    logo: !!info.logo,
    gif: !!info.gif,
    logoUrl: info.logo ? `/api/guilds/${encodeURIComponent(guildId)}/branding/logo?v=${info.logo.updatedAt}` : null,
    gifUrl: info.gif ? `/api/guilds/${encodeURIComponent(guildId)}/branding/gif?v=${info.gif.updatedAt}` : null,
    logoUpdatedAt: info.logo ? info.logo.updatedAt : null,
    gifUpdatedAt: info.gif ? info.gif.updatedAt : null,
  };
}

module.exports = {
  LIMITS,
  detectImage,
  isBrandingActive,
  brandingInfo,
  brandingAttachment,
  logoAttachment,
  fileInfo,
  saveBranding,
  deleteBranding,
  summary,
};
