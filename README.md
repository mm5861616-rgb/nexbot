# NexBot

NexBot ist ein All-in-One-Discord-Bot mit eigenem Web-Dashboard. Er enthält 17 Module mit 41 Slash-Befehlen: Tickets, Moderation, Server-Schutz, Verifizierung, Willkommen, Logging, Vorschläge, Giveaways, Server-Statistiken, Private Sprachkanäle, Rewards, Neuigkeiten, Registrierung, Social Media (YouTube/Twitch), Sprach-Support, Teamverwaltung und Premium.

Jede Nachricht, die NexBot postet (Antworten, Panels, Tickets, Giveaways, Logs, DMs, geplante Neuigkeiten), hängt automatisch eine GIF aus dem Ordner `assets/` an.

## 1. Installation

Voraussetzungen: Node.js 18 oder neuer.

```bash
npm install
cp .env.example .env
```

Trage in der `.env` den Bot-Token ein:

```env
DISCORD_TOKEN=dein-bot-token
```

Im [Discord Developer Portal](https://discord.com/developers/applications) unter deiner App:

- **Bot**: Token kopieren. Die Intents **Server Members Intent** (Pflicht) aktivieren. Optional: **Message Content Intent** (`ENABLE_MESSAGE_CONTENT=true`) und **Presence Intent** (`ENABLE_PRESENCE=true`, nötig für Rewards).
- **OAuth2**: App-ID und Client-Secret findest du hier (für das Dashboard, siehe Abschnitt 3). Trage unter **Redirects** die Adresse `http://localhost:3000/auth/callback` ein.
- **Einladungslink**: `https://discord.com/oauth2/authorize?client_id=DEINE_APP_ID&permissions=8&scope=bot%20applications.commands`

Optional in der `.env`:

| Variable | Bedeutung |
| --- | --- |
| `GUILD_ID` | Commands sofort für diesen Server registrieren (ohne: global, kann bis zu 1 Stunde dauern) |
| `ENABLE_MESSAGE_CONTENT=true` | Nachrichteninhalte in Logs anzeigen |
| `ENABLE_PRESENCE=true` | Presence-Intent für `/rewards` (Status-Rewards) |
| `TWITCH_CLIENT_ID` / `TWITCH_CLIENT_SECRET` | Twitch-Benachrichtigungen (kostenlose App in der [Twitch Developer Console](https://dev.twitch.tv/console/apps)) |
| `BOT_OWNER_ID` | Weitere Discord-User-ID(s), die Premium vergeben dürfen (mehrere mit Komma). Der CEO (ID `1030398392968425522`) hat diese Rechte immer. |
| `PREMIUM_GUILD_IDS` | Server-IDs mit dauerhaftem Premium (mehrere mit Komma) |
| `DISCORD_CLIENT_ID` / `DISCORD_CLIENT_SECRET` | Discord-Login für das Dashboard |
| `DASHBOARD_URL` | Adresse des Dashboards, z. B. `http://localhost:3000` |
| `DASHBOARD_PORT` | Port des Dashboards (Standard: `3000`) |
| `DASHBOARD_ENABLED=false` | Webseite und Dashboard ganz ausschalten |

Bot starten:

```bash
npm start
```

Beim Start werden die Slash-Befehle registriert, alle Module gestartet und die Webseite mit dem Dashboard auf `http://localhost:3000` gestartet (standardmäßig nur lokal auf `127.0.0.1` erreichbar).

## 2. GIF in `assets/`

Lege eine GIF-Datei in den Ordner `assets/` (z. B. `assets/nexbot.gif`). NexBot erkennt sie automatisch, auch ohne Neustart (< 1 Sekunde). Bevorzugt wird `nexbot.gif`, sonst die erste `.gif` im Ordner. Die GIF wird an jede Bot-Nachricht angehängt.

## 3. Webseite und Dashboard

`npm start` startet mit dem Bot auch die Webseite:

- `http://localhost:3000/` – öffentliche Startseite mit Funktionen, Premium-Infos und FAQ
- `http://localhost:3000/dashboard` – das Panel für Server-Admins

**Dashboard-Login einrichten**

1. Im Discord Developer Portal unter **OAuth2** die App-ID und das Client-Secret kopieren.
2. In der `.env` eintragen: `DISCORD_CLIENT_ID`, `DISCORD_CLIENT_SECRET`.
3. Unter **OAuth2 → Redirects** eintragen: `http://localhost:3000/auth/callback` (bzw. `DEINE_DASHBOARD_URL/auth/callback`). Die Adresse muss genau mit `DASHBOARD_URL` + `/auth/callback` übereinstimmen.
4. NexBot neu starten und `http://localhost:3000/dashboard` öffnen. Du meldest dich mit Discord an.

Im Dashboard siehst du alle Server, auf denen du die Berechtigung **Server verwalten** hast – auch Server, auf denen NexBot noch nicht ist. Diese stehen mit „(Bot fehlt)“ in der Server-Auswahl und zeigen einen **Bot einladen**-Knopf. Sobald NexBot auf dem Server ist, kannst du dort alle Module einstellen. Alle Einstellungen werden direkt in `data/store.json` gespeichert und sind ohne Neustart sofort aktiv.

**Was du im Dashboard machen kannst**

| Bereich | Einstellungen |
| --- | --- |
| Übersicht | Mitgliederzahl, offene Tickets, Bewerbungen, Premium-Status, Modul-Status, letzte Moderations-Fälle |
| Willkommen | Willkommens- und Abschieds-Kanal, Auto-Rolle, Titel, Text (`{user}`, `{name}`, `{server}`, `{count}`) |
| Tickets | Support-Rolle, Kategorie, Panel-Titel, Panel-Text, Kategorien, Panel senden |
| Support | Warteraum (Sprachkanal), Team-Rolle, Kategorie |
| Teamverwaltung | Team-Rolle, Bewertungs-Kanal, 5 Bewerbungsfragen, Bewerbungs-Panel senden, Bewerbungen ansehen |
| Verifizierung | Verifizierungs-Rolle, Unverifiziert-Rolle, Panel-Text, Panel senden, ausschalten |
| Server-Schutz | Honeypot-Kanal, Raid-Erkennung (Joins, Sekunden, Aktion), Join Gate (Mindestalter, Bots, Links), Lockdown an/aus |
| Vorschläge / Logging | Kanal auswählen |
| Rewards | Regeln hinzufügen und entfernen (Rolle + Text im Status) |
| Neuigkeiten | Ankündigungen planen, absagen und Zeitpunkt angeben (`2h`, `1d` oder `24.12.2026 18:00`) |
| Social Media | YouTube-Abos und Twitch-Abos hinzufügen und entfernen |
| Private Sprachkanäle | Hub-Kanal, Kategorie, Namens-Präfix |
| Registrierung | Rolle, Panel-Text, Panel senden |
| Moderation | Warnstufen und letzte Fälle ansehen |
| Giveaways | Laufende und beendete Giveaways ansehen |
| Server-Statistiken | Kategorie und aktive Zähler ansehen |
| Premium | Status ansehen; CEO und Rollen mit Premium-Recht können Premium für jeden Server vergeben oder beenden |
| Rollen & Rechte | CEO und Rollen mit Admin-Recht erstellen Dashboard-Rollen, legen Rechte fest und weisen sie Discord-Nutzern zu |

Moderation, Giveaways und Server-Statistiken werden weiterhin über die Discord-Befehle eingerichtet. Das Dashboard zeigt dort den Status an.

## 4. CEO, Rollen & Rechte (Admin-Panel)

Dein Discord-Account mit der User-ID `1030398392968425522` ist fest als **CEO** eingetragen. Der CEO hat im Dashboard immer alle Rechte – auf allen Servern, auf denen NexBot ist – und kann nichts ausgesperrt werden.

Im Dashboard gibt es links unten den Bereich **Rollen & Rechte** (nur für CEO und Rollen mit dem Recht „Rollen und Rechte verwalten“):

- **Rolle erstellen:** Name eingeben und ankreuzen, welche Module diese Rolle sehen und bearbeiten darf (Willkommen, Tickets, Support, Team, Verifizierung, Server-Schutz, Moderation, Vorschläge, Giveaways, Server-Statistiken, Private Sprachkanäle, Rewards, Neuigkeiten, Social Media, Registrierung, Logging, Premium, Rollen und Rechte).
- **Rolle bearbeiten oder löschen:** Rolle aufklappen, Name oder Rechte ändern und speichern.
- **Rolle zuweisen:** Discord-User-ID und Rolle auswählen. Die Person meldet sich danach mit Discord im Dashboard an und sieht genau die freigegebenen Module.

Wichtig zu wissen:

- Dashboard-Rollen gelten für alle Server, auf denen NexBot ist.
- Server-Admins mit dem Discord-Recht „Server verwalten“ haben auf ihrem Server alle Modul-Rechte, aber keinen Zugriff auf „Rollen & Rechte“ und kein Recht, Premium zu vergeben.
- Rechte werden auch auf dem Server geprüft: Ohne Recht werden Einstellungen und Aktionen abgelehnt. Die API liefert außerdem nur die Daten der Module, für die die Rolle ein Recht hat – eine Rolle nur für Tickets sieht also keine Moderations-Fälle, Bewerbungen oder andere Moduldaten.
- Der CEO kann niemandem Rollen geben, braucht aber auch keine.

## 5. Premium (kostenlos vergeben)

Premium wird pro Server vergeben und kostet nichts. Freigeschaltet sind dann:

- **Giveaway-Design:** eigene Optionen `titel`, `beschreibung`, `farbe` und `bild` bei `/giveaway start`
- **Erweiterte Ticket-Transcripts:** bis zu 5000 Nachrichten statt 500

Premium vergeben:

- **Im Dashboard:** Modul **Premium** öffnen. Als CEO (oder mit dem Recht „Premium vergeben und beenden“) siehst du den Kasten **Premium vergeben (kostenlos)**. Lass das Server-Feld leer für den aktuellen Server oder trage die Server-ID eines anderen Servers ein, auf dem NexBot ist. Dauer optional (z. B. `30d`, `2w`, `12h`), leer = dauerhaft.
- **In Discord:** `/premium grant` (mit optionaler `server_id` und `dauer`).
- **Dauerhaft per `.env`:** Server-ID in `PREMIUM_GUILD_IDS` eintragen.
- Beenden: im Dashboard „Premium beenden“ oder `/premium revoke`.
- `/premium status` zeigt den Status (auch für Admins), `/premium list` zeigt alle Premium-Server.

## 6. Tests in Discord (Schritt für Schritt)

Vorher: Bot einladen und starten, `assets/`-GIF vorhanden, du bist Admin auf dem Testserver.

**Tickets**
1. `/ticket setup kanal:#tickets support_rolle:@Support kategorie:#Tickets`
2. `/ticket category-add name:Support`
3. Im Panel eine Kategorie auswählen → Ticket-Kanal wird erstellt.
4. Im Ticket: Button **Übernehmen**, `/ticket prio priorität:Hoch`, `/ticket add mitglied:@Freund`.
5. `/ticket transcript` → Transcript-Datei wird im Kanal gepostet.
6. Button **Schließen** → **Bestätigen** → Transcript geht an Log-Kanal und per DM an den Ersteller.

**Support (Sprachkanal)**
1. `/support setup warteraum:<Sprachkanal> team_rolle:@Support`
2. Mitglied betritt den Warteraum → Support-Ansage erscheint, Case wird erstellt.
3. Teammitglied holt das Mitglied ab (Button „Abholen“).
4. `/support close` schließt den Case, optional mit Grund.

**Teamverwaltung**
1. `/team application-setup panel_channel:#bewerben review_channel:#bewerbungen rolle:@Team frage1:... frage2:...`
2. Mitglied klickt **Bewerben** und beantwortet die 5 Fragen.
3. Im Bewertungs-Kanal **Annehmen** oder **Ablehnen** klicken.
4. `/team stats mitglied:@Mitglied` zeigt die Team-Statistik.

**Neuigkeiten planen**
1. `/news schedule kanal:#neuigkeiten titel:"Update" text:"Text" wann:2m rolle:@Benachrichtigungen`
2. `/news list` zeigt die geplante Nachricht.
3. Nach Ablauf erscheint die Nachricht mit Ping und GIF im Kanal.
4. `/news schedule ... wann:24.12.2026 18:00` plant einen festen Termin, `/news cancel id:#N-...` sagt ab.

**Weitere Module**
- Willkommen: `/welcome setup kanal:#willkommen verabschieden_kanal:#abschie` + `autorole`; `/welcome test`
- Verifizierung: `/verification setup kanal:#verify rolle:@Verifiziert`
- Schutz: `/protection status`, `/protection raid aktiv:true joins:5 sekunden:10 aktion:kick`, `/protection joingate aktiv:true min_alter_tage:7`, `/protection lockdown grund:Test`
- Logging: `/logging setup kanal:#logs`
- Vorschläge: `/suggestions setup kanal:#vorschläge`
- Giveaways: `/giveaway start kanal:#giveaway preis:"Nitro" dauer:1h` (Premium: `titel`, `beschreibung`, `farbe`, `bild`)
- Server-Statistiken: `/serverstats setup`, `/serverstats counter typ:mitglieder`
- Private Sprachkanäle: `/privatevoice setup hub:<Sprachkanal> kategorie:#Privat`
- Rewards: `/rewards add rolle:@Fan text:nexbot` (dann `ENABLE_PRESENCE=true` in `.env`)
- Registrierung: `/register setup kanal:#registrieren rolle:@Registriert`
- Social Media: `/social youtube add channel_id:UC... ziel_channel:#videos`, `/social twitch add streamer:name ziel_channel:#streams`
- Premium: `/premium status`, `/premium grant server_id:... dauer:30d`

## 7. Mitgelieferte Tests

```bash
npm run check   # prüft Module, Commands, Handler, GIF-Erkennung und Web-Dateien
npm test        # Mock-Test aller 17 Module + Webseite/Dashboard ohne Discord-Verbindung
```

- `npm run check` lädt alle 17 Module, validiert alle Slash-Commands und Handler, testet die GIF-Erkennung und prüft, ob `web/` und `src/web/server.js` vorhanden sind.
- `npm test` startet alle Module mit komplett gemockten Discord-Objekten, prüft jede Nachricht auf die GIF und testet Premium, Transcript-Pagination, die Dashboard-Einstellungen, die Dashboard-Aktionen, CEO-Rechte, Rollen & Rechte, Premium-Vergabe an andere Server und die HTTP-Auslieferung von Startseite, API und Login-Schutz. Der Test nutzt einen temporären Datenordner und eine temporäre GIF in `assets/`.

Hinweis: Der Discord-Login im Dashboard lässt sich ohne echte App-ID und Client-Secret nur bis zur Hinweisseite testen. Der vollständige Login muss einmal live mit deinen Discord-OAuth-Daten geprüft werden.

## 8. Projektstruktur

```
assets/              GIFs für alle Bot-Nachrichten
data/                wird automatisch angelegt (store.json, transcripts/)
src/
  index.js           Bot-Start, Event-Weiterleitung, Web-Server-Start
  check.js           npm run check
  test.js            npm test (Mock-Harness)
  lib/               store, helpers, respond (GIF), gif, logs, premium
  commands/          17 Module (general, moderation, tickets, ...)
  web/server.js      Express-Server: Webseite, Discord-Login, Dashboard-API
web/
  index.html         Startseite
  dashboard.html     Panel
  dashboard.js       Logik des Dashboards
  style.css          Design für Startseite und Dashboard
  landing.js, logo.webp
```

Der Dashboard-Server speichert Sitzungen nur im Arbeitsspeicher. Nach einem Neustart von NexBot musst du dich neu anmelden.

## 9. Hosting (Railway oder Render)

NexBot ist ein dauerhaft laufender Bot mit Webserver und braucht deshalb Hosting, das Node.js dauerhaft laufen lässt und einen dauerhaften Speicher für `data/` bietet. Vercel ist dafür nicht geeignet.

Der Server lauscht standardmäßig auf `0.0.0.0` und nutzt den Port aus `PORT` (die Hosting-Plattform setzt `PORT` automatisch). `DASHBOARD_PORT` und `DASHBOARD_HOST` sind nur Fallback, falls `PORT` fehlt. `GET /health` liefert `{ "ok": true }` als Health-Check.

Wichtig für beide Anbieter:

- **Start-Befehl:** `npm start` (Node.js 18 oder neuer, wird über `engines` in `package.json` gesetzt)
- **Dauerhafter Speicher:** Volume bzw. Disk einrichten und entweder auf den Projektordner `data` zeigen lassen oder `NEXBOT_DATA_DIR` auf den Mount-Pfad setzen (z. B. `/data`). Ohne dauerhaften Speicher sind nach jedem Neustart alle Einstellungen, Tickets und Transcripts weg.
- **Umgebungsvariablen:** `DISCORD_TOKEN`, `DISCORD_CLIENT_ID`, `DISCORD_CLIENT_SECRET`, `DASHBOARD_URL=https://DEINE-DOMAIN` (öffentliche Adresse), optional `GUILD_ID`, `TWITCH_CLIENT_ID`, `TWITCH_CLIENT_SECRET`, `BOT_OWNER_ID`
- **Discord Developer Portal → OAuth2 → Redirects:** `https://DEINE-DOMAIN/auth/callback` eintragen
- **Einladungslink:** wird automatisch aus `DISCORD_CLIENT_ID` gebaut

**Railway (Schritt für Schritt)**

1. Projekt auf GitHub hochladen (ohne `node_modules/`, `.env`, `data/`) und in Railway „New Project → Deploy from GitHub repo“ wählen.
2. Unter **Variables** die Umgebungsvariablen eintragen (siehe oben). `PORT` musst du nicht setzen, das macht Railway. `DASHBOARD_URL` auf die öffentliche Railway-Adresse setzen (z. B. `https://nexbot-production.up.railway.app`).
3. Rechtsklick auf den Service → **Add Volume** (oder Settings → Volumes). Mount-Pfad: `/data`.
4. Variable `NEXBOT_DATA_DIR=/data` hinzufügen, damit `store.json` und `transcripts/` im Volume landen. Alternativ Mount-Pfad `/app/data` wählen, dann braucht man `NEXBOT_DATA_DIR` nicht.
5. Unter **Settings → Networking → Generate Domain** eine öffentliche Adresse erzeugen und diese als `DASHBOARD_URL` eintragen (und im Discord Portal als Redirect `.../auth/callback`).
6. Deploy starten. Im Log sollte `Webseite & Dashboard laufen auf http://0.0.0.0:...` stehen. Danach `https://DEINE-DOMAIN/health` öffnen (muss `{"ok":true}` zeigen) und `https://DEINE-DOMAIN/dashboard` testen.

**Render (Schritt für Schritt)**

1. Projekt auf GitHub hochladen und in Render „New → Web Service“ wählen.
2. Einstellungen: Runtime **Node**, Build Command `npm install`, Start Command `npm start`.
3. Unter **Environment** die Umgebungsvariablen eintragen (siehe oben). `DASHBOARD_URL` auf die Render-Adresse setzen (z. B. `https://nexbot.onrender.com`). Render setzt `PORT` automatisch.
4. Unter **Disks → Add Disk** einen dauerhaften Speicher anlegen (persistente Disks brauchen bei Render einen kostenpflichtigen Instanztyp). Mount-Pfad z. B. `/data`, dann Variable `NEXBOT_DATA_DIR=/data` setzen. Alternativ Mount-Pfad `/opt/render/project/src/data` wählen, dann liegt `data/` direkt im Projekt.
5. Deploy starten, `https://DEINE-DOMAIN/health` prüfen und im Discord Developer Portal den Redirect `https://DEINE-DOMAIN/auth/callback` eintragen.

Hinweis: Kostenlose Instanzen bei manchen Anbietern schlafen ein oder haben keinen dauerhaften Speicher. Für einen Bot, der 24/7 online sein soll, ist ein immer laufender Service mit Volume/Disk nötig.
