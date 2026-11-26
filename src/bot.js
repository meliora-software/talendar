import { Bot, InlineKeyboard } from 'grammy';
import { getSetting, setSetting, getUser } from './store.js';
import { dayMonthRo } from './birthdays.js';

const isGroup = (ctx) => ctx.chat?.type === 'group' || ctx.chat?.type === 'supergroup';

/** True for the group's owner and admins, including admins posting anonymously as the group. */
export async function isGroupAdmin(ctx) {
  if (ctx.message?.sender_chat?.id === ctx.chat.id) return true; // anonymous admin
  if (!ctx.from) return false;
  try {
    const member = await ctx.getChatMember(ctx.from.id);
    return member.status === 'creator' || member.status === 'administrator';
  } catch {
    return false;
  }
}

/** Remove a member's command from the group. Works only if the bot may delete messages. */
async function deleteQuietly(ctx) {
  try { await ctx.deleteMessage(); } catch { /* bot is not an admin with delete rights: ignore */ }
}

export function createBot(token, { webAppUrl, greetingTime, onGroupChange, helpDeleteAfterMs = 60_000 }) {
  const bot = new Bot(token);
  // Opens the bot's Main Mini App right on top of the current chat (the group), without
  // switching to the bot's private chat. Needs "Main Mini App" enabled in @BotFather.
  const appLink = (ctx) => `https://t.me/${ctx.me.username}?startapp`;

  bot.command('start', async (ctx) => {
    if (isGroup(ctx)) {
      // Only admins may make the bot post the button in the group; others are ignored.
      if (!(await isGroupAdmin(ctx))) return deleteQuietly(ctx);
      return ctx.reply('Hai să nu uităm nicio zi de naștere! 🎂 Apasă butonul și adaugă-ți ziua. Aplicația se deschide chiar aici.', {
        reply_markup: new InlineKeyboard().url('🎂 Adaugă data nașterii', appLink(ctx)),
      });
    }
    return ctx.reply('Salut! 👋 Mă bucur să te cunosc!\n\nCa să te putem sărbători împreună cu toată familia bisericii, spune-mi când e ziua ta. Durează doar câteva secunde! 🎂', {
      reply_markup: new InlineKeyboard().webApp('Deschide aplicația', webAppUrl),
    });
  });

  // Run once inside the church group by one of its admins.
  bot.command('setgroup', async (ctx) => {
    if (!isGroup(ctx)) {
      return ctx.reply('Comanda asta merge în grupul bisericii. 🙂 Adaugă-mă în grup și scrie /setgroup acolo.');
    }
    if (!(await isGroupAdmin(ctx))) return deleteQuietly(ctx);
    await setSetting('groupChatId', ctx.chat.id);
    onGroupChange?.();
    return ctx.reply(
      `Salutare tuturor! 👋 M-am instalat aici ca să nu uităm nicio zi de naștere.\n\n` +
        `În fiecare dimineață la ${greetingTime} vă anunț cine e sărbătorit, ca să-i putem ura cu toții „La mulți ani”. 🎉\n\n` +
        'Apăsați butonul de mai jos și spuneți-mi când e ziua voastră. 🎂',
      { reply_markup: new InlineKeyboard().url('🎂 Adaugă data nașterii', appLink(ctx)) }
    );
  });

  // Help for regular members, with a button that opens the app.
  // In the group, both the command and the reply disappear after a minute to keep the chat tidy.
  bot.command('help', async (ctx) => {
    const inGroup = isGroup(ctx);
    // Anonymous admins post as the group, so there is no person to look up.
    const anonymous = ctx.message?.sender_chat?.id === ctx.chat.id;
    const saved = !anonymous && ctx.from ? await getUser(ctx.from.id) : null;

    let text, label;
    if (saved?.birthDate) {
      text =
        `Ți-am notat ziua: ${dayMonthRo(saved.birthDate)} 🎂\n\n` +
        `• De ziua ta, la ${greetingTime}, îți trimit o urare pe grup, ca să te sărbătorim cu toții. 🎉\n` +
        '• Apasă butonul de mai jos ca să vezi zilele de naștere din grup sau ca să-ți schimbi data.';
      label = '📅 Vezi zilele de naștere';
    } else {
      text =
        'Sunt aici ca să nu uităm nicio zi de naștere! 🎂\n\n' +
        '• Apasă butonul de mai jos și spune-mi când e ziua ta. Durează doar câteva secunde.\n' +
        `• De ziua ta, la ${greetingTime}, îți trimit o urare pe grup, ca să te sărbătorim cu toții. 🎉`;
      label = '🎂 Adaugă data nașterii';
    }
    const button = inGroup
      ? new InlineKeyboard().url(label, appLink(ctx))
      : new InlineKeyboard().webApp(label, webAppUrl);
    const reply = await ctx.reply(text, { reply_markup: button });

    if (inGroup) {
      const chatId = ctx.chat.id;
      const ids = [ctx.message.message_id, reply.message_id];
      setTimeout(() => {
        for (const id of ids) {
          // The member's command needs "Delete messages" rights; the bot's own reply never does.
          bot.api.deleteMessage(chatId, id).catch(() => {});
        }
      }, helpDeleteAfterMs).unref?.();
    }
  });

  // When a group is upgraded to a supergroup its id changes; follow it.
  bot.on('message:migrate_to_chat_id', async (ctx) => {
    if (ctx.chat.id === (await getSetting('groupChatId'))) {
      await setSetting('groupChatId', ctx.message.migrate_to_chat_id);
      onGroupChange?.();
    }
  });

  bot.catch((err) => console.error('Bot error:', err.error));
  return bot;
}

export async function startBot(bot, webAppUrl) {
  await bot.api.setChatMenuButton({
    menu_button: { type: 'web_app', text: 'Deschide', web_app: { url: webAppUrl } },
  });
  await bot.api.setMyCommands([
    { command: 'start', description: 'Deschide aplicația' },
    { command: 'help', description: 'Cum funcționează botul' },
  ]);
  // In groups, regular members only see /help in the "/" menu; admins also see /start and /setgroup.
  await bot.api.setMyCommands(
    [{ command: 'help', description: 'Cum funcționează botul' }],
    { scope: { type: 'all_group_chats' } }
  );
  await bot.api.setMyCommands(
    [
      { command: 'start', description: 'Postează butonul pentru adăugarea zilei de naștere' },
      { command: 'help', description: 'Cum funcționează botul' },
      { command: 'setgroup', description: 'Trimite urările de ziua de naștere în acest grup' },
    ],
    { scope: { type: 'all_chat_administrators' } }
  );
  // Long polling is simplest; switch to webhooks later if you prefer.
  bot.start({ onStart: (me) => console.log(`Bot @${me.username} is running`) });
}
