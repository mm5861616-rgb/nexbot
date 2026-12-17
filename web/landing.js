(async function () {
  const yearEl = document.getElementById('year');
  if (yearEl) yearEl.textContent = String(new Date().getFullYear());

  const fmt = new Intl.NumberFormat('de-DE');

  function setInviteLinks(url) {
    for (const id of ['invite-top', 'invite-bottom', 'invite-footer']) {
      const el = document.getElementById(id);
      if (!el) continue;
      if (url) {
        el.href = url;
      } else {
        el.removeAttribute('href');
        el.style.opacity = '0.55';
        el.title = 'DISCORD_CLIENT_ID in der .env eintragen, um den Einladungslink zu aktivieren.';
        if (el.id !== 'invite-footer') el.textContent = 'Einladungslink folgt';
      }
    }
  }

  try {
    const res = await fetch('/api/public');
    if (!res.ok) return;
    const info = await res.json();
    const guildsEl = document.getElementById('stat-guilds');
    const membersEl = document.getElementById('stat-members');
    if (guildsEl) guildsEl.textContent = fmt.format(info.guildCount || 0);
    if (membersEl) membersEl.textContent = fmt.format(info.memberCount || 0);
    const verEl = document.getElementById('footer-version');
    if (verEl && info.version) verEl.textContent = `Version ${info.version}`;
    setInviteLinks(info.inviteUrl);
  } catch {}
})();
