import { useLayoutEffect, useState } from "react";
import type { CallLanguage } from "@/lib/call/messages";
import { useCall } from "@/lib/call/use-call";
import { CallScreen } from "./CallScreen";
import "./style.css";

const languageKey = "call.language";

function initialLanguage(): CallLanguage {
  try {
    const saved = localStorage.getItem(languageKey);
    if (saved === "ru" || saved === "kk" || saved === "en") return saved;
  } catch {
    // Хранилище может быть отключено настройками браузера.
  }
  const language = navigator.language.toLowerCase().split("-")[0];
  return language === "ru" || language === "kk" ? language : "en";
}

export function App() {
  const { state, engine } = useCall();
  const [language, setLanguage] = useState(initialLanguage);

  useLayoutEffect(() => {
    document.documentElement.lang = language;
    try {
      localStorage.setItem(languageKey, language);
    } catch {
      // В этом случае выбор действует до перезагрузки страницы.
    }
  }, [language]);

  return <CallScreen state={state} engine={engine} language={language} onLanguageChange={setLanguage} />;
}
