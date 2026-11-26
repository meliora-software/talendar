import { Bot, InlineKeyboard } from 'grammy';
import { getUser, getGroup, setGroup, deleteGroup, moveGroup } from './store.js';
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

export function createBot(token, { webAppUrl, greetingTime, onGroupChange, helpDeleteAfterMs = 60_000, apiRoot }) {
  // apiRoot lets tests point the bot at a fake Telegram; normally it's unset.
  const bot = new Bot(token, apiRoot ? { client: { apiRoot } } : undefined);
  // Opens the bot's Main Mini App right on top of the current chat (the group), without
  // switching to the bot's private chat. Needs "Main Mini App" enabled in @BotFather.
  // The group id travels in startapp (signed by Telegram) so the app shows that group first.
  const appLink = (ctx) => `https://t.me/${ctx.me.username}?startapp=g${ctx.chat.id}`;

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

  // Each group links itself, by one of its admins. Several groups can be linked; each is separate.
  bot.command('setgroup', async (ctx) => {
    if (!isGroup(ctx)) {
      return ctx.reply('Comanda asta merge într-un grup. 🙂 Adaugă-mă în grup și scrie /setgroup acolo.');
    }
    if (!(await isGroupAdmin(ctx))) return deleteQuietly(ctx);
    const existing = await getGroup(ctx.chat.id);
    await setGroup(ctx.chat.id, { title: ctx.chat.title ?? '', linkedAt: existing?.linkedAt ?? new Date().toISOString() });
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
  // There is no /help: in groups, quietly remove it so it doesn't clutter the chat.
  bot.command('help', async (ctx) => {
    if (isGroup(ctx)) await deleteQuietly(ctx);
  });

  // /calendar: what members use to see their date and open the app.
  bot.command('calendar', async (ctx) => {
    const inGroup = isGroup(ctx);
    // Anonymous admins post as the group, so there is no person to look up.
    const anonymous = ctx.message?.sender_chat?.id === ctx.chat.id;
    const saved = !anonymous && ctx.from ? await getUser(ctx.from.id) : null;

    let text, label;
    if (saved?.birthDate) {
      text =
        `Ți-am notat ziua: ${dayMonthRo(saved.birthDate)} 🎂\n\n` +
        `• De ziua ta îți trimit o urare pe grup, ca să te sărbătorim cu toții. 🎉\n` +
        '• Apasă butonul de mai jos ca să vezi zilele de naștere din grup sau ca să-ți schimbi data.';
      label = '📅 Vezi zilele de naștere';
    } else {
      text =
        'Sunt aici ca să nu uităm nicio zi de naștere! 🎂\n\n' +
        '• Apasă butonul de mai jos și spune-mi când e ziua ta. Durează doar câteva secunde.\n' +
        `• De ziua ta îți trimit o urare pe grup, ca să te sărbătorim cu toții. 🎉`;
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

  // Stop greeting and showing birthdays in this group.
  bot.command('unsetgroup', async (ctx) => {
    if (!isGroup(ctx)) return ctx.reply('Comanda asta merge într-un grup.');
    if (!(await isGroupAdmin(ctx))) return deleteQuietly(ctx);
    const removed = await deleteGroup(ctx.chat.id);
    onGroupChange?.();
    return ctx.reply(removed
      ? 'Am înțeles. 👋 Nu mai trimit urări aici, iar zilele de naștere nu mai sunt arătate acestui grup. Poți reveni oricând cu /setgroup.'
      : 'Grupul acesta nu era legat. Folosește /setgroup ca să încep. 🙂');
  });

  // Bot removed from a group (or the group deleted): forget it.
  bot.on('my_chat_member', async (ctx) => {
    const status = ctx.myChatMember.new_chat_member.status;
    if ((status === 'left' || status === 'kicked') && (await deleteGroup(ctx.chat.id))) {
      console.log(`Removed from group ${ctx.chat.id}; unlinked it`);
      onGroupChange?.();
    }
  });

  // Keep the stored title current, for the app's list headings.
  bot.on('message:new_chat_title', async (ctx) => {
    if (await getGroup(ctx.chat.id)) await setGroup(ctx.chat.id, { title: ctx.message.new_chat_title });
  });

  // When a group is upgraded to a supergroup its id changes; follow it.
  bot.on('message:migrate_to_chat_id', async (ctx) => {
    if (await moveGroup(ctx.chat.id, ctx.message.migrate_to_chat_id)) onGroupChange?.();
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
    { command: 'calendar', description: 'Zilele de naștere din grup' },
  ]);
  // In groups, regular members only see /calendar in the "/" menu; admins also see /start and /setgroup.
  await bot.api.setMyCommands(
    [{ command: 'calendar', description: 'Zilele de naștere din grup' }],
    { scope: { type: 'all_group_chats' } }
  );
  await bot.api.setMyCommands(
    [
      { command: 'start', description: 'Postează butonul pentru adăugarea zilei de naștere' },
      { command: 'calendar', description: 'Zilele de naștere din grup' },
      { command: 'setgroup', description: 'Trimite urările de ziua de naștere în acest grup' },
      { command: 'unsetgroup', description: 'Oprește urările și lista în acest grup' },
    ],
    { scope: { type: 'all_chat_administrators' } }
  );
  // Long polling is simplest; switch to webhooks later if you prefer.
  bot.start({ onStart: (me) => console.log(`Bot @${me.username} is running`) });
}
