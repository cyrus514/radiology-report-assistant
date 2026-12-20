# Radiology Report Writer

A web page that turns a radiologist's dictation, in French or English, into a formal report ready to copy.

It runs as a Claude artifact: the page asks Claude, on the reader's own account, to write the report. Opened anywhere else it still loads, but only does basic formatting.

## Dictating

Choose the spoken language (French by default) and press **Dictate** beside the box you want to fill. Open the separate fields to dictate just the conclusion. Press either button to stop. Claude turns speech into text. Where dictation isn't available, the button focuses the box and explains the other ways to dictate, such as Windows+H. The spoken language is saved separately from the report language.

## How it works

1. **Match.** `matcher.js` finds the closest templates from the words of the dictation. This happens in the page.
2. **Write.** `report.js` sends Claude the dictation with up to six templates. If one fits, its order is followed. If none does, the common parts of the closest ones are combined, and the page says which.
3. **Ask.** If the dictation is contradictory or unfinished, Claude asks up to three questions instead of writing.
4. **Review recommendations.** By default Claude compares dictated recommendations with up to 12 matching rules. A clear difference is flagged for review and the dictated advice stands. Claude can add up to two short recommendations per report when they matter. Turn the option off to keep only dictated advice. Basic formatting doesn't check or add recommendations.
5. **Check and copy.** The page warns about numbers, sides and recommendations that don't match the dictation. New recommendations have a dotted underline. Review their sources above the report or remove a sentence there. Copy includes the remaining sentences as plain text. The links and checks stay on the page.

Open **Follow-up guidance** below the templates to review the rules. Edit `library/recommendations.txt` with one rule per line in the form `id|title|triggers|guidance|basis|source keys`. Separate alternatives with `;` and join required word starts with `+`. Triggers hold letters and digits only. Matching ignores accents and case. Source keys are comma-separated and refer to `library/guides.txt`. See [NOTICE.md](NOTICE.md) for the basis of each rule.

## Files

| File | What it is |
| --- | --- |
| `index.html`, `app.js` | the page |
| `text.js` | cleaning text and reading numbers, shared by the files below |
| `matcher.js`, `report.js` | matching, the request to Claude, reading and checking the answer |
| `library/` | the templates, matching words, follow-up rules and sources, as text files to edit |
| `data/` | built from `library/` by `build.ps1`; don't edit by hand |
| `build.ps1`, `serve.ps1` | rebuild `data/`, and a small local server for trying the page |
| `test/` | checks, with invented dictations only |
| `NOTICE.md` | where the templates and rules come from |

## Working on it

```powershell
.\build.ps1                # rebuild data/ after editing library/
.\serve.ps1                # then open http://localhost:8765/ and http://localhost:8765/test/
node test/run.js           # the same checks as /test/, without a browser, plus this file's links and file names
# Open http://localhost:8765/test/page.html for page tests with a stand-in for Claude.
```

Commit `data/` together with the `library/` change it comes from. Each pull request runs the same checks, and fails when `data/` is out of date.

## Limits

- The templates have not been reviewed by RSNA, the ACR or any other body. See [NOTICE.md](NOTICE.md) for where each comes from.
- Guidance is selective. Word matching can miss findings or retrieve rules that don't apply. The automatic checks compare numbers, sides and recommendations, and can miss a change in meaning. Review every report and recommendation before signing.
- Leave names, file numbers and other patient identifiers out of a dictation. It is sent to Claude.
- Never put patient information in this repository.
