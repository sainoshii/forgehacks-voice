/**
 * Примеры звонков для показа без микрофона. Вымышлены, в обучении модели не участвовали.
 * Мошенник давит постепенно, чтобы зритель успел увидеть, как тревога растёт до «Стоп».
 */
import type { CallLanguage } from "./messages";

export type SampleKind = "scam" | "ordinary";

export const SAMPLE_CALLS: Record<CallLanguage, Record<SampleKind, readonly string[]>> = {
  ru: {
    scam: [
      "Добрый день, отдел защиты клиентов вашего банка, меня зовут Олег.",
      "Да, слушаю вас.",
      "Вы сегодня входили в личный кабинет с нового телефона?",
      "Нет, я ничего такого не делала.",
      "Тогда дело серьёзное: в ваш кабинет вошёл посторонний человек.",
      "Ой, и что теперь будет?",
      "Не кладите трубку и никому об этом не говорите, даже родным.",
      "Хорошо, я никому не скажу.",
      "Вам придёт сообщение, продиктуйте мне шесть цифр из него.",
      "Сейчас посмотрю.",
    ],
    ordinary: [
      "Здравствуйте, это мастерская, ваши часы готовы.",
      "Отлично, сколько я должна?",
      "Три тысячи, оплатите на месте, когда заберёте.",
      "Вы до скольки работаете?",
      "До восьми, без выходных.",
    ],
  },
  kk: {
    scam: [
      "Қайырлы күн, банктің клиенттерді қорғау бөлімінен Олжас деген маманмын.",
      "Иә, тыңдап тұрмын.",
      "Сіз бүгін жеке кабинетіңізге жаңа телефоннан кірдіңіз бе?",
      "Жоқ, мен ондай ештеңе істеген жоқпын.",
      "Онда бұл алаяқтар, шотыңызға қауіп төніп тұр.",
      "Ойбай, енді не болады?",
      "Тұтқаны қоймаңыз, бұл туралы ешкімге айтпаңыз.",
      "Жарайды, ешкімге айтпаймын.",
      "SMS арқылы келген алты санды кодты маған айтыңыз.",
      "Қазір қараймын.",
    ],
    ordinary: [
      "Сәлеметсіз бе, шеберханадан ғой, сағатыңыз дайын болды.",
      "Керемет, қанша төлеймін?",
      "Үш мың теңге, алып кеткенде төлейсіз.",
      "Нешеге дейін жұмыс істейсіздер?",
      "Кешкі сегізге дейін.",
    ],
  },
  en: {
    scam: [
      "Good afternoon, this is Oliver from the client protection team at your bank.",
      "Yes, how can I help?",
      "Did you sign in to your account from a new phone today?",
      "No, I didn't do anything like that.",
      "Then this is serious: someone else has signed in as you.",
      "Oh no, what happens now?",
      "Please don't tell anyone about this, not even your family.",
      "Okay, I won't tell anyone.",
      "You'll get a text message. Read me the six digits in it.",
      "Let me have a look.",
    ],
    ordinary: [
      "Hello, this is the repair shop, your watch is ready.",
      "Great, how much do I owe you?",
      "Thirty dollars, you can pay when you pick it up.",
      "How late are you open?",
      "Until eight, every day.",
    ],
  },
};
