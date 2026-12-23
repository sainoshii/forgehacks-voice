/**
 * Общие доменные типы детектора. Перенесены из проекта Qalqan (см. README, раздел «Provenance»).
 */

export const LANGUAGES = ["ru", "kk"] as const;
export type Language = (typeof LANGUAGES)[number];

/** Типы мошеннических схем социальной инженерии. */
export const SCAM_TYPES = [
  "fake_security_service", // «служба безопасности банка»: операция, утечка, нужно спасать деньги
  "safe_account", // перевод на «безопасный / резервный счёт»
  "code_request", // выманивание кода из SMS, CVV, PIN, пароля
  "phishing_link", // ссылка на поддельный сайт / «приложение банка»
  "official_impersonation", // «полиция», «КНБ», «Нацбанк», «АФМ», «суд»
  "relative_in_trouble", // «мама, я попал в беду, срочно скинь деньги»
  "investment", // гарантированный доход, крипта, «брокер»
  "prize_or_delivery", // выигрыш, посылка, «компенсация» за комиссию
  "marketplace", // «покупатель» с поддельной оплатой / ссылкой на доставку
  "tech_support", // «вирус на компьютере», удалённый доступ
  "utility", // «отключим свет за неуплату»
] as const;
export type ScamType = (typeof SCAM_TYPES)[number];

export const SCAM_TYPE_LABELS: Record<ScamType, string> = {
  fake_security_service: "Ложная служба безопасности",
  safe_account: "«Безопасный счёт»",
  code_request: "Выманивание кода / CVV",
  phishing_link: "Фишинговая ссылка",
  official_impersonation: "Лжесотрудник госоргана",
  relative_in_trouble: "«Родственник в беде»",
  investment: "Инвестиционное мошенничество",
  prize_or_delivery: "Выигрыш / доставка",
  marketplace: "Мошенничество на маркетплейсе",
  tech_support: "Ложная техподдержка",
  utility: "Ложная коммунальная служба",
};

/** Порог высокого риска: с него разговор считается мошенническим. */
export const HIGH_RISK = 70;
