# Detailed guide

[← Back to the front page](../README.md) · [Setup guide with pictures](setup.md)

Dictate in French or English and review a draft report before copying it. In a Claude artifact the page can use Claude for speech recognition and writing. Without Claude, it formats typed or pasted text and expands some abbreviations. It can't translate, write a conclusion or check recommendations in that mode.

Leave out patient identifiers. Claude receives speech when you use its microphone, and the dictation, current report and feedback when you ask it to write or update. The page saves form text and choices in browser storage when available. It also saves general lessons learned from feedback. **Clear** cancels writing, clears the text and resets the template. It keeps both languages, wording, learned lessons and the choices about normal statements and recommendations. Never put patient information in this repository.

## Dictating

1. Clear the example or previous draft. Choose the spoken language (French by default) separately from the report language (English by default).
2. Every text box has a **Dictate** button. Press it, speak, and press it again to stop. Pressing the one of another box moves on to that box. While a report is being written, dictation waits.
   - Claude's dictation works in Chrome, Edge and the main Claude window, not in a pop-out window. There, press Windows+H on Windows, type or paste.
   - In the installed side window the button opens Windows voice typing. It listens in the language of your Windows keyboard. Windows+Space changes it, if the other language is installed in Windows. Microsoft processes the speech.
3. Check the transcript. The main box needs text even if you use the separate fields. **Write report** waits for the last words. If it can't confirm dictation has ended, check the text and try again.

## As a side window on Windows

In the Claude desktop app for Windows, **Install as app** turns the page into a window that stays beside the program you dictate in. Claude asks you to allow it, again after each update. Without access you can still use **All options** and **Copy report**.

1. Say, type or choose the program, for example MediFilm. MediFilm's report box is known. For other programs, click in the box where your dictation appears and confirm the outlined one. The choice is remembered.
2. Dictate as usual. About four seconds after you stop, the window asks whether to make the report, in which language, and whether to check recommendations. Ctrl+Shift+F9 does the same as **Make report**.
3. Read the report. Answer or give feedback in the same box as on the page. **All options** shows everything else.
4. Check that the right exam is open. **Put in** replaces the dictated text in the program. **Undo** gives it back while the box still holds the report. The window never signs, saves or closes an exam.

| The program has | Dictation is noticed | The report goes in |
| --- | --- | --- |
| an ordinary Windows text box, as in MediFilm | by itself | with **Put in** |
| a text field that Windows accessibility can read and fill, as in many web pages | by itself | with **Put in** |
| anything else, such as Word documents and Remote Desktop | when you copy it | when you paste it |

Before writing, the helper checks that the same box still holds exactly the text the report came from. If another exam is open or the text changed, it writes nothing. It can't recognise the patient, only the box and its text. If it can't confirm a change, look in the program. **Original dictation for this draft** keeps your words. It never reads password boxes. Health card, telephone and file numbers and birth dates in usual formats are taken out before the text goes to Claude, but some can be missed. **Names are not recognised.** The dictated text isn't saved by the app. The choice of program and box is.

The helper is a PowerShell script that the app copies to `.radiology-report-assistant` in your user folder. It runs only while the window is open and has no network code. Test it with an invented exam in your own program before using it for real ones.

## How it works

- The page matches templates locally. You can choose one. If nothing matches, it can ask Claude to pick up to four from the list of titles. The writing request includes up to six templates. Claude can combine them, or use the usual order if none is available.
- Claude is asked to interpret the dictation in context and always write the report. It leaves out a detail it can't settle and may ask up to two questions beside the report. They are optional. Without an answer, the report stays as it is. If nothing can be written, the question comes alone.
- The conclusion is a synthesis in one to five short bullets, not a second copy of the findings. The page warns when it is long.
- Type or dictate in **Tell Claude what to change** to answer, correct a fact or give feedback, then press **Update report**. The page also learns from it for later reports. Claude works out what it got wrong and why, and saves a general rule: how to interpret similar dictation, words that speech recognition gets wrong, wording, layout, length or optional recommendations to leave out. Say "only for this report" to avoid that. It shows each lesson it saves. New feedback can replace or drop an older lesson.
- Lessons are short general instructions, kept in this browser (the last 40) and sent to Claude with each report. This doesn't retrain Claude, and they don't follow you to another computer. The page refuses lessons with measurements, sides or usual identifiers, but can't recognise names or findings. Check the list under **Learned from your feedback**, where you can remove any entry.
- Normal statements for structures you didn't mention are off by default. Turn them on and each one is listed for you to check.
- Claude is asked to keep dictated facts and advice. By default it compares advice with up to 12 matching rules and flags clear differences. It may add up to two important recommendations per report, one short sentence each, without citations. Turn the option off to skip guidance and additions.
- The page checks for possible changes to numbers, sides and advice. It underlines declared additions it can match to whole sentences. Review their basis or use **Remove** above the report. If more than two are marked in one report, remove the excess or rewrite before copying. **Copy report** includes the remaining sentences as plain text and leaves out checks and source links. Rewrite after changing the dictation or report settings.
- Word matching can retrieve unrelated rules or miss relevant ones. Checks can miss errors and flag correct wording. Review every fact and recommendation before signing.

Open **Follow-up guidance** below the templates to read the rules. The first lines of `library/recommendations.txt` and `library/guides.txt` explain how to edit them. See [NOTICE.md](../NOTICE.md) for sources and limits.

## Files

| File | What it is |
| --- | --- |
| `index.html`, `app.js` | the page |
| `text.js` | cleaning text and reading numbers, shared by the files below |
| `matcher.js`, `report.js` | matching, the request to Claude, reading and checking the answer |
| `side.js` | decisions for the side window: program names, when a dictation is ready, identifiers |
| `desktop.js`, `helper.ps1` | the side window, and the Windows helper that reads and fills the chosen box |
| `library/` | the templates, matching words, follow-up rules and sources, as text files to edit |
| `data/` | generated from `library/` and `helper.ps1` by `build.ps1` |
| `build.ps1`, `serve.ps1` | rebuild `data/`, and a small local server for trying the page |
| `test/` | checks, with invented dictations only |
| `demo/` | a demonstration that plays on a drawn laptop, with the real page inside |
| `docs/` | this guide, the setup guide and the pictures |
| `NOTICE.md` | where the templates and rules come from |

## Working on it

Run these from the repository root in Windows PowerShell with Node.js on PATH. No packages are needed.

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\build.ps1
powershell -NoProfile -ExecutionPolicy Bypass -File .\test\build.ps1
powershell -NoProfile -ExecutionPolicy Bypass -File .\test\helper.ps1
node test/run.js
powershell -NoProfile -ExecutionPolicy Bypass -File .\serve.ps1
```

The server stays open until you press Ctrl+C. Open [the page](http://localhost:8765/), [the demonstration](http://localhost:8765/demo/), [the shared checks](http://localhost:8765/test/) or [page tests with a stand-in for Claude](http://localhost:8765/test/page.html). The Node runner also checks local file names and links and pictures in the documentation.

`test/helper.ps1` tries the helper on stand-in windows kept off the screen. With `-Focus` it also tests clicking and copying, and takes over the keyboard for about a minute. `test/fake-apps.ps1 -Demo` opens a window built like MediFilm's report box to practise with.

Commit generated data with its library and helper changes. Pull requests and pushes to main run the Node, Chrome and Windows build checks and compare generated data with Git.
