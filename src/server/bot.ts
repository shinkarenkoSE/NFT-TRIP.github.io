import { Api, Bot, GrammyError, HttpError, InlineKeyboard } from "grammy";
import type { UserStore } from "./store.js";
import type { TelegramUser } from "./telegram-auth.js";

interface BotOptions {
  token: string;
  channelId: string;
  channelUrl: string;
  appBaseUrl: string;
  store: UserStore;
}

const welcomeText =
  "NFT TRIP\n\nПодпишись на канал, затем подключи TON-кошелёк. Приватные ключи всегда остаются в твоём кошельке.";

function toTelegramUser(from: {
  id: number;
  first_name: string;
  last_name?: string;
  username?: string;
  language_code?: string;
}): TelegramUser {
  return from;
}

export async function isChannelMember(
  api: Api,
  channelId: string,
  userId: number
): Promise<boolean> {
  const member = await api.getChatMember(channelId, userId);
  return (
    member.status === "creator" ||
    member.status === "administrator" ||
    member.status === "member" ||
    (member.status === "restricted" && member.is_member)
  );
}

export function createBot(options: BotOptions): Bot {
  const bot = new Bot(options.token);

  const subscriptionKeyboard = new InlineKeyboard()
    .url("Подписаться на канал", options.channelUrl)
    .row()
    .text("Проверить подписку", "check_subscription");

  const appKeyboard = new InlineKeyboard().webApp(
    "Открыть NFT TRIP",
    options.appBaseUrl
  );

  const isSubscribed = (userId: number) =>
    isChannelMember(bot.api, options.channelId, userId);

  const privateChat = bot.chatType("private");

  privateChat.command("start", async (ctx) => {
    if (!ctx.from) return;
    await options.store.upsertTelegramUser(toTelegramUser(ctx.from));

    try {
      if (await isSubscribed(ctx.from.id)) {
        await options.store.markSubscriptionVerified(ctx.from.id);
        await ctx.reply(`${welcomeText}\n\nПодписка подтверждена.`, {
          reply_markup: appKeyboard
        });
        return;
      }
    } catch (error) {
      console.error("Could not check channel membership", error);
    }

    await ctx.reply(`${welcomeText}\n\nСначала подпишись на канал.`, {
      reply_markup: subscriptionKeyboard
    });
  });

  bot.command("start", async (ctx) => {
    await ctx.reply("NFT TRIP работает в личном чате с ботом.", {
      reply_markup: new InlineKeyboard().url(
        "Открыть бота",
        `https://t.me/${ctx.me.username}?start=nft_trip`
      )
    });
  });

  privateChat.callbackQuery("check_subscription", async (ctx) => {
    if (!ctx.from) return;
    await options.store.upsertTelegramUser(toTelegramUser(ctx.from));

    try {
      if (!(await isSubscribed(ctx.from.id))) {
        await ctx.answerCallbackQuery({
          text: "Подписка пока не найдена.",
          show_alert: true
        });
        return;
      }

      await options.store.markSubscriptionVerified(ctx.from.id);
      await ctx.answerCallbackQuery({ text: "Подписка подтверждена" });
      await ctx.editMessageText(
        `${welcomeText}\n\nПодписка подтверждена. Подключи кошелёк.`,
        { reply_markup: appKeyboard }
      );
    } catch (error) {
      console.error("Could not check channel membership", error);
      await ctx.answerCallbackQuery({
        text: "Не удалось проверить подписку. Попробуй позже.",
        show_alert: true
      });
    }
  });

  bot.catch((error) => {
    const cause = error.error;
    if (cause instanceof GrammyError) {
      console.error("Telegram API error", cause.description);
    } else if (cause instanceof HttpError) {
      console.error("Telegram network error", cause);
    } else {
      console.error("Telegram bot error", cause);
    }
  });

  return bot;
}
