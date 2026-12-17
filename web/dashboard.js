/* NexBot Dashboard – alle Module im Browser verwalten */
(function () {
  'use strict';

  const state = { me: null, guildId: null, data: null, page: 'overview', perms: new Set(), staff: null, botMissing: false, guildName: '' };
  const nf = new Intl.NumberFormat('de-DE');

  const NAV = [
    { group: 'Server', items: ['overview', 'welcome', 'tickets', 'support', 'team', 'verification', 'protection', 'moderation'] },
    { group: 'Community', items: ['suggestions', 'giveaways', 'serverstats', 'privatevoice', 'rewards', 'news', 'social'] },
    { group: 'Sonstiges', items: ['say', 'register', 'logging', 'branding', 'premium'] },
    { group: 'Administration', items: ['staff'] },
  ];

  const META = {
    overview: { title: 'Übersicht', icon: '📊', desc: 'Alles Wichtige auf einen Blick.' },
    welcome: { title: 'Willkommen', icon: '👋', desc: 'Begrüße neue Mitglieder, verabschiede alte und vergib automatisch eine Rolle.' },
    tickets: { title: 'Tickets', icon: '🎫', desc: 'Ticket-Panel, Kategorien, Support-Rolle und Transcripts.' },
    support: { title: 'Support', icon: '🎧', desc: 'Sprach-Support mit Warteraum: Mitglieder warten, das Team holt sie ab.' },
    team: { title: 'Teamverwaltung', icon: '🧑‍💼', desc: 'Bewerbungssystem mit eigenen Fragen und Bewertungs-Kanal.' },
    verification: { title: 'Verifizierung', icon: '✅', desc: 'Mitglieder bestätigen per Button und bekommen eine Rolle.' },
    protection: { title: 'Server-Schutz', icon: '🛡️', desc: 'Raid-Erkennung, Join Gate, Honeypot und Notfall-Lockdown.' },
    moderation: { title: 'Moderation', icon: '🔨', desc: 'Warnstufen und letzte Fälle im Überblick.' },
    suggestions: { title: 'Vorschläge', icon: '💡', desc: 'Vorschläge mit Abstimmung in einem Kanal.' },
    giveaways: { title: 'Giveaways', icon: '🎉', desc: 'Laufende und beendete Giveaways.' },
    serverstats: { title: 'Server-Statistiken', icon: '📈', desc: 'Mitgliederzahl automatisch als Kanalname aktuell halten.' },
    privatevoice: { title: 'Private Sprachkanäle', icon: '🔊', desc: 'Mitglieder erstellen eigene Sprachkanäle über einen Hub-Kanal.' },
    rewards: { title: 'Rewards', icon: '🏅', desc: 'Rolle als Belohnung für Text im Discord-Status.' },
    news: { title: 'Neuigkeiten', icon: '📰', desc: 'Ankündigungen planen und in einen Kanal senden.' },
    social: { title: 'Social Media', icon: '📺', desc: 'YouTube- und Twitch-Benachrichtigungen.' },
    register: { title: 'Registrierung', icon: '🪪', desc: 'Mitglieder registrieren sich mit Namen und bekommen eine Rolle.' },
    logging: { title: 'Logging', icon: '📋', desc: 'Mitglieder-, Nachrichten- und Moderations-Logs in einem Kanal.' },
    say: { title: 'Nachricht senden', icon: '💬', desc: 'Schreibe eine Nachricht als NexBot und sieh vorher, wie sie im Chat aussieht.' },
    branding: { title: 'Branding', icon: '🎨', desc: 'Eigenes Logo und eigene GIF für Nachrichten und Verifizierung (Premium).' },
    premium: { title: 'Premium', icon: '⭐', desc: 'Premium-Status und freigeschaltete Funktionen.' },
    staff: { title: 'Rollen & Rechte', icon: '👑', desc: 'Dashboard-Rollen erstellen, Rechte festlegen und an Discord-Nutzer vergeben.' },
  };

  const FORMS = {
    welcome: {
      fields: [
        { key: 'channelId', label: 'Willkommens-Kanal', type: 'channel', kind: 'text' },
        { key: 'leaveChannelId', label: 'Abschieds-Kanal', type: 'channel', kind: 'text' },
        { key: 'autoroleId', label: 'Auto-Rolle', type: 'role' },
        { key: 'title', label: 'Titel', type: 'text', max: 256, placeholder: '👋 Willkommen auf {server}!' },
        { key: 'text', label: 'Text', type: 'textarea', max: 2000, placeholder: 'Hey {user}, schön, dass du da bist!', hint: 'Platzhalter: {user}, {name}, {server}, {count}', full: true },
      ],
    },
    logging: {
      fields: [{ key: 'channelId', label: 'Log-Kanal', type: 'channel', kind: 'text', hint: 'Dorthin gehen Mitglieder-, Nachrichten- und Moderations-Logs.' }],
    },
    suggestions: {
      fields: [{ key: 'channelId', label: 'Vorschlags-Kanal', type: 'channel', kind: 'text', hint: 'Vorschläge werden dort mit 👍/👎 und Thread gepostet.' }],
    },
    register: {
      fields: [
        { key: 'roleId', label: 'Registrierungs-Rolle', type: 'role', hint: 'Wird nach der Registrierung vergeben.' },
        { key: 'text', label: 'Panel-Text', type: 'textarea', max: 2000, full: true, placeholder: 'Klicke auf Registrieren, um deinen Namen festzulegen.' },
      ],
      panel: 'register',
    },
    verification: {
      fields: [
        { key: 'roleId', label: 'Verifizierungs-Rolle', type: 'role', hint: 'Leer lassen = Verifizierung aus.' },
        { key: 'unverifiedRoleId', label: 'Unverifiziert-Rolle (optional)', type: 'role' },
        { key: 'text', label: 'Panel-Text', type: 'textarea', max: 2000, full: true, placeholder: 'Klicke auf den Button unten, um dich zu verifizieren.' },
      ],
      panel: 'verification',
    },
    support: {
      fields: [
        { key: 'waitingChannelId', label: 'Warteraum (Sprachkanal)', type: 'channel', kind: 'voice' },
        { key: 'teamRoleId', label: 'Team-Rolle', type: 'role' },
        { key: 'categoryId', label: 'Kategorie für Support-Kanäle', type: 'channel', kind: 'category' },
      ],
    },
    privatevoice: {
      fields: [
        { key: 'hubChannelId', label: 'Hub-Kanal (Sprachkanal)', type: 'channel', kind: 'voice', hint: 'Wer den Hub betritt, bekommt einen eigenen Sprachkanal.' },
        { key: 'name', label: 'Namens-Präfix', type: 'text', max: 80, placeholder: 'Privat' },
        { key: 'categoryId', label: 'Kategorie für private Kanäle', type: 'channel', kind: 'category' },
      ],
    },
    tickets: {
      fields: [
        { key: 'supportRoleId', label: 'Support-Rolle', type: 'role' },
        { key: 'categoryId', label: 'Kategorie für Ticket-Kanäle', type: 'channel', kind: 'category' },
        { key: 'title', label: 'Panel-Titel', type: 'text', max: 256, placeholder: '🎫 Support-Tickets' },
        { key: 'text', label: 'Panel-Text', type: 'textarea', max: 2000, full: true, placeholder: 'Wähle unten eine Kategorie aus, um ein Ticket zu öffnen.' },
      ],
      panel: 'ticket',
      extra: 'ticketCategories',
    },
    team: {
      fields: [
        { key: 'roleId', label: 'Team-Rolle', type: 'role' },
        { key: 'application.reviewChannelId', cfgKey: 'team.reviewChannelId', label: 'Bewertungs-Kanal', type: 'channel', kind: 'text', hint: 'Hier landen neue Bewerbungen mit Annehmen/Ablehnen-Buttons.' },
      ],
      panel: 'team',
      extra: 'teamQuestions',
    },
  };

  const DEFAULT_QUESTIONS = [
    'Wie alt bist du und wie sollen wir dich nennen?',
    'Warum möchtest du ins Team?',
    'Wie viel Zeit hast du pro Woche?',
    'Welche Erfahrung bringst du mit?',
    'Was macht dich zu einem guten Teammitglied?',
  ];

  /* --------------------------- Helfer --------------------------- */

  const $ = (id) => document.getElementById(id);

  function can(perm) {
    if (!perm) return true;
    return state.perms.has(perm);
  }

  function pageAllowed(page) {
    if (page === 'overview' || page === 'premium') return true;
    if (page === 'staff') return !!state.me?.canStaff;
    return can(page);
  }

  function esc(v) {
    return String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }

  function getPath(obj, path) {
    return path.split('.').reduce((o, k) => (o == null ? undefined : o[k]), obj);
  }

  function setPath(obj, path, value) {
    const keys = path.split('.');
    let cur = obj;
    for (let i = 0; i < keys.length - 1; i++) {
      if (!cur[keys[i]] || typeof cur[keys[i]] !== 'object') cur[keys[i]] = {};
      cur = cur[keys[i]];
    }
    cur[keys[keys.length - 1]] = value;
  }

  function fmtDate(ms) {
    if (!ms) return '—';
    try {
      return new Date(ms).toLocaleString('de-DE', { dateStyle: 'short', timeStyle: 'short' });
    } catch {
      return '—';
    }
  }

  function toast(msg, ok = true) {
    const el = $('toast');
    el.textContent = msg;
    el.className = `toast show ${ok ? 'ok' : 'err'}`;
    clearTimeout(toast._t);
    toast._t = setTimeout(() => {
      el.className = 'toast';
    }, 3600);
  }

  async function api(path, opts = {}) {
    const res = await fetch(path, {
      method: opts.method || 'GET',
      headers: opts.body ? { 'Content-Type': 'application/json' } : undefined,
      body: opts.body ? JSON.stringify(opts.body) : undefined,
      credentials: 'same-origin',
    });
    let data = null;
    try {
      data = await res.json();
    } catch {}
    if (res.status === 401) {
      location.href = '/auth/login';
      throw new Error('Nicht angemeldet.');
    }
    if (!res.ok) throw new Error((data && data.error) || `Fehler ${res.status}`);
    return data || {};
  }

  async function run(btn, fn) {
    if (btn) btn.disabled = true;
    try {
      await fn();
    } catch (err) {
      toast(err.message || 'Etwas ist schiefgelaufen.', false);
    } finally {
      if (btn) btn.disabled = false;
    }
  }

  function channelName(id) {
    if (!id) return null;
    const c = state.data?.channels.find((x) => x.id === id);
    return c ? (c.type === 4 ? `📁 ${c.name}` : `#${c.name}`) : `\`${id}\``;
  }

  function roleName(id) {
    if (!id) return null;
    const r = state.data?.roles.find((x) => x.id === id);
    return r ? `@${r.name}` : `\`${id}\``;
  }

  /* --------------------------- Formulare --------------------------- */

  function channelOptions(selected, kind) {
    const types = { text: [0, 5], voice: [2, 13], category: [4] }[kind] || [0, 5];
    const list = state.data.channels.filter((c) => types.includes(c.type));
    const icon = (t) => ({ 0: '#', 5: '📢', 2: '🔊', 13: '🎙️', 4: '📁' }[t] || '#');
    const opts = [`<option value="">— Aus —</option>`];
    for (const c of list) {
      opts.push(`<option value="${esc(c.id)}" ${c.id === selected ? 'selected' : ''}>${icon(c.type)} ${esc(c.name)}</option>`);
    }
    return opts.join('');
  }

  function roleOptions(selected) {
    const opts = [`<option value="">— Aus —</option>`];
    for (const r of state.data.roles) {
      opts.push(`<option value="${esc(r.id)}" ${r.id === selected ? 'selected' : ''}>@${esc(r.name)}</option>`);
    }
    return opts.join('');
  }

  function fieldValue(section, f) {
    return getPath(state.data.config, f.cfgKey || `${section}.${f.key}`);
  }

  function fieldHtml(f, val) {
    const id = `f-${f.key.replace(/[^a-zA-Z0-9]/g, '-')}`;
    const full = f.full || f.type === 'textarea' ? ' full' : '';
    let control;
    if (f.type === 'channel') control = `<select id="${id}" class="input">${channelOptions(val, f.kind)}</select>`;
    else if (f.type === 'role') control = `<select id="${id}" class="input">${roleOptions(val)}</select>`;
    else if (f.type === 'textarea') {
      control = `<textarea id="${id}" class="input" rows="4" maxlength="${f.max || 2000}" placeholder="${esc(f.placeholder || '')}">${esc(val || '')}</textarea>`;
    } else {
      control = `<input id="${id}" class="input" type="text" maxlength="${f.max || 256}" value="${esc(val || '')}" placeholder="${esc(f.placeholder || '')}">`;
    }
    return `<div class="field${full}"><label for="${id}">${esc(f.label)}</label>${control}${f.hint ? `<p class="hint">${esc(f.hint)}</p>` : ''}</div>`;
  }

  function card(title, desc, body) {
    return `<section class="card"><div class="card-head"><div><h3>${esc(title)}</h3>${desc ? `<p>${esc(desc)}</p>` : ''}</div></div>${body}</section>`;
  }

  function panelCardHtml(type) {
    const cfg = state.data.config;
    const info = {
      ticket: { title: 'Ticket-Panel senden', desc: 'Sendet das Panel mit dem Kategorie-Menü in einen Kanal. Ein vorhandenes Panel wird beim Speichern automatisch aktualisiert.', channel: cfg.tickets.panelChannelId },
      verification: { title: 'Verifizierungs-Panel senden', desc: 'Sendet das Panel mit dem Verifizieren-Button.', channel: cfg.verification.channelId, enabled: !!cfg.verification.roleId, note: 'Speichere zuerst eine Verifizierungs-Rolle.' },
      register: { title: 'Registrierungs-Panel senden', desc: 'Sendet das Panel mit dem Registrieren-Button.', channel: cfg.register.channelId, enabled: !!cfg.register.roleId, note: 'Speichere zuerst eine Registrierungs-Rolle.' },
      team: { title: 'Bewerbungs-Panel senden', desc: 'Sendet das Panel mit dem Bewerben-Button.', channel: cfg.team.panelChannelId, enabled: !!cfg.team.roleId, note: 'Speichere zuerst eine Team-Rolle.' },
    }[type];
    const enabled = info.enabled !== false;
    return `<section class="card panel-send"><div><h3>${info.title}</h3><p class="muted">${info.desc}${enabled ? '' : ` ${info.note}`}</p></div>
      <div class="row">
        <select id="panel-ch-${type}" class="input" ${enabled ? '' : 'disabled'}>${channelOptions(info.channel || '', 'text')}</select>
        <button class="btn btn-primary" type="button" data-action="panel-send" data-type="${type}" ${enabled ? '' : 'disabled'}>Panel senden</button>
      </div>
    </section>`;
  }

  function collectForm(section) {
    const form = FORMS[section];
    const out = {};
    for (const f of form.fields) {
      const el = $(`f-${f.key.replace(/[^a-zA-Z0-9]/g, '-')}`);
      if (!el) continue;
      const v = el.value.trim();
      setPath(out, f.key, v === '' ? null : v);
    }
    if (form.extra === 'ticketCategories') {
      out.categories = [...document.querySelectorAll('#cat-list [data-cat]')].map((el) => el.dataset.cat);
    }
    if (form.extra === 'teamQuestions') {
      out.application = out.application || {};
      out.application.questions = [0, 1, 2, 3, 4].map((i) => ($(`q-${i}`)?.value || '').trim()).filter(Boolean);
    }
    return out;
  }

  function categoriesEditor(cats) {
    const chips = (cats || []).map((c) => `<span class="chip-edit" data-cat="${esc(c)}">${esc(c)}<button type="button" data-action="cat-remove" title="Entfernen">×</button></span>`).join('');
    return `<div class="field full" style="margin-top:16px"><label>Ticket-Kategorien</label><div class="chip-list" id="cat-list">${chips}</div>
      <div class="inline-add"><input id="cat-input" class="input" type="text" maxlength="100" placeholder="Neue Kategorie, z. B. Support"><button class="btn btn-ghost" type="button" data-action="cat-add">Hinzufügen</button></div>
      <p class="hint">Bis zu 25 Kategorien. Die Reihenfolge entspricht dem Menü im Panel.</p></div>`;
  }

  function questionsEditor(qs) {
    const list = qs && qs.length ? qs.slice(0, 5) : [];
    const inputs = [0, 1, 2, 3, 4]
      .map((i) => `<div class="field full"><label for="q-${i}">Frage ${i + 1}</label><input id="q-${i}" class="input" type="text" maxlength="200" value="${esc(list[i] || '')}" placeholder="${esc(DEFAULT_QUESTIONS[i])}"></div>`)
      .join('');
    return `<div class="form-grid" style="margin-top:16px">${inputs}</div><p class="hint" style="margin-top:8px">Leere Felder nutzen die Standard-Frage.</p>`;
  }

  /* --------------------------- Seiten --------------------------- */

  function setHeader(page) {
    const meta = META[page];
    $('page-title').textContent = `${meta.icon} ${meta.title}`;
    $('page-desc').textContent = meta.desc;
  }

  function renderPage() {
    const page = state.page;
    setHeader(page);
    const box = document.querySelector('#content .content-inner');
    if (state.botMissing) {
      $('page-title').textContent = `🤖 ${state.guildName || 'Server'} – Bot fehlt`;
      $('page-desc').textContent = 'NexBot ist noch nicht auf diesem Server.';
      const link = state.me.guilds.find((g) => g.id === state.guildId)?.inviteUrl || state.me.inviteUrl || '';
      box.innerHTML = `<section class="card empty"><div class="big">🔌</div><h3>NexBot ist nicht auf diesem Server</h3><p>Lade NexBot zuerst auf <strong>${esc(state.guildName || 'diesen Server')}</strong> ein. Danach kannst du hier alle Module einstellen.</p>${
        link
          ? `<div class="form-actions" style="justify-content:center"><a class="btn btn-primary" href="${esc(link)}" target="_blank" rel="noopener">Bot einladen</a></div>`
          : '<p class="hint" style="margin-top:10px">DISCORD_CLIENT_ID in der .env eintragen, um den Einladungslink zu aktivieren.</p>'
      }</section>`;
      $('content').scrollTop = 0;
      return;
    }
    if (!state.data) return;
    let html = '';
    if (!pageAllowed(page)) {
      box.innerHTML = `<section class="card empty"><div class="big">🔒</div><h3>Keine Berechtigung</h3><p>Deine Rolle hat keinen Zugriff auf diesen Bereich.</p><div class="form-actions" style="justify-content:center"><button class="btn btn-primary" type="button" data-nav="overview">Zur Übersicht</button></div></section>`;
      $('content').scrollTop = 0;
      return;
    }
    if (page === 'staff') html = renderRoles();
    else if (page === 'overview') html = renderOverview();
    else if (page === 'tickets') html = renderTickets();
    else if (page === 'team') html = renderTeam();
    else if (page === 'protection') html = renderProtection();
    else if (page === 'moderation') html = renderModeration();
    else if (page === 'giveaways') html = renderGiveaways();
    else if (page === 'serverstats') html = renderServerstats();
    else if (page === 'rewards') html = renderRewards();
    else if (page === 'news') html = renderNews();
    else if (page === 'social') html = renderSocial();
    else if (page === 'premium') html = renderPremium();
    else if (page === 'branding') html = renderBranding();
    else if (page === 'say') html = renderSay();
    else if (page === 'verification') html = renderFormPage('verification');
    else if (FORMS[page]) html = renderFormPage(page);
    box.innerHTML = html;
    $('content').scrollTop = 0;
  }

  function renderOverview() {
    const d = state.data;
    const cfg = d.config;
    const c = cfg.counts;
    const prem = d.premium;
    const premSub = prem.source === 'env' ? 'Über .env (dauerhaft)' : prem.active ? (prem.until ? `Bis ${fmtDate(prem.until)}` : 'Dauerhaft') : 'Nur Basis-Module';

    let stats = `<div class="stat-grid">
      <div class="stat"><span>Mitglieder</span><strong>${nf.format(d.guild.memberCount || 0)}</strong><small>${esc(d.guild.name)}</small></div>`;
    if (c.ticketsOpen !== undefined) {
      stats += `<div class="stat"><span>Offene Tickets</span><strong>${c.ticketsOpen}</strong><small>${c.ticketsClosed} geschlossen · ${c.ticketsBlocked} gesperrt</small></div>`;
    }
    if (c.teamOpen !== undefined) {
      stats += `<div class="stat"><span>Offene Bewerbungen</span><strong>${c.teamOpen}</strong><small>${c.teamWarnings} Team-Verwarnungen</small></div>`;
    }
    stats += `<div class="stat ${prem.active ? 'ok' : ''}"><span>Premium</span><strong>${prem.active ? '⭐ Aktiv' : 'Kein Premium'}</strong><small>${esc(premSub)}</small></div></div>`;

    const modules = moduleStatuses(cfg, c, can);
    const grid = `<div class="module-grid">${modules
      .map((m) => `<button class="module-card" type="button" data-nav="${m.page}"><strong><span class="status-dot ${m.active ? 'on' : 'off'}"></span>${m.icon} ${esc(m.title)}</strong><small>${esc(m.info)}</small></button>`)
      .join('')}</div>`;

    let html = stats + card('Module', 'Klicke ein Modul an, um es einzustellen.', grid);
    if (can('moderation') && cfg.moderation) {
      const cases = cfg.moderation.recentCases || [];
      const casesBody = cases.length ? casesTable(cases) : '<p class="muted">Noch keine Fälle.</p>';
      html += card('Letzte Moderations-Fälle', `${cfg.moderation.caseCount} Fälle insgesamt${cfg.moderation.tempBanCount ? ` · ${cfg.moderation.tempBanCount} aktive Temp-Banns` : ''}`, casesBody);
    }
    return html;
  }

  function moduleStatuses(cfg, c, can) {
    const list = [];
    const add = (page, icon, title, fn) => {
      if (!can(page)) return;
      const entry = fn();
      list.push({ page, icon, title, active: !!entry.active, info: entry.info });
    };
    add('welcome', '👋', 'Willkommen', () => ({ active: !!cfg.welcome.channelId, info: cfg.welcome.channelId ? `Kanal ${channelName(cfg.welcome.channelId)}` : 'Aus' }));
    add('tickets', '🎫', 'Tickets', () => ({ active: !!(cfg.tickets.supportRoleId || cfg.tickets.panelChannelId), info: `${c.ticketsOpen} offen · ${cfg.tickets.categories.length} Kategorien` }));
    add('support', '🎧', 'Support', () => ({ active: !!cfg.support.waitingChannelId, info: cfg.support.waitingChannelId ? `Warteraum ${channelName(cfg.support.waitingChannelId)}` : 'Aus' }));
    add('team', '🧑‍💼', 'Team', () => ({ active: !!(cfg.team.roleId && cfg.team.reviewChannelId), info: `${c.teamOpen ?? 0} offene Bewerbungen` }));
    add('verification', '✅', 'Verifizierung', () => ({ active: !!cfg.verification.roleId, info: cfg.verification.roleId ? `Rolle ${roleName(cfg.verification.roleId)}` : 'Aus' }));
    add('protection', '🛡️', 'Server-Schutz', () => {
      const p = cfg.protection;
      return {
        active: !!(p.raid.enabled || p.joingate.enabled || p.honeypotChannelId || p.lockdown),
        info: p.lockdown ? '🔒 Lockdown aktiv' : p.raid.enabled ? 'Raid-Erkennung aktiv' : p.joingate.enabled ? 'Join Gate aktiv' : p.honeypotChannelId ? 'Honeypot aktiv' : 'Aus',
      };
    });
    add('suggestions', '💡', 'Vorschläge', () => ({ active: !!cfg.suggestions.channelId, info: cfg.suggestions.channelId ? `Kanal ${channelName(cfg.suggestions.channelId)}` : 'Aus' }));
    add('giveaways', '🎉', 'Giveaways', () => ({ active: cfg.giveaways.some((g) => !g.ended && (!g.endsAt || g.endsAt > Date.now())), info: `${cfg.giveaways.filter((g) => !g.ended).length} aktiv` }));
    add('serverstats', '📈', 'Server-Statistiken', () => ({ active: !!cfg.serverstats.categoryId, info: cfg.serverstats.categoryId ? `${Object.keys(cfg.serverstats.channels || {}).length} Zähler` : 'Nicht eingerichtet' }));
    add('privatevoice', '🔊', 'Private Voice', () => ({ active: !!cfg.privatevoice.hubChannelId, info: cfg.privatevoice.hubChannelId ? `Hub ${channelName(cfg.privatevoice.hubChannelId)}` : 'Aus' }));
    add('rewards', '🏅', 'Rewards', () => ({ active: cfg.rewards.length > 0, info: `${cfg.rewards.length} Regeln` }));
    add('news', '📰', 'Neuigkeiten', () => ({ active: cfg.news.length > 0, info: `${cfg.news.length} geplant` }));
    add('social', '📺', 'Social Media', () => ({ active: cfg.social.youtube.length + cfg.social.twitch.length > 0, info: `${cfg.social.youtube.length} YouTube · ${cfg.social.twitch.length} Twitch` }));
    add('register', '🪪', 'Registrierung', () => ({ active: !!cfg.register.roleId, info: cfg.register.roleId ? `Rolle ${roleName(cfg.register.roleId)}` : 'Aus' }));
    add('logging', '📋', 'Logging', () => ({ active: !!cfg.logging.channelId, info: cfg.logging.channelId ? `Kanal ${channelName(cfg.logging.channelId)}` : 'Aus' }));
    return list;
  }

  function casesTable(cases) {
    return `<div class="table-wrap"><table class="table"><thead><tr><th>Fall</th><th>Typ</th><th>Mitglied</th><th>Moderator</th><th>Grund</th><th>Datum</th></tr></thead><tbody>${cases
      .map(
        (c) => `<tr><td><code>${esc(c.id || '—')}</code></td><td>${esc(c.type)}</td><td>${esc(c.userTag || '—')}</td><td>${esc(c.modId || '—')}</td><td class="wrap">${esc(c.reason || '—')}</td><td>${fmtDate(c.createdAt)}</td></tr>`,
      )
      .join('')}</tbody></table></div>`;
  }

  function renderFormPage(page) {
    const meta = META[page];
    const form = FORMS[page];
    const cfg = state.data.config;
    const fields = form.fields.map((f) => fieldHtml(f, fieldValue(page, f))).join('');
    let extra = '';
    if (form.extra === 'ticketCategories') extra = categoriesEditor(cfg.tickets.categories);
    if (form.extra === 'teamQuestions') extra = questionsEditor(cfg.team.questions);
    let html = card(
      'Einstellungen',
      '',
      `<div class="form-grid">${fields}</div>${extra}<div class="form-actions"><button class="btn btn-primary" type="button" data-action="save-form" data-section="${page}">Speichern</button></div>`,
    );
    if (form.panel) html += panelCardHtml(form.panel);
    if (page === 'verification') {
      html += card('Verifizierung', cfg.verification.roleId ? `Aktiv · Rolle ${roleName(cfg.verification.roleId)}` : 'Aus', `<div class="form-actions" style="margin-top:0"><button class="btn btn-danger" type="button" data-action="verif-disable">Verifizierung ausschalten</button></div>`);
    }
    return html;
  }

  function renderTickets() {
    const cfg = state.data.config;
    const c = cfg.counts;
    const form = FORMS.tickets;
    const fields = form.fields.map((f) => fieldHtml(f, fieldValue('tickets', f))).join('');
    const stats = `<div class="stat-grid">
      <div class="stat"><span>Offene Tickets</span><strong>${c.ticketsOpen}</strong></div>
      <div class="stat"><span>Geschlossene Tickets</span><strong>${c.ticketsClosed}</strong></div>
      <div class="stat"><span>Gesperrte Mitglieder</span><strong>${c.ticketsBlocked}</strong></div>
    </div>`;
    const tip = `<div class="notice info">Transcripts werden beim Schließen automatisch erstellt und an den Log-Kanal und den Ersteller geschickt. ${state.data.premium.active ? 'Mit Premium: bis zu 5000 Nachrichten.' : 'Ohne Premium: bis zu 500 Nachrichten.'}</div>`;
    return (
      stats +
      card(
        'Einstellungen',
        '',
        `<div class="form-grid">${fields}</div>${categoriesEditor(cfg.tickets.categories)}${tip}<div class="form-actions"><button class="btn btn-primary" type="button" data-action="save-form" data-section="tickets">Speichern</button></div>`,
      ) +
      panelCardHtml('ticket')
    );
  }

  function renderTeam() {
    const cfg = state.data.config;
    const form = FORMS.team;
    const fields = form.fields.map((f) => fieldHtml(f, fieldValue('team', f))).join('');
    let html = card(
      'Einstellungen',
      '',
      `<div class="form-grid">${fields}</div>${questionsEditor(cfg.team.questions)}<div class="form-actions"><button class="btn btn-primary" type="button" data-action="save-form" data-section="team">Speichern</button></div>`,
    );
    html += panelCardHtml('team');
    const apps = cfg.teamApplications;
    const body = apps.length
      ? `<div class="table-wrap"><table class="table"><thead><tr><th>ID</th><th>Bewerber</th><th>Status</th><th>Eingereicht</th></tr></thead><tbody>${apps
          .map((a) => `<tr><td><code>${esc(a.id)}</code></td><td>${esc(a.userTag || a.userId)}</td><td>${a.status === 'accepted' ? '✅ Angenommen' : a.status === 'rejected' ? '❌ Abgelehnt' : '🕒 Offen'}</td><td>${fmtDate(a.createdAt)}</td></tr>`)
          .join('')}</tbody></table></div>`
      : '<p class="muted">Noch keine Bewerbungen.</p>';
    html += card('Bewerbungen', `${cfg.counts.teamOpen} offen · ${cfg.counts.teamWarnings} Team-Verwarnungen`, body);
    return html;
  }

  function renderProtection() {
    const cfg = state.data.config;
    const p = cfg.protection;
    const raid = p.raid;
    const jg = p.joingate;
    let html = card(
      'Notfall-Lockdown',
      p.lockdown ? '🔒 Der Lockdown ist aktiv. Alle Textkanäle sind gesperrt.' : 'Sperrt alle Textkanäle sofort – zum Beispiel bei einem Raid oder Spam-Angriff.',
      `<div class="form-actions" style="margin-top:0">
        ${p.lockdown ? '<button class="btn btn-primary" type="button" data-action="protection-unlock">Lockdown beenden</button>' : '<button class="btn btn-danger" type="button" data-action="protection-lockdown">Lockdown aktivieren</button>'}
      </div>`,
    );

    html += card(
      'Raid-Erkennung',
      'Wenn viele Mitglieder in kurzer Zeit beitreten, reagiert NexBot automatisch.',
      `<div class="field" style="margin-bottom:12px"><label for="f-honeypotChannelId">Honeypot-Kanal</label><select id="f-honeypotChannelId" class="input">${channelOptions(p.honeypotChannelId, 'text')}</select><p class="hint">Jeder Mensch, der in diesen Kanal schreibt, wird sofort gebannt (Spam-Bots). Aus = kein Honeypot.</p></div>
      <div class="toggle-row"><div class="tl"><strong>Raid-Erkennung aktiv</strong><span>Automatische Aktion bei vielen Joins</span></div><label class="switch"><input type="checkbox" id="raid-enabled" ${raid.enabled ? 'checked' : ''}><span></span></label></div>
      <div class="form-grid" style="margin-top:14px">
        <div class="field"><label for="raid-joins">Joins bis Alarm</label><input id="raid-joins" class="input" type="number" min="2" max="50" value="${raid.joins}"></div>
        <div class="field"><label for="raid-seconds">Zeitfenster (Sekunden)</label><input id="raid-seconds" class="input" type="number" min="3" max="120" value="${raid.seconds}"></div>
        <div class="field full"><label for="raid-action">Aktion bei Raid</label><select id="raid-action" class="input">
          <option value="kick" ${raid.action === 'kick' ? 'selected' : ''}>Neue Mitglieder kicken</option>
          <option value="ban" ${raid.action === 'ban' ? 'selected' : ''}>Neue Mitglieder bannen</option>
          <option value="lockdown" ${raid.action === 'lockdown' ? 'selected' : ''}>Lockdown + kicken</option>
        </select></div>
      </div>`,
    );

    html += card(
      'Join Gate',
      'Entfernt verdächtige Konten direkt beim Beitritt.',
      `<div class="toggle-row"><div class="tl"><strong>Join Gate aktiv</strong><span>Prüft jedes neue Mitglied</span></div><label class="switch"><input type="checkbox" id="jg-enabled" ${jg.enabled ? 'checked' : ''}><span></span></label></div>
      <div class="toggle-row"><div class="tl"><strong>Bots kicken</strong><span>Neue Bots werden sofort entfernt</span></div><label class="switch"><input type="checkbox" id="jg-bots" ${jg.blockBots ? 'checked' : ''}><span></span></label></div>
      <div class="toggle-row"><div class="tl"><strong>Links im Namen kicken</strong><span>Konten mit Link im Anzeigenamen werden entfernt</span></div><label class="switch"><input type="checkbox" id="jg-links" ${jg.blockLinks ? 'checked' : ''}><span></span></label></div>
      <div class="form-grid" style="margin-top:14px">
        <div class="field"><label for="jg-age">Mindestalter des Kontos in Tagen (0 = aus)</label><input id="jg-age" class="input" type="number" min="0" max="365" value="${jg.minAgeDays}"></div>
      </div>
      <div class="form-actions"><button class="btn btn-primary" type="button" data-action="save-protection">Speichern</button></div>`,
    );
    return html;
  }

  function renderModeration() {
    const m = state.data.config.moderation;
    const levels = m.warnLevels.length
      ? `<div class="table-wrap"><table class="table"><thead><tr><th>Ab Warnungen</th><th>Aktion</th></tr></thead><tbody>${m.warnLevels
          .map((w) => `<tr><td>${esc(w.warns)}</td><td>${esc(w.label || w.action)}</td></tr>`)
          .join('')}</tbody></table></div>`
      : '<p class="muted">Keine Warnstufen eingerichtet.</p>';
    return (
      card('Warnstufen', 'Diese Stufen gelten automatisch, wenn ein Mitglied per /warn verwarnt wird.', levels) +
      card('Letzte Fälle', `${m.caseCount} Fälle insgesamt${m.tempBanCount ? ` · ${m.tempBanCount} aktive Temp-Banns` : ''}`, m.recentCases.length ? casesTable(m.recentCases) : '<p class="muted">Noch keine Fälle.</p>') +
      `<div class="notice info">Moderation läuft über Discord-Befehle wie <code>/warn</code>, <code>/ban</code>, <code>/mute</code> und <code>/clear</code>. Fälle und Logs siehst du hier.</div>`
    );
  }

  function renderGiveaways() {
    const cfg = state.data.config;
    const prem = state.data.premium;
    const items = cfg.giveaways;
    const body = items.length
      ? `<div class="table-wrap"><table class="table"><thead><tr><th>Preis</th><th>Kanal</th><th>Ende</th><th>Status</th><th>Gewinner</th></tr></thead><tbody>${items
          .map((g) => {
            const ended = g.ended || (g.endsAt && g.endsAt <= Date.now());
            return `<tr><td>${esc(g.title)}</td><td>${g.channelId ? esc(channelName(g.channelId)) : '—'}</td><td>${g.endsAt ? fmtDate(g.endsAt) : '—'}</td><td>${ended ? 'Beendet' : '🟢 Läuft'}</td><td>${g.winners}</td></tr>`;
          })
          .join('')}</tbody></table></div>`
      : '<p class="muted">Aktuell keine Giveaways.</p>';
    const note = prem.active
      ? '<div class="notice ok">⭐ Premium ist aktiv: Giveaways können mit eigenem Titel, Beschreibung, Farbe und Bild gestaltet werden (<code>/giveaway start</code> mit den Design-Optionen).</div>'
      : '<div class="notice warn">⭐ Giveaway-Design (Titel, Beschreibung, Farbe, Bild) ist eine Premium-Funktion. Ohne Premium startest du Giveaways mit <code>/giveaway start</code> im Standard-Design.</div>';
    return card('Giveaways', 'Neue Giveaways startest du in Discord mit /giveaway start.', body) + note;
  }

  function renderServerstats() {
    const cfg = state.data.config.serverstats;
    const count = Object.keys(cfg.channels || {}).length;
    return (
      card('Server-Statistiken', 'Die Zähler werden automatisch alle 6 Minuten aktualisiert.', `<div class="stat-grid"><div class="stat"><span>Kategorie</span><strong style="font-size:18px">${cfg.categoryId ? esc(channelName(cfg.categoryId)) : 'Nicht eingerichtet'}</strong></div><div class="stat"><span>Aktive Zähler</span><strong>${count}</strong></div></div>`) +
      `<div class="notice info">Einrichten oder ändern kannst du die Zähler in Discord mit <code>/serverstats setup</code>, <code>/serverstats counter</code> und <code>/serverstats disable</code>.</div>`
    );
  }

  function renderRewards() {
    const cfg = state.data.config;
    const list = cfg.rewards.length
      ? `<div class="table-wrap"><table class="table"><thead><tr><th>Rolle</th><th>Text im Status</th><th></th></tr></thead><tbody>${cfg.rewards
          .map((r) => `<tr><td>${esc(roleName(r.roleId))}</td><td><code>${esc(r.text)}</code></td><td><button class="btn btn-danger btn-sm" type="button" data-action="reward-remove" data-role="${esc(r.roleId)}">Entfernen</button></td></tr>`)
          .join('')}</tbody></table></div>`
      : '<p class="muted">Noch keine Reward-Regeln.</p>';
    const add = `<div class="form-grid">
      <div class="field"><label for="reward-role">Rolle</label><select id="reward-role" class="input">${roleOptions('')}</select></div>
      <div class="field"><label for="reward-text">Text im Status</label><input id="reward-text" class="input" type="text" maxlength="100" placeholder="z. B. nexbot"></div>
    </div><div class="form-actions"><button class="btn btn-primary" type="button" data-action="reward-add">Regel hinzufügen</button></div>`;
    return card('Reward-Regeln', 'Wer den Text im Discord-Status stehen hat, bekommt die Rolle automatisch.', list) + card('Neue Regel', '', add) + `<div class="notice info">Damit Rewards automatisch vergeben werden, muss <code>ENABLE_PRESENCE=true</code> in der <code>.env</code> stehen und der Presence-Intent im Discord Developer Portal aktiv sein.</div>`;
  }

  function renderNews() {
    const cfg = state.data.config;
    const list = cfg.news.length
      ? `<div class="table-wrap"><table class="table"><thead><tr><th>ID</th><th>Titel</th><th>Kanal</th><th>Ping</th><th>Geplant für</th><th></th></tr></thead><tbody>${cfg.news
          .map((n) => `<tr><td><code>#${esc(n.id)}</code></td><td>${esc(n.title)}</td><td>${esc(channelName(n.channelId))}</td><td>${n.roleId ? esc(roleName(n.roleId)) : '—'}</td><td>${fmtDate(n.sendAt)}</td><td><button class="btn btn-danger btn-sm" type="button" data-action="news-cancel" data-id="${esc(n.id)}">Absagen</button></td></tr>`)
          .join('')}</tbody></table></div>`
      : '<p class="muted">Keine geplanten Neuigkeiten.</p>';
    const form = `<div class="form-grid">
      <div class="field"><label for="news-channel">Kanal</label><select id="news-channel" class="input">${channelOptions('', 'text')}</select></div>
      <div class="field"><label for="news-when">Wann? (z. B. 2h, 1d oder 24.12.2026 18:00)</label><input id="news-when" class="input" type="text" placeholder="2h"></div>
      <div class="field full"><label for="news-title">Titel</label><input id="news-title" class="input" type="text" maxlength="256" placeholder="Update für den Server"></div>
      <div class="field full"><label for="news-text">Text</label><textarea id="news-text" class="input" rows="4" maxlength="2000" placeholder="Schreibe hier deine Ankündigung..."></textarea></div>
      <div class="field"><label for="news-role">Ping-Rolle (optional)</label><select id="news-role" class="input">${roleOptions('')}</select></div>
    </div><div class="form-actions"><button class="btn btn-primary" type="button" data-action="news-add">Neuigkeit planen</button></div>`;
    return card('Geplante Neuigkeiten', 'NexBot prüft alle 15 Sekunden, ob eine Neuigkeit fällig ist.', list) + card('Neue Neuigkeit', '', form);
  }

  function socialForm(platform) {
    if (platform === 'youtube') {
      return `<div class="form-grid">
        <div class="field"><label for="yt-id">YouTube-Kanal-ID</label><input id="yt-id" class="input" type="text" placeholder="UCxxxxxxxxxxxxxxxxxxxxxx" maxlength="64"><p class="hint">Die Kanal-ID findest du in der URL deines Kanals (beginnt meist mit UC).</p></div>
        <div class="field"><label for="yt-name">Anzeigename (optional)</label><input id="yt-name" class="input" type="text" maxlength="100"></div>
        <div class="field"><label for="yt-channel">Discord-Kanal</label><select id="yt-channel" class="input">${channelOptions('', 'text')}</select></div>
        <div class="field"><label for="yt-role">Ping-Rolle (optional)</label><select id="yt-role" class="input">${roleOptions('')}</select></div>
      </div><div class="form-actions"><button class="btn btn-primary" type="button" data-action="social-add" data-platform="youtube">YouTube-Abo hinzufügen</button></div>`;
    }
    return `<div class="form-grid">
      <div class="field"><label for="tw-login">Twitch-Name</label><input id="tw-login" class="input" type="text" placeholder="z. B. deinname" maxlength="25"></div>
      <div class="field"><label for="tw-name">Anzeigename (optional)</label><input id="tw-name" class="input" type="text" maxlength="100"></div>
      <div class="field"><label for="tw-channel">Discord-Kanal</label><select id="tw-channel" class="input">${channelOptions('', 'text')}</select></div>
      <div class="field"><label for="tw-role">Ping-Rolle (optional)</label><select id="tw-role" class="input">${roleOptions('')}</select></div>
    </div><div class="form-actions"><button class="btn btn-primary" type="button" data-action="social-add" data-platform="twitch">Twitch-Abo hinzufügen</button></div>`;
  }

  function renderSocial() {
    const cfg = state.data.config;
    const yt = cfg.social.youtube.length
      ? `<div class="table-wrap"><table class="table"><thead><tr><th>Kanal</th><th>Discord-Kanal</th><th>Ping</th><th></th></tr></thead><tbody>${cfg.social.youtube
          .map((s) => `<tr><td>${esc(s.name)}<br><small class="muted"><code>${esc(s.ytChannelId)}</code></small></td><td>${esc(channelName(s.discordChannelId))}</td><td>${s.pingRoleId ? esc(roleName(s.pingRoleId)) : '—'}</td><td><button class="btn btn-danger btn-sm" type="button" data-action="social-remove" data-platform="youtube" data-id="${esc(s.ytChannelId)}">Entfernen</button></td></tr>`)
          .join('')}</tbody></table></div>`
      : '<p class="muted">Keine YouTube-Abos.</p>';
    const twList = cfg.social.twitch.length
      ? `<div class="table-wrap"><table class="table"><thead><tr><th>Streamer</th><th>Discord-Kanal</th><th>Ping</th><th>Status</th><th></th></tr></thead><tbody>${cfg.social.twitch
          .map((s) => `<tr><td>${esc(s.name)}<br><small class="muted"><code>${esc(s.login)}</code></small></td><td>${esc(channelName(s.discordChannelId))}</td><td>${s.pingRoleId ? esc(roleName(s.pingRoleId)) : '—'}</td><td>${s.isLive ? '🔴 Live' : 'Offline'}</td><td><button class="btn btn-danger btn-sm" type="button" data-action="social-remove" data-platform="twitch" data-id="${esc(s.login)}">Entfernen</button></td></tr>`)
          .join('')}</tbody></table></div>`
      : '<p class="muted">Keine Twitch-Abos.</p>';
    const twWarn = cfg.social.twitchConfigured ? '' : '<div class="notice warn">Twitch ist noch nicht eingerichtet. Trage <code>TWITCH_CLIENT_ID</code> und <code>TWITCH_CLIENT_SECRET</code> in die <code>.env</code> ein und starte NexBot neu.</div>';
    return (
      card('YouTube-Abos', 'Neue Videos werden alle 5 Minuten geprüft.', yt) +
      card('YouTube-Abo hinzufügen', '', socialForm('youtube')) +
      card('Twitch-Abos', 'Livegänge werden alle 5 Minuten geprüft.', twList) +
      card('Twitch-Abo hinzufügen', '', twWarn + socialForm('twitch'))
    );
  }

  function sayChannels() {
    return state.data.channels.filter((c) => [0, 5].includes(c.type));
  }

  function sayImageUrl() {
    const b = state.data.branding || {};
    return b.gifUrl || b.logoUrl || '/branding-default.gif';
  }

  function renderSay() {
    const channels = sayChannels();
    const first = channels[0]?.id || '';
    const options = channels.length
      ? channels.map((c) => `<option value="${esc(c.id)}">${c.type === 5 ? '📢' : '#'} ${esc(c.name)}</option>`).join('')
      : '<option value="">Kein Textkanal vorhanden</option>';
    const img = sayImageUrl();
    const form = card(
      'Nachricht schreiben',
      'Die Nachricht wird als NexBot in den gewählten Kanal gesendet.',
      `<div class="form-grid">
        <div class="field"><label for="say-channel">Kanal</label><select id="say-channel" class="input" ${channels.length ? '' : 'disabled'}>${options}</select></div>
        <div class="field full"><label for="say-text">Nachricht</label><textarea id="say-text" class="input" rows="5" maxlength="2000" placeholder="Schreibe hier deine Nachricht..."></textarea><p class="hint"><span id="say-count">0</span>/2000 Zeichen · Platzhalter und Emojis funktionieren wie in Discord.</p></div>
      </div>
      <div class="form-actions"><button class="btn btn-primary" type="button" data-action="say-send" ${channels.length ? '' : 'disabled'}>Nachricht senden</button></div>`,
    );
    const channelLabel = first ? `#${channels[0].name}` : '—';
    const preview = card(
      'Vorschau im Chat',
      'So sieht deine Nachricht in Discord aus.',
      `<div class="dc-preview">
        <div class="dc-msg">
          <img class="dc-avatar" src="/logo.webp" alt="NexBot">
          <div class="dc-body">
            <div class="dc-head"><span class="dc-name">NexBot</span><span class="dc-bot">BOT</span><span class="dc-time">Heute · <span id="say-preview-channel">${esc(channelLabel)}</span></span></div>
            <div class="dc-text dc-placeholder" id="say-preview-text">Deine Nachricht erscheint hier…</div>
            <div class="dc-embed"><img src="${esc(img)}" alt="Branding"></div>
          </div>
        </div>
      </div>`,
    );
    return form + preview;
  }

  function discordText(value) {
    let s = esc(value);
    s = s.replace(/`([^`\n]+)`/g, '<code>$1</code>');
    s = s.replace(/\*\*([^*\n]+)\*\*/g, '<strong>$1</strong>');
    s = s.replace(/__([^_\n]+)__/g, '<u>$1</u>');
    s = s.replace(/~~([^~\n]+)~~/g, '<s>$1</s>');
    s = s.replace(/\*([^*\n]+)\*/g, '<em>$1</em>');
    return s.replace(/\n/g, '<br>');
  }

  function updateSayPreview() {
    const ta = $('say-text');
    const el = $('say-preview-text');
    if (!ta || !el) return;
    const value = ta.value;
    if (value) el.innerHTML = discordText(value);
    else el.textContent = 'Deine Nachricht erscheint hier…';
    el.classList.toggle('dc-placeholder', !value);
    const count = $('say-count');
    if (count) count.textContent = String(value.length);
    const sel = $('say-channel');
    const chLabel = $('say-preview-channel');
    if (sel && chLabel) {
      const opt = sel.options[sel.selectedIndex];
      chLabel.textContent = opt ? opt.textContent.trim() : '—';
    }
  }

  function renderBranding() {
    const prem = state.data.premium;
    const b = state.data.branding || {};
    if (!prem.active) {
      return card(
        'Eigenes Branding',
        'Eigenes Logo und eigene GIF statt NexBot-Logo/GIF.',
        '<div class="notice warn">🎨 Eigenes Branding ist eine Premium-Funktion. Aktiviere Premium für diesen Server, dann kannst du hier Logo und GIF hochladen. Das geht im Bereich <b>Premium</b> oder mit <code>/premium grant</code>.</div>',
      );
    }
    const logoCard = card(
      'Eigenes Logo',
      'PNG, JPG oder WEBP, max. 2 MB. Erscheint als Vorschaubild im Verifizierungs-Panel und ersetzt die NexBot-GIF in Nachrichten, wenn keine eigene GIF gesetzt ist.',
      `${
        b.logo
          ? `<div class="branding-preview-wrap"><img class="branding-preview" src="${esc(b.logoUrl)}" alt="Eigenes Logo"><div class="form-actions" style="margin-top:0"><button class="btn btn-danger" type="button" data-action="branding-remove" data-kind="logo">Logo entfernen</button></div></div>`
          : '<p class="muted">Noch kein Logo hochgeladen.</p>'
      }
      <div class="form-grid" style="margin-top:14px"><div class="field full"><label for="branding-logo-file">Logo auswählen</label><input id="branding-logo-file" class="input" type="file" accept="image/png,image/jpeg,image/webp"></div></div>
      <div class="form-actions"><button class="btn btn-primary" type="button" data-action="branding-upload" data-kind="logo">Logo hochladen</button></div>`,
    );
    const gifCard = card(
      'Eigene GIF',
      'GIF-Datei, max. 8 MB. Ersetzt die NexBot-GIF in allen Nachrichten dieses Servers. Ohne Logo erscheint sie auch als Bild im Verifizierungs-Panel.',
      `${
        b.gif
          ? `<div class="branding-preview-wrap"><img class="branding-preview" src="${esc(b.gifUrl)}" alt="Eigene GIF"><div class="form-actions" style="margin-top:0"><button class="btn btn-danger" type="button" data-action="branding-remove" data-kind="gif">GIF entfernen</button></div></div>`
          : '<p class="muted">Noch keine GIF hochgeladen.</p>'
      }
      <div class="form-grid" style="margin-top:14px"><div class="field full"><label for="branding-gif-file">GIF auswählen</label><input id="branding-gif-file" class="input" type="file" accept="image/gif"></div></div>
      <div class="form-actions"><button class="btn btn-primary" type="button" data-action="branding-upload" data-kind="gif">GIF hochladen</button></div>`,
    );
    const info = '<div class="notice info">Hochgeladenes Branding gilt nur für diesen Server. Ohne eigenes Branding hängt NexBot weiterhin seine eigene GIF an.</div>';
    return info + logoCard + gifCard;
  }

  function renderPremium() {
    const d = state.data;
    const prem = d.premium;
    const sourceText = prem.source === 'env' ? 'Server-ID in PREMIUM_GUILD_IDS (.env)' : prem.source === 'grant' ? `Per /premium grant${prem.grantedBy ? ` von <@${prem.grantedBy}>` : ''}` : '—';
    const untilText = prem.source === 'env' ? 'Dauerhaft (.env)' : prem.until ? fmtDate(prem.until) : prem.active ? 'Dauerhaft' : '—';
    let html = card(
      'Premium-Status',
      d.guild.name,
      `<div class="stat-grid">
        <div class="stat ${prem.active ? 'ok' : ''}"><span>Status</span><strong>${prem.active ? '⭐ Aktiv' : 'Kein Premium'}</strong></div>
        <div class="stat"><span>Quelle</span><strong style="font-size:16px">${esc(sourceText.replace(/<@(\d+)>/, '@$1'))}</strong></div>
        <div class="stat"><span>Läuft ab</span><strong style="font-size:16px">${esc(untilText)}</strong></div>
      </div>`,
    );
    html += card(
      'Premium-Funktionen',
      '',
      `<ul class="list-check">${prem.features.map((f) => `<li><div><strong>${esc(f.name)}</strong><small>${esc(f.description)}</small></div></li>`).join('')}</ul>`,
    );
    if (can('premium')) {
      const envNote = prem.source === 'env' ? '<div class="notice warn">Dieser Server steht in <code>PREMIUM_GUILD_IDS</code> in der .env. Entferne ihn dort, damit Premium ganz aus ist.</div>' : '';
      const options = state.me.guilds.map((g) => `<option value="${esc(g.id)}">${esc(g.name)}</option>`).join('');
      html += card(
        'Premium vergeben (kostenlos)',
        'Vergib Premium an diesen oder an einen anderen Server, auf dem NexBot ist. Eine Bezahlung ist nicht nötig.',
        `<div class="form-grid">
          <div class="field"><label for="prem-target">Server (leer = dieser Server)</label><input id="prem-target" class="input" list="prem-targets" placeholder="Server-ID eintragen oder Server auswählen"><datalist id="prem-targets">${options}</datalist><p class="hint">Anderer Server: Server-ID eintragen. NexBot muss auf dem Server sein.</p></div>
          <div class="field"><label for="prem-duration">Dauer (optional, z. B. 30d, 2w, 12h)</label><input id="prem-duration" class="input" type="text" placeholder="Leer = dauerhaft"></div>
        </div>
        <div class="form-actions"><button class="btn btn-primary" type="button" data-action="premium-grant">Premium aktivieren</button><button class="btn btn-danger" type="button" data-action="premium-revoke">Premium beenden</button></div>${envNote}`,
      );
    } else {
      html += '<div class="notice info">Nur der CEO oder eine Rolle mit dem Recht „Premium vergeben und beenden“ kann Premium vergeben. In Discord geht das auch mit <code>/premium grant</code>.</div>';
    }
    return html;
  }

  function renderRoles() {
    const st = state.staff;
    if (!st) return card('Rollen & Rechte', '', '<p class="muted">Wird geladen…</p>');
    const perms = st.permissionList || [];
    const info = '<div class="notice info">Dashboard-Rollen gelten für alle Server, auf denen NexBot ist. Server-Admins (mit „Server verwalten“) haben auf ihrem Server alle Modul-Rechte, aber keinen Zugriff auf „Rollen & Rechte“ oder Premium.</div>';
    const ceo = `<section class="card"><div class="card-head"><div><h3>👑 CEO</h3><p>Der CEO hat immer alle Rechte im Dashboard und kann nicht geändert werden.</p></div></div><div class="reward-row"><code>${esc(st.ceoId)}</code><span class="pill on">Alle Rechte</span></div></section>`;
    const newPerms = perms.map((p) => `<label class="perm-check"><input type="checkbox" name="new-role-perm" value="${esc(p.key)}"> ${esc(p.label)}</label>`).join('');
    const createCard = card(
      'Neue Rolle erstellen',
      'Lege fest, welche Module diese Rolle im Dashboard sehen und bearbeiten darf.',
      `<div class="form-grid"><div class="field"><label for="new-role-name">Rollenname</label><input id="new-role-name" class="input" type="text" maxlength="40" placeholder="z. B. Moderator"></div></div>
      <div class="field full" style="margin-top:14px"><label>Rechte</label><div class="perm-grid">${newPerms}</div></div>
      <div class="form-actions"><button class="btn btn-primary" type="button" data-action="staff-create">Rolle erstellen</button></div>`,
    );
    const roleCards = st.roles.length
      ? st.roles
          .map((r) => {
            const checks = perms
              .map((p) => `<label class="perm-check"><input type="checkbox" data-role-perm="${esc(r.id)}" data-key="${esc(p.key)}" ${(r.permissions || []).includes(p.key) ? 'checked' : ''}> ${esc(p.label)}</label>`)
              .join('');
            return `<details class="card role-card"><summary><strong>${esc(r.name)}</strong><span class="muted">${(r.permissions || []).length} Rechte</span></summary>
              <div class="form-grid" style="margin-top:14px"><div class="field"><label for="role-name-${esc(r.id)}">Rollenname</label><input id="role-name-${esc(r.id)}" class="input" type="text" maxlength="40" value="${esc(r.name)}"></div></div>
              <div class="field full" style="margin-top:12px"><label>Rechte</label><div class="perm-grid">${checks}</div></div>
              <div class="form-actions"><button class="btn btn-primary" type="button" data-action="staff-update" data-id="${esc(r.id)}">Speichern</button><button class="btn btn-danger" type="button" data-action="staff-delete" data-id="${esc(r.id)}">Rolle löschen</button></div></details>`;
          })
          .join('')
      : '<p class="muted">Noch keine Rollen erstellt.</p>';
    const rolesCard = card('Rollen', 'Klicke eine Rolle an, um Name oder Rechte zu ändern.', roleCards);
    const roleOptions = st.roles.map((r) => `<option value="${esc(r.id)}">${esc(r.name)}</option>`).join('');
    const assignBody = st.roles.length
      ? `<div class="form-grid"><div class="field"><label for="staff-user-id">Discord-User-ID</label><input id="staff-user-id" class="input" type="text" maxlength="25" placeholder="z. B. 123456789012345678"></div><div class="field"><label for="staff-role-select">Rolle</label><select id="staff-role-select" class="input">${roleOptions}</select></div></div>
        <div class="form-actions"><button class="btn btn-primary" type="button" data-action="staff-assign">Rolle zuweisen</button></div>`
      : '<p class="muted">Erstelle zuerst eine Rolle.</p>';
    const assignCard = card('Rolle zuweisen', 'Trage die Discord-User-ID ein und wähle eine Rolle. Die Person meldet sich danach mit Discord im Dashboard an.', assignBody);
    const roleNames = Object.fromEntries(st.roles.map((r) => [r.id, r.name]));
    const rows = Object.entries(st.users || {}).flatMap(([uid, ids]) => (ids || []).map((rid) => ({ uid, rid })));
    const usersBody = rows.length
      ? `<div class="table-wrap"><table class="table"><thead><tr><th>User-ID</th><th>Rolle</th><th></th></tr></thead><tbody>${rows
          .map((u) => `<tr><td><code>${esc(u.uid)}</code></td><td>${esc(roleNames[u.rid] || u.rid)}</td><td><button class="btn btn-danger btn-sm" type="button" data-action="staff-unassign" data-user="${esc(u.uid)}" data-role="${esc(u.rid)}">Entfernen</button></td></tr>`)
          .join('')}</tbody></table></div>`
      : '<p class="muted">Noch keine Rollen vergeben.</p>';
    const usersCard = card('Zugewiesene Nutzer', '', usersBody);
    return info + ceo + createCard + rolesCard + assignCard + usersCard;
  }

  /* --------------------------- Aktionen --------------------------- */

  async function refresh(message) {
    await loadGuild();
    renderPage();
    if (message) toast(message, true);
  }

  async function action(payload) {
    return api(`/api/guilds/${state.guildId}/action`, { method: 'POST', body: payload });
  }

  async function afterStaffChange(message) {
    state.me = await api('/api/me');
    state.staff = state.me.canStaff ? await api('/api/staff') : null;
    if (!state.me.guilds.some((g) => g.id === state.guildId)) {
      if (!state.me.guilds.length) {
        location.reload();
        return;
      }
      state.guildId = state.me.guilds[0].id;
      history.replaceState(null, '', `?guild=${encodeURIComponent(state.guildId)}${location.hash}`);
    }
    fillGuildSelect();
    fillUser();
    await loadGuild();
    if (!pageAllowed(state.page)) state.page = 'overview';
    buildNav();
    renderPage();
    if (message) toast(message, true);
  }

  async function onClick(e) {
    const navBtn = e.target.closest('[data-nav]');
    if (navBtn) {
      location.hash = navBtn.dataset.nav;
      return;
    }
    const btn = e.target.closest('[data-action]');
    if (!btn) return;
    const act = btn.dataset.action;

    if (act === 'save-form') {
      const section = btn.dataset.section;
      const payload = collectForm(section);
      await run(btn, async () => {
        const res = await api(`/api/guilds/${state.guildId}/settings/${section}`, { method: 'POST', body: payload });
        await refresh(res.message || 'Gespeichert.');
      });
      return;
    }

    if (act === 'cat-add') {
      const input = $('cat-input');
      const name = input.value.trim();
      if (!name) return;
      const list = $('cat-list');
      if ([...list.querySelectorAll('[data-cat]')].some((el) => el.dataset.cat.toLowerCase() === name.toLowerCase())) {
        toast('Diese Kategorie gibt es schon.', false);
        return;
      }
      if (list.querySelectorAll('[data-cat]').length >= 25) {
        toast('Maximal 25 Kategorien.', false);
        return;
      }
      const chip = document.createElement('span');
      chip.className = 'chip-edit';
      chip.dataset.cat = name.slice(0, 100);
      chip.innerHTML = `${esc(name.slice(0, 100))}<button type="button" data-action="cat-remove" title="Entfernen">×</button>`;
      list.appendChild(chip);
      input.value = '';
      return;
    }

    if (act === 'cat-remove') {
      const chip = btn.closest('.chip-edit');
      if (chip) chip.remove();
      return;
    }

    if (act === 'panel-send') {
      const type = btn.dataset.type;
      const channelId = $(`panel-ch-${type}`).value;
      if (!channelId) return toast('Bitte zuerst einen Kanal auswählen.', false);
      await run(btn, async () => {
        const res = await action({ action: 'panel.send', type, channelId });
        await refresh(res.message || 'Panel gesendet.');
      });
      return;
    }

    if (act === 'verif-disable') {
      await run(btn, async () => {
        const res = await action({ action: 'verification.disable' });
        await refresh(res.message);
      });
      return;
    }

    if (act === 'protection-lockdown' || act === 'protection-unlock') {
      if (act === 'protection-lockdown' && !confirm('Lockdown wirklich aktivieren? Alle Textkanäle werden für @everyone gesperrt.')) return;
      await run(btn, async () => {
        const res = await action({ action: act === 'protection-lockdown' ? 'protection.lockdown' : 'protection.unlock' });
        await refresh(res.message);
      });
      return;
    }

    if (act === 'save-protection') {
      const payload = {
        honeypotChannelId: $('f-honeypotChannelId').value || null,
        raid: { enabled: $('raid-enabled').checked, joins: $('raid-joins').value, seconds: $('raid-seconds').value, action: $('raid-action').value },
        joingate: { enabled: $('jg-enabled').checked, minAgeDays: $('jg-age').value, blockBots: $('jg-bots').checked, blockLinks: $('jg-links').checked },
      };
      await run(btn, async () => {
        const res = await api(`/api/guilds/${state.guildId}/settings/protection`, { method: 'POST', body: payload });
        await refresh(res.message || 'Gespeichert.');
      });
      return;
    }

    if (act === 'news-add') {
      const payload = {
        action: 'news.create',
        channelId: $('news-channel').value || null,
        title: $('news-title').value.trim(),
        text: $('news-text').value.trim(),
        roleId: $('news-role').value || null,
        when: $('news-when').value.trim(),
      };
      if (!payload.channelId) return toast('Bitte einen Kanal auswählen.', false);
      if (!payload.title || !payload.text) return toast('Titel und Text dürfen nicht leer sein.', false);
      if (!payload.when) return toast('Bitte eine Zeitangabe eintragen (z. B. 2h).', false);
      await run(btn, async () => {
        const res = await action(payload);
        await refresh(res.message);
      });
      return;
    }

    if (act === 'news-cancel') {
      await run(btn, async () => {
        const res = await action({ action: 'news.cancel', id: btn.dataset.id });
        await refresh(res.message);
      });
      return;
    }

    if (act === 'social-add') {
      const platform = btn.dataset.platform;
      const payload =
        platform === 'youtube'
          ? { action: 'social.add', platform, ytChannelId: $('yt-id').value.trim(), name: $('yt-name').value.trim(), discordChannelId: $('yt-channel').value || null, pingRoleId: $('yt-role').value || null }
          : { action: 'social.add', platform, login: $('tw-login').value.trim(), name: $('tw-name').value.trim(), discordChannelId: $('tw-channel').value || null, pingRoleId: $('tw-role').value || null };
      if (platform === 'youtube' && !payload.ytChannelId) return toast('Bitte die YouTube-Kanal-ID eintragen.', false);
      if (platform === 'twitch' && !payload.login) return toast('Bitte den Twitch-Namen eintragen.', false);
      if (!payload.discordChannelId) return toast('Bitte einen Discord-Kanal auswählen.', false);
      await run(btn, async () => {
        const res = await action(payload);
        await refresh(res.message);
      });
      return;
    }

    if (act === 'social-remove') {
      await run(btn, async () => {
        const res = await action({ action: 'social.remove', platform: btn.dataset.platform, id: btn.dataset.id });
        await refresh(res.message);
      });
      return;
    }

    if (act === 'reward-add') {
      const payload = { action: 'reward.add', roleId: $('reward-role').value || null, text: $('reward-text').value.trim() };
      if (!payload.roleId) return toast('Bitte eine Rolle auswählen.', false);
      if (!payload.text) return toast('Bitte einen Text eintragen.', false);
      await run(btn, async () => {
        const res = await action(payload);
        await refresh(res.message);
      });
      return;
    }

    if (act === 'reward-remove') {
      await run(btn, async () => {
        const res = await action({ action: 'reward.remove', roleId: btn.dataset.role });
        await refresh(res.message);
      });
      return;
    }

    if (act === 'staff-create') {
      const name = $('new-role-name').value.trim();
      const permissions = [...document.querySelectorAll('input[name="new-role-perm"]:checked')].map((i) => i.value);
      if (!name) return toast('Bitte einen Rollennamen eintragen.', false);
      await run(btn, async () => {
        const res = await api('/api/staff/action', { method: 'POST', body: { action: 'role.create', name, permissions } });
        await afterStaffChange(res.message);
      });
      return;
    }

    if (act === 'staff-update') {
      const id = btn.dataset.id;
      const name = $(`role-name-${id}`)?.value.trim();
      const permissions = [...document.querySelectorAll(`input[data-role-perm="${id}"]:checked`)].map((i) => i.dataset.key);
      if (!name) return toast('Bitte einen Rollennamen eintragen.', false);
      await run(btn, async () => {
        const res = await api('/api/staff/action', { method: 'POST', body: { action: 'role.update', id, name, permissions } });
        await afterStaffChange(res.message);
      });
      return;
    }

    if (act === 'staff-delete') {
      const id = btn.dataset.id;
      if (!confirm('Diese Rolle wirklich löschen? Nutzer verlieren die Rechte dieser Rolle.')) return;
      await run(btn, async () => {
        const res = await api('/api/staff/action', { method: 'POST', body: { action: 'role.delete', id } });
        await afterStaffChange(res.message);
      });
      return;
    }

    if (act === 'staff-assign') {
      const userId = $('staff-user-id').value.trim();
      const roleId = $('staff-role-select').value;
      if (!userId) return toast('Bitte die Discord-User-ID eintragen.', false);
      if (!roleId) return toast('Bitte eine Rolle auswählen.', false);
      await run(btn, async () => {
        const res = await api('/api/staff/action', { method: 'POST', body: { action: 'user.assign', userId, roleId } });
        await afterStaffChange(res.message);
      });
      return;
    }

    if (act === 'staff-unassign') {
      await run(btn, async () => {
        const res = await api('/api/staff/action', { method: 'POST', body: { action: 'user.unassign', userId: btn.dataset.user, roleId: btn.dataset.role } });
        await afterStaffChange(res.message);
      });
      return;
    }

    if (act === 'say-send') {
      const channelId = $('say-channel')?.value || '';
      const text = $('say-text')?.value || '';
      if (!channelId) return toast('Bitte einen Textkanal auswählen.', false);
      if (!text.trim()) return toast('Bitte eine Nachricht schreiben.', false);
      await run(btn, async () => {
        const res = await action({ action: 'say.send', channelId, text });
        toast(res.message || 'Nachricht gesendet.', true);
        const ta = $('say-text');
        if (ta) ta.value = '';
        updateSayPreview();
      });
      return;
    }

    if (act === 'branding-upload') {
      const kind = btn.dataset.kind;
      const input = $(`branding-${kind}-file`);
      const file = input && input.files && input.files[0];
      if (!file) return toast(`Bitte zuerst eine ${kind === 'logo' ? 'Logo-Datei' : 'GIF-Datei'} auswählen.`, false);
      await run(btn, async () => {
        const res = await fetch(`/api/guilds/${state.guildId}/branding/${kind}`, {
          method: 'POST',
          credentials: 'same-origin',
          headers: { 'Content-Type': file.type || (kind === 'gif' ? 'image/gif' : 'image/png') },
          body: await file.arrayBuffer(),
        });
        let data = null;
        try {
          data = await res.json();
        } catch {}
        if (!res.ok) throw new Error((data && data.error) || `Fehler ${res.status}`);
        await refresh(data.message || 'Gespeichert.');
      });
      return;
    }

    if (act === 'branding-remove') {
      const kind = btn.dataset.kind;
      if (!confirm(`${kind === 'logo' ? 'Logo' : 'GIF'} wirklich entfernen?`)) return;
      await run(btn, async () => {
        const res = await api(`/api/guilds/${state.guildId}/branding/${kind}`, { method: 'DELETE' });
        await refresh(res.message || 'Entfernt.');
      });
      return;
    }

    if (act === 'premium-grant') {
      const duration = $('prem-duration')?.value.trim() || undefined;
      const guildId = $('prem-target')?.value.trim() || undefined;
      await run(btn, async () => {
        const res = await action({ action: 'premium.grant', duration, guildId });
        await refresh(res.message);
      });
      return;
    }

    if (act === 'premium-revoke') {
      const guildId = $('prem-target')?.value.trim() || undefined;
      if (!confirm('Premium für den gewählten Server wirklich beenden?')) return;
      await run(btn, async () => {
        const res = await action({ action: 'premium.revoke', guildId });
        await refresh(res.message);
      });
    }
  }

  /* --------------------------- Start --------------------------- */

  function navAllowed(id) {
    if (id === 'overview' || id === 'premium') return true;
    if (id === 'staff') return !!state.me.canStaff;
    return can(id);
  }

  function buildNav() {
    const nav = $('side-nav');
    if (state.botMissing) {
      nav.innerHTML = '<div class="nav-group">Hinweis</div><p class="hint" style="padding:0 10px">NexBot muss zuerst auf diesen Server eingeladen werden, dann erscheinen hier die Module.</p>';
      return;
    }
    nav.innerHTML = NAV.map((g) => {
      const items = g.items.filter(navAllowed);
      if (!items.length) return '';
      return (
        `<div class="nav-group">${esc(g.group)}</div>` +
        items.map((id) => `<button class="nav-item" type="button" data-nav="${id}"><span class="ic">${META[id].icon}</span><span>${esc(META[id].title)}</span></button>`).join('')
      );
    }).join('');
    markActiveNav();
  }

  function markActiveNav() {
    for (const el of document.querySelectorAll('.nav-item')) {
      el.classList.toggle('active', el.dataset.nav === state.page);
    }
  }

  async function loadGuild() {
    const entry = state.me.guilds.find((g) => g.id === state.guildId);
    state.guildName = entry?.name || '';
    if (entry && entry.bot === false) {
      state.botMissing = true;
      state.perms = new Set();
      state.data = null;
      return;
    }
    state.botMissing = false;
    state.data = await api(`/api/guilds/${state.guildId}`);
    state.perms = new Set(entry?.perms || []);
  }

  function fillUser() {
    const user = state.me.user;
    $('user-name').textContent = user.username || user.tag;
    $('user-role').textContent = state.me.roleLabel || (state.me.isCeo ? 'CEO' : 'Server-Admin');
    const av = $('user-avatar');
    if (user.avatar) {
      av.innerHTML = `<img src="${esc(user.avatar)}" alt="">`;
    } else {
      av.textContent = (user.username || '?').slice(0, 1).toUpperCase();
    }
  }

  function fillGuildSelect() {
    const sel = $('guild-select');
    sel.innerHTML = state.me.guilds.map((g) => `<option value="${esc(g.id)}">${esc(g.name)}${g.bot === false ? ' (Bot fehlt)' : ''}</option>`).join('');
    sel.value = state.guildId;
  }

  function closeSidebar() {
    $('sidebar').classList.remove('open');
    $('sidebar-backdrop').classList.remove('show');
  }

  async function init() {
    try {
      state.me = await api('/api/me');
    } catch {
      return;
    }
    fillUser();
    if (state.me.canStaff) {
      try {
        state.staff = await api('/api/staff');
      } catch {
        state.staff = null;
      }
    }

    if (!state.me.guilds.length) {
      buildNav();
      $('guild-select').innerHTML = '<option value="">Kein Server</option>';
      $('page-title').textContent = 'Kein Server gefunden';
      $('page-desc').textContent = '';
      document.querySelector('#content .content-inner').innerHTML = `<section class="card empty"><div class="big">🔍</div><h3>Keine Server gefunden</h3><p>NexBot muss auf dem Server sein und du brauchst dort die Berechtigung „Server verwalten“.</p><p style="margin-top:10px">Lade den Bot zuerst ein und melde dich danach neu an.</p><div class="form-actions" style="justify-content:center"><a class="btn btn-primary" href="/">Zur Startseite</a></div></section>`;
      return;
    }

    const params = new URLSearchParams(location.search);
    const wanted = params.get('guild');
    state.guildId = state.me.guilds.find((g) => g.id === wanted)?.id || state.me.guilds[0].id;
    fillGuildSelect();

    const hash = location.hash.replace('#', '');
    state.page = META[hash] ? hash : 'overview';

    $('content').addEventListener('click', onClick);
    $('content').addEventListener('input', (e) => {
      if (e.target && e.target.id === 'say-text') updateSayPreview();
    });
    $('content').addEventListener('change', (e) => {
      if (e.target && e.target.id === 'say-channel') updateSayPreview();
    });
    $('side-nav').addEventListener('click', (e) => {
      const navBtn = e.target.closest('[data-nav]');
      if (!navBtn) return;
      closeSidebar();
      const target = navBtn.dataset.nav;
      if (!META[target] || location.hash === `#${target}`) return;
      location.hash = target;
    });
    $('guild-select').addEventListener('change', async (e) => {
      state.guildId = e.target.value;
      history.replaceState(null, '', `?guild=${encodeURIComponent(state.guildId)}${location.hash}`);
      try {
        await loadGuild();
        if (!pageAllowed(state.page)) {
          state.page = 'overview';
          history.replaceState(null, '', `?guild=${encodeURIComponent(state.guildId)}`);
        }
        buildNav();
        renderPage();
      } catch (err) {
        toast(err.message, false);
      }
    });
    window.addEventListener('hashchange', async () => {
      const h = location.hash.replace('#', '');
      const page = META[h] ? h : 'overview';
      if (page === state.page) return;
      state.page = page;
      try {
        await loadGuild();
      } catch (err) {
        toast(err.message, false);
      }
      buildNav();
      renderPage();
      closeSidebar();
    });
    $('logout-btn').addEventListener('click', async () => {
      try {
        await fetch('/auth/logout', { method: 'POST', credentials: 'same-origin' });
      } catch {}
      location.href = '/';
    });
    $('menu-btn').addEventListener('click', () => {
      $('sidebar').classList.add('open');
      $('sidebar-backdrop').classList.add('show');
    });
    $('sidebar-backdrop').addEventListener('click', closeSidebar);

    try {
      await loadGuild();
    } catch (err) {
      toast(err.message, false);
      return;
    }
    if (state.botMissing || !pageAllowed(state.page)) {
      state.page = 'overview';
      if (location.hash) history.replaceState(null, '', `?guild=${encodeURIComponent(state.guildId)}`);
    }
    buildNav();
    renderPage();
  }

  init();
})();
