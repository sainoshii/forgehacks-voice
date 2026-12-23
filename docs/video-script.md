# Video script

Length: 2:52, limit 3:00. The voice-over fits a calm pace of about 135 words per minute. Screen recording with an English voice-over and English subtitles.
All calls and names in the video are fictional. Voice-over lines are quoted.

## Scenes

### 1. Hook, 0:00–0:15

**Screen:** dark card with six empty boxes. Digits fill five of them one by one, the sixth stays empty.
Then the name: **Sixth Digit**.

> A scammer can fake a name, a bank and a calm voice. But they still need six digits from you. Sixth Digit is built to warn you before the last one.

### 2. Problem, 0:15–0:31

**Screen:** card with "5,100+ complaints" and "$262M+ lost". Small text: "Account takeover fraud, January to November 2025. Source: FBI, ic3.gov, PSA251125".

> In 2025, account takeover cost people over 262 million dollars by November. The caller scares you, asks for secrecy, then asks for the code.

### 3. Idea, 0:31–0:42

**Screen:** the app, "Ready to listen". The cursor moves to "Put the call on speaker", then to "Sound and text stay in this browser".

> So I built a second pair of ears. Put the call on speaker next to your computer. The conversation never leaves your browser.

### 4. Scam call, 0:42–1:26

**Screen:** press **Scam call** at 0:42 and show it at normal speed, without cuts.
Caption all the time: "Sample call, fed in as text".

| Video | Call | What happens | Voice-over |
|---|---|---|---|
| 0:42 | 0 s | first line, "No warning signs" | "Here is a sample call. It starts politely, with someone from your bank." |
| 0:50 | 8 s | question about a new phone | "He asks about a new phone. Nothing alarming yet." |
| 0:58 | 16 s | "Be careful", Fear is ticked | "Now, fear: someone else has signed in as you. The app says, be careful." |
| 1:06 | 24 s | Isolation is ticked | "Then, isolation: don't tell anyone, not even your family." |
| 1:14 | 32 s | red "Stop", Demand is ticked | "And the demand: six digits." |
| 1:16 | 34 s | full screen "Stop. Hang up now." | "Stop. It tells you to hang up, and shows the exact sentence that triggered it." |

### 5. Ordinary call, 1:26–1:36

**Screen:** cut to the start screen (off camera: **Show the call**, then **New call**), press **Ordinary call**, play it at double speed (20 seconds become 10). Caption: "Sample call, 2x speed".

> An ordinary call can mention money too. The repair shop wants thirty dollars, and the screen stays calm.

### 6. Live microphone, 1:36–1:49

**Screen:** cut to the start screen (off camera: **New call**), press **Start listening**. A phone on speaker plays a fictional call, its sound is heard in the video,
and the lines appear in the transcript. Caption: "Live microphone, fictional call".

> And this is live: a phone on speaker, and the laptop listening. Speech is recognized right here, without any cloud service.

### 7. Other languages, 1:49–2:00

**Screen:** switch the language to Қазақша and show the end of the Kazakh sample, the "Stop" screen.

> It works in Russian and Kazakh too. Kazakh needed a different speech model: the first one got half the words wrong in noise.

### 8. How it works, 2:00–2:26

**Screen:** the diagram from the README. Highlight each block as it is named.

> How does it decide? One model turns speech into text. Another turns each sentence into its meaning. Six small classifiers, trained for this project, look for contact, fear, isolation, and a demand for a code, money or access. A demand alone is only a warning: couriers ask for codes too. Demand plus pressure means stop.

### 9. Results, 2:26–2:43

**Screen:** card with three lines: "Stop in 40 of 48 scam calls", "false Stop in 5 of 64 ordinary calls",
"YouTube scam calls: 7 of 10". Small text: "First two: English, synthetic calls, cross-validation. Third: transcripts, not used in training".

> On synthetic English calls, it said stop in 40 of 48 scams, and wrongly in 5 of 64 ordinary ones. In ten scam calls from YouTube, it caught seven. It can be wrong.

### 10. End, 2:43–2:52

**Screen:** the "Stop" screen, then the name and the repository link.
Small text: "Built during ForgeHacks December 2026. Part of the training calls comes from Qalqan, an earlier project".

> Sixth Digit was built during ForgeHacks. If someone asks for your code, hang up before the sixth digit.

## Как записывать

1. **Сначала проверка микрофона** на английском: от неё зависит сцена 6. Если вживую работает плохо, сцену 6 вырезать,
   а в сцене 9 добавить на карточку «Live phone audio was tried, but recognition was not reliable enough for this demo».
2. Нажать **Prepare** до записи, чтобы загрузка не попала в видео.
3. Экран записывать через Cmd+Shift+5. Окно браузера 16:9, закладки скрыть, включить «Не беспокоить».
4. Сцену 4 снимать одним куском: секунды в таблице совпадают с приложением.
5. Голос записывать отдельно, по сценам, и накладывать потом. Так проще переснять одну фразу.
6. В кадре не должно быть настоящих имён, номеров, почты и уведомлений.
7. Подсказки «Sample call, fed in as text» не убирать: пример идёт текстом, и зритель должен это знать.
8. Загрузить на YouTube как Public, добавить субтитры из этого файла, открыть ссылку в режиме инкогнито.
