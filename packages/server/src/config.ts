import { WIDGET_ROLL_INTERVAL_SEC } from '@gamedeck/shared';

/** Все настройки — из переменных окружения, с безопасными значениями по умолчанию. */
export const config = {
  host: process.env.HOST ?? '0.0.0.0',
  port: Number(process.env.PORT ?? 3000),
  /** Сколько ждать отключившегося игрока, прежде чем убрать его из комнаты. */
  disconnectGraceMs: Number(process.env.DISCONNECT_GRACE_MS ?? 60_000),
  /**
   * postgres://user:pass@host:5432/db — настоящий PostgreSQL.
   * Любой другой путь — встроенный PGlite с файлами в этой папке (ничего не нужно ставить).
   */
  databaseUrl: process.env.DATABASE_URL ?? './data/pglite',
  /** Сколько монет получает новый игрок. Уже зарегистрированных не касается. */
  startingCoins: Number(process.env.STARTING_COINS ?? 0),
  logLevel: process.env.LOG_LEVEL ?? 'info',
  /**
   * Токен бота от @BotFather. Им проверяется подпись initData, это чистая математика без сети.
   * Без токена вход через Telegram выключен — играть можно анонимно из браузера.
   */
  telegramBotToken: process.env.BOT_TOKEN || null,
  /** Сколько initData считается свежей (сутки — как у популярных Mini App). */
  telegramInitDataMaxAgeSec: Number(process.env.TELEGRAM_INIT_DATA_MAX_AGE ?? 86_400),
  /** Ссылка на Mini App вида https://t.me/<бот>/<short name>. Из неё клиент делает приглашения в комнату. */
  telegramAppUrl: process.env.TELEGRAM_APP_URL || null,
  /**
   * «1» — закрытый режим: играть можно только внутри Telegram Mini App.
   * Требует BOT_TOKEN: обычный браузер получает отказ на сокете и в игровых HTTP-ручках.
   */
  telegramOnly: process.env.TELEGRAM_ONLY === '1',
  /**
   * «1» — сервер сам получает сообщения бота (long polling) и присылает игрокам виджет «Кубик удачи».
   * Для этого нужен доступ к api.telegram.org, из России — через telegramProxyUrl.
   */
  telegramBotPolling: process.env.TELEGRAM_BOT_POLLING === '1',
  /**
   * «0» — бот не присылает виджет «Кубик удачи» в чат (Telegram может временно отключить виджеты)
   * и не заменяет старые виджеты после выката. На /start, /dice и «🎲 Кубик удачи» бот отвечает
   * кнопкой в Mini App, где тот же виджет стоит на главной. По умолчанию виджет в чате включён.
   */
  telegramChatWidget: process.env.TELEGRAM_CHAT_WIDGET !== '0',
  /** HTTP-прокси для запросов к api.telegram.org, например http://xray:8118. Пусто — напрямую. */
  telegramProxyUrl: process.env.TELEGRAM_PROXY_URL || null,
  /** Раз в сколько секунд игроку приходит бросок в виджете. Меньше трёх часов — только для проверки. */
  widgetRollIntervalSec: Number(process.env.WIDGET_ROLL_INTERVAL_SEC ?? WIDGET_ROLL_INTERVAL_SEC),
};
