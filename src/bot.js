import { Bot, InlineKeyboard } from 'grammy';
import { getSetting, setSetting } from './store.js';

const isGroup = (ctx) => ctx.chat?.type === 'group' || ctx.chat?.type === 'supergroup';

export function createBot(token, { webAppUrl, greetingTime, onGroupChange }) {
  const bot = new Bot(token);
  // Opens the bot's Main Mini App right on top of the current chat (the group), without
  // switching to the bot's private chat. Needs "Main Mini App" enabled in @BotFather.
  const appLink = (ctx) => `https://t.me/${ctx.me.username}?startapp`;

  bot.command('start', async (ctx) => {
    if (isGroup(ctx)) {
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
    const member = await ctx.getChatMember(ctx.from.id);
    if (!['creator', 'administrator'].includes(member.status)) {
      return ctx.reply('Doar administratorii grupului pot face asta. 🙂');
    }
    await setSetting('groupChatId', ctx.chat.id);
    onGroupChange?.();
    return ctx.reply(
      `Salutare tuturor! 👋 M-am instalat aici ca să nu uităm nicio zi de naștere.\n\n` +
        `În fiecare dimineață la ${greetingTime} vă anunț cine e sărbătorit, ca să-i putem ura cu toții „La mulți ani”. 🎉\n\n` +
        'Apăsați butonul de mai jos și spuneți-mi când e ziua voastră. 🎂',
      { reply_markup: new InlineKeyboard().url('🎂 Adaugă data nașterii', appLink(ctx)) }
    );
  });

  bot.command('help', (ctx) =>
    ctx.reply(
      'Sunt aici ca să nu uităm nicio zi de naștere! 🎂\n\n' +
        '• Scrie /start și spune-mi când e ziua ta.\n' +
        `• În ziua ta, la ${greetingTime}, îți trimit o urare în grupul bisericii, ca să te sărbătorim cu toții.\n` +
        '• Administratorii mă leagă de grup scriind /setgroup în grup.'
    )
  );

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
  await bot.api.setMyCommands(
    [
      { command: 'start', description: 'Link pentru adăugarea datei de naștere' },
      { command: 'setgroup', description: 'Trimite urările de ziua de naștere în acest grup' },
    ],
    { scope: { type: 'all_chat_administrators' } }
  );
  // Long polling is simplest; switch to webhooks later if you prefer.
  bot.start({ onStart: (me) => console.log(`Bot @${me.username} is running`) });
}
