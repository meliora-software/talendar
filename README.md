# Talendar: church birthdays on Telegram

Members of the church Telegram group save their birth date in a Mini App. Every morning at 08:00 (Romania time) the bot posts "La mulți ani" in the group for whoever has a birthday that day. Members also see a list of upcoming birthdays (day and month only, never the year).

## Linking groups

The bot can serve several groups at once, and each one is separate.

1. Add the bot to a group and make it an **admin** with only "Delete messages". Admin rights are needed so Telegram reliably confirms who is a member.
2. A group admin types `/setgroup` in the group. The bot posts a button members can tap to add their birth date.
3. `/unsetgroup` (admins only) stops the bot in that group. Removing the bot from a group does the same automatically.

**Privacy between groups:** a person's birthday is shown only in groups they are a member of, and greeted only there. Someone in two groups sees two separate lists; nobody ever sees birthdays from a group they are not in. Strangers who find the bot see nothing.

The data lives in `data/users.json` (`users` and `groups`). Back it up now and then. To remove a member's entry, delete it there while the server is stopped. Older files with a single linked group are converted automatically on start.

## Original starter notes

Vanilla HTML/JS frontend + a small Node server that validates `initData`, plus a [grammY](https://grammy.dev) bot that opens the app.

```
public/          frontend (no build step)
  index.html     loads telegram-web-app.js
  app.js         theme, user info, MainButton, BackButton, haptics, popup, CloudStorage, API calls
  style.css      uses Telegram's --tg-theme-* CSS variables
src/
  server.js      static files + /api/* (every API call is authenticated by initData)
  initData.js    HMAC-SHA256 validation per core.telegram.org/bots/webapps
  bot.js         /start with a web_app button, sets the chat menu button
test/            node:test unit tests for validation
```

## Setup

1. **Create a bot**: message [@BotFather](https://t.me/BotFather), send `/newbot`, copy the token.
2. **Install**: `npm install`
3. **Expose localhost over HTTPS** (Telegram only opens https URLs), for example:
   ```bash
   cloudflared tunnel --url http://localhost:3000
   ```
   or `ngrok http 3000`. Copy the https URL it prints.
4. **Configure**: `cp .env.example .env`, then set `BOT_TOKEN` and `WEBAPP_URL`.
5. **Run**: `npm run dev`
6. Open your bot in Telegram, send `/start`, tap **Open app**.

The server sets the bot's menu button to the Mini App on startup. If you also want a direct link (`t.me/yourbot/app`), create it in BotFather with `/newapp`.

## Deploy with Docker (Ugreen NAS)

You need an `https://` address that forwards to port 1001 on the NAS.

1. Copy the project to a folder on the NAS, for example `docker/talendar`. Leave out `node_modules`.
2. In that folder, set up `.env`: `BOT_TOKEN`, `WEBAPP_URL` (your https address), and optionally `PUID`, `PGID` (run `id` over SSH) and `HOST_PORT`. Do not set `DEV_SKIP_MEMBERSHIP` or `NO_BOT`.
3. Create the `data` folder. To keep existing birthdays, copy `data/users.json` into it.
4. Stop any other running copy of the bot. Telegram allows only one per token.
5. In the Docker app, create a Project from that folder using `compose.yaml` and deploy it. Over SSH: `sudo docker compose up -d --build`.
6. In @BotFather, set the Main Mini App URL to the same address as `WEBAPP_URL`.

The log should show `Bot @... is running`. To update, copy the new files and run `sudo docker compose up -d --build`.

## How auth works

The frontend sends `Authorization: tma <Telegram.WebApp.initData>` with each request. The server rebuilds the data-check-string, signs it with `HMAC_SHA256(bot_token, "WebAppData")`, compares it with `hash` in constant time, and rejects data older than `INIT_DATA_MAX_AGE`. Handlers receive the verified `auth.data.user`. Never trust `initDataUnsafe` on the server.

## Adding things

- **New API route**: add an entry to `routes` in `src/server.js`. It gets `(req, res, auth)` with a verified user.
- **Production**: deploy anywhere that runs Node behind HTTPS, set `WEBAPP_URL` to that domain. For many users, switch the bot from long polling to webhooks.
- **Debug in Telegram**: on Telegram Desktop/macOS enable WebView inspection (Settings → Advanced → Experimental), or use Android's `chrome://inspect`.

## Scripts

- `npm run dev` restarts on file changes
- `npm start`
- `npm test`
