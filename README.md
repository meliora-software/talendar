# Talendar: church birthdays on Telegram

Members of the church Telegram group save their birth date in a Mini App. Every morning at 08:00 (Romania time) the bot posts "La mulți ani" in the group for whoever has a birthday that day. Members also see a list of upcoming birthdays (day and month only, never the year).

## Linking the church group (once)

1. In Telegram, add the bot to the church group (group info → Add members → search the bot).
2. A group admin types `/setgroup` in the group. The bot confirms and posts a button members can tap to add their birth date.
3. Only people in that group can open the app's data or get greeted. Someone who leaves the group stops being greeted and disappears from the list.

The data lives in `data/users.json`. Back it up now and then. To remove a member's entry, delete it there while the server is stopped.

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
