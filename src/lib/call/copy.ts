/** Все надписи экрана. Язык один для интерфейса и для распознавания: предупреждение должно быть понятно тому, кому звонят. */
import type { CallError, CallStatus } from "./engine";
import type { CallLanguage } from "./messages";
import type { AlertLevel, NextMove } from "../stages/assess";
import type { Stage } from "../stages/types";

export interface Copy {
  languageName: string;
  languageLabel: string;
  tagline: string;
  howTo: string;
  privacy: string;
  /** Заголовок над подготовкой к настоящему звонку, пока модель речи не загружена. */
  listenLive: string;
  loadModels: string;
  downloadNote: string;
  status: Record<CallStatus, string>;
  /** Вместо «Слушаю» и оценки разговора, пока с микрофона не пошёл звук. */
  openingMicrophone: string;
  listen: string;
  stopListening: string;
  newCall: string;
  trySample: string;
  sampleScam: string;
  sampleOrdinary: string;
  /** Пока пример не готов: сколько скачается после нажатия. */
  sampleNote: string;
  /** Пока загружается то, что нужно примеру. */
  loadingSample: { title: string; hint: string };
  processing: string;
  transcript: string;
  transcriptEmpty: string;
  numbersHidden: string;
  stagesTitle: string;
  stages: Record<Stage, string>;
  levels: Record<AlertLevel, string>;
  levelHints: Record<AlertLevel, string>;
  /** Подписи к репликам, на которых поднялась тревога. */
  triggers: Record<Exclude<AlertLevel, "calm">, string>;
  nextTitle: string;
  nextNote: string;
  next: Record<Exclude<NextMove["step"], "demand"> | "demand_code" | "demand_money" | "demand_access", string>;
  stop: { title: string; lead: string; steps: readonly string[]; heard: string; showCall: string; reopen: string };
  mistakes: string;
  errors: Record<CallError, string>;
  /** Сбой распознавания, когда звонок уже закончен. */
  recognitionFinished: string;
}

export const COPY: Record<CallLanguage, Copy> = {
  en: {
    languageName: "English",
    languageLabel: "Language of the call",
    tagline: "Listens to a phone call and warns you before you give away a code or money.",
    howTo: "Put the call on speaker and place the phone next to this computer.",
    privacy: "Sound and text stay in this browser. Nothing is recorded or sent.",
    listenLive: "Listen to a real call",
    loadModels: "Prepare",
    downloadNote: "The first time, about 700 MB is downloaded. Later it opens from the browser's memory.",
    status: { idle: "Not ready yet", loading: "Preparing", ready: "Ready to listen", listening: "Listening", finished: "Call ended" },
    openingMicrophone: "Waiting for the microphone…",
    listen: "Start listening",
    stopListening: "End call",
    newCall: "New call",
    trySample: "Try a sample call",
    sampleScam: "Scam call",
    sampleOrdinary: "Ordinary call",
    sampleNote: "The first time, about 140 MB is downloaded. The microphone isn't used.",
    loadingSample: { title: "Preparing the sample call", hint: "It will start by itself." },
    processing: "Processing",
    transcript: "What was said",
    transcriptEmpty: "Words will appear here once someone speaks.",
    numbersHidden: "Numbers are hidden on purpose",
    stagesTitle: "Scam stages",
    stages: { contact: "Contact", intimidation: "Fear", isolation: "Isolation", demand: "Demand" },
    levels: { calm: "No warning signs", warning: "Be careful", stop: "Stop" },
    levelHints: {
      calm: "So far this sounds like an ordinary call.",
      warning: "This sounds like the start of a scam. Don't share codes or money.",
      stop: "This sounds like a scam.",
    },
    triggers: { warning: "Suspicion started here", stop: 'This triggered "Stop"' },
    nextTitle: "What often comes next",
    nextNote: "Typical for scam calls, not an exact forecast.",
    next: {
      intimidation: "They will scare or rush you",
      isolation: "They will ask you to tell no one",
      demand_code: "They will ask for a code or password",
      demand_money: "They will ask you to send money",
      demand_access: "They will ask you to open a link or install an app",
    },
    stop: {
      title: "Stop. Hang up now.",
      lead: "This call follows the pattern of a scam.",
      steps: ["Don't read out any code.", "Don't send money or install anything.", "Call your bank or relative yourself, using a number you already know."],
      heard: "What triggered the warning",
      showCall: "Show the call",
      reopen: "Show the warning again",
    },
    mistakes: "The app can be wrong. If in doubt, hang up and call back yourself.",
    errors: {
      "no-webgpu": "This browser can't run speech recognition. Open the page in a recent Chrome or Edge on a computer.",
      load: "Couldn't prepare. Check the internet connection and try again.",
      recognition: "Part of the call couldn't be processed. Still listening.",
      microphone: "No access to the microphone. Allow it in the browser settings and try again.",
      "microphone-lost": "The microphone turned off, so the app no longer hears the call. Check it and start again.",
    },
    recognitionFinished: "Part of the call couldn't be processed.",
  },
  ru: {
    languageName: "Русский",
    languageLabel: "Язык разговора",
    tagline: "Слушает телефонный разговор и предупреждает, пока вы не отдали код или деньги.",
    howTo: "Включите громкую связь и положите телефон рядом с компьютером.",
    privacy: "Звук и текст остаются в этом браузере. Ничего не записывается и не отправляется.",
    listenLive: "Слушать настоящий звонок",
    loadModels: "Подготовить",
    downloadNote: "В первый раз скачается около 700 МБ. Потом всё откроется из памяти браузера.",
    status: { idle: "Ещё не готово", loading: "Подготовка", ready: "Можно слушать", listening: "Слушаю", finished: "Звонок окончен" },
    openingMicrophone: "Жду микрофон…",
    listen: "Начать слушать",
    stopListening: "Завершить",
    newCall: "Новый звонок",
    trySample: "Посмотрите пример звонка",
    sampleScam: "Звонок мошенника",
    sampleOrdinary: "Обычный звонок",
    sampleNote: "В первый раз скачается около 140 МБ. Микрофон не нужен.",
    loadingSample: { title: "Готовлю пример звонка", hint: "Он начнётся сам." },
    processing: "Разбираю",
    transcript: "Что было сказано",
    transcriptEmpty: "Здесь появятся слова, когда кто-нибудь заговорит.",
    numbersHidden: "Числа скрыты намеренно",
    stagesTitle: "Стадии обмана",
    stages: { contact: "Знакомство", intimidation: "Запугивание", isolation: "Изоляция", demand: "Требование" },
    levels: { calm: "Тревожных признаков нет", warning: "Будьте осторожны", stop: "Стоп" },
    levelHints: {
      calm: "Пока это похоже на обычный звонок.",
      warning: "Похоже на начало обмана. Не называйте коды и не переводите деньги.",
      stop: "Это похоже на обман.",
    },
    triggers: { warning: "Здесь появилось подозрение", stop: "Здесь сработал «Стоп»" },
    nextTitle: "Что часто бывает дальше",
    nextNote: "Так обычно идут звонки мошенников, это не точный прогноз.",
    next: {
      intimidation: "Вас начнут пугать или торопить",
      isolation: "Попросят никому не говорить",
      demand_code: "Попросят код или пароль",
      demand_money: "Попросят перевести деньги",
      demand_access: "Попросят открыть ссылку или установить приложение",
    },
    stop: {
      title: "Стоп. Положите трубку.",
      lead: "Этот звонок идёт так же, как звонки мошенников.",
      steps: ["Не называйте никаких кодов.", "Не переводите деньги и ничего не устанавливайте.", "Сами позвоните в банк или близкому по номеру, который вы знаете."],
      heard: "На чём сработало предупреждение",
      showCall: "Показать разговор",
      reopen: "Снова показать предупреждение",
    },
    mistakes: "Приложение может ошибаться. Если сомневаетесь, положите трубку и перезвоните сами.",
    errors: {
      "no-webgpu": "Этот браузер не умеет распознавать речь. Откройте страницу в свежем Chrome или Edge на компьютере.",
      load: "Не получилось подготовиться. Проверьте интернет и попробуйте ещё раз.",
      recognition: "Часть разговора не удалось обработать. Продолжаю слушать.",
      microphone: "Нет доступа к микрофону. Разрешите его в настройках браузера и попробуйте снова.",
      "microphone-lost": "Микрофон отключился, приложение больше не слышит разговор. Проверьте его и начните заново.",
    },
    recognitionFinished: "Часть разговора не удалось обработать.",
  },
  kk: {
    languageName: "Қазақша",
    languageLabel: "Әңгіме тілі",
    tagline: "Телефон әңгімесін тыңдап, кодты не ақшаны бермей тұрғанда ескертеді.",
    howTo: "Дауыс зорайтқышты қосып, телефонды компьютердің жанына қойыңыз.",
    privacy: "Дыбыс пен мәтін осы браузерде қалады. Ештеңе жазылмайды және жіберілмейді.",
    listenLive: "Нағыз қоңырауды тыңдау",
    loadModels: "Дайындау",
    downloadNote: "Алғаш рет шамамен 360 МБ жүктеледі. Кейін браузер жадынан ашылады.",
    status: { idle: "Әлі дайын емес", loading: "Дайындалып жатыр", ready: "Тыңдауға дайын", listening: "Тыңдап тұр", finished: "Қоңырау аяқталды" },
    openingMicrophone: "Микрофон қосылуын күтіп тұр…",
    listen: "Тыңдауды бастау",
    stopListening: "Аяқтау",
    newCall: "Жаңа қоңырау",
    trySample: "Қоңыраудың мысалын көріңіз",
    sampleScam: "Алаяқтың қоңырауы",
    sampleOrdinary: "Кәдімгі қоңырау",
    sampleNote: "Алғаш рет шамамен 140 МБ жүктеледі. Микрофон қажет емес.",
    loadingSample: { title: "Мысал дайындалып жатыр", hint: "Ол өзі басталады." },
    processing: "Өңделіп жатыр",
    transcript: "Не айтылды",
    transcriptEmpty: "Біреу сөйлегенде, сөздер осында шығады.",
    numbersHidden: "Сандар әдейі жасырылған",
    stagesTitle: "Алдау кезеңдері",
    stages: { contact: "Танысу", intimidation: "Қорқыту", isolation: "Оқшаулау", demand: "Талап ету" },
    levels: { calm: "Күдікті белгі жоқ", warning: "Сақ болыңыз", stop: "Тоқтаңыз" },
    levelHints: {
      calm: "Әзірге кәдімгі қоңырауға ұқсайды.",
      warning: "Алдаудың басына ұқсайды. Кодты айтпаңыз, ақша аудармаңыз.",
      stop: "Бұл алдауға ұқсайды.",
    },
    triggers: { warning: "Күдік осы жерде пайда болды", stop: "«Тоқтаңыз» ескертуі осы жерде шықты" },
    nextTitle: "Әрі қарай жиі не болады",
    nextNote: "Алаяқтардың қоңырауы әдетте осылай өтеді, бұл дәл болжам емес.",
    next: {
      intimidation: "Сізді қорқытады немесе асықтырады",
      isolation: "Ешкімге айтпауды сұрайды",
      demand_code: "Код немесе құпиясөз сұрайды",
      demand_money: "Ақша аударуды сұрайды",
      demand_access: "Сілтемені ашуды немесе қосымша орнатуды сұрайды",
    },
    stop: {
      title: "Тоқтаңыз. Тұтқаны қойыңыз.",
      lead: "Бұл қоңырау алаяқтардың қоңырауына ұқсайды.",
      steps: ["Ешқандай код айтпаңыз.", "Ақша аудармаңыз, ештеңе орнатпаңыз.", "Банкке немесе жақыныңызға өзіңіз білетін нөмірмен қоңырау шалыңыз."],
      heard: "Ескерту неден іске қосылды",
      showCall: "Әңгімені көрсету",
      reopen: "Ескертуді қайта көрсету",
    },
    mistakes: "Қосымша қателесуі мүмкін. Күмәндансаңыз, тұтқаны қойып, өзіңіз қайта қоңырау шалыңыз.",
    errors: {
      "no-webgpu": "Бұл браузер сөзді тани алмайды. Бетті компьютердегі жаңа Chrome немесе Edge арқылы ашыңыз.",
      load: "Дайындау мүмкін болмады. Интернетті тексеріп, қайталап көріңіз.",
      recognition: "Әңгіменің бір бөлігін өңдеу мүмкін болмады. Тыңдау жалғасып жатыр.",
      microphone: "Микрофонға рұқсат жоқ. Браузер баптауларында рұқсат беріп, қайталап көріңіз.",
      "microphone-lost": "Микрофон өшіп қалды, қосымша әңгімені енді естімейді. Микрофонды тексеріп, қайта бастаңыз.",
    },
    recognitionFinished: "Әңгіменің бір бөлігін өңдеу мүмкін болмады.",
  },
};
