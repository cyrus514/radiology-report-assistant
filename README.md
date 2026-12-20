# Radiology Report Writer

A web page that turns a radiologist's dictation, in French or English, into a formal report ready to copy.

It runs as a Claude artifact: the page asks Claude, on the reader's own account, to write the report. Opened anywhere else it still loads, but only does basic formatting.

## How it works

1. **Match.** `matcher.js` finds the closest templates from the words of the dictation. This happens in the page.
2. **Write.** `report.js` sends Claude the dictation with up to six templates. If one fits, its order is followed. If none does, the common parts of the closest ones are combined, and the page says which.
3. **Ask.** If the dictation is contradictory or unfinished, Claude asks up to three questions instead of writing.
4. **Check.** Numbers and sides in the report that were never dictated are flagged before copying.

## Files

| File | What it is |
| --- | --- |
| `index.html`, `app.js` | the page |
| `text.js` | cleaning text and reading numbers, shared by the files below |
| `matcher.js`, `report.js` | matching, the request to Claude, reading and checking the answer |
| `library/` | the templates, dictionary and sources, as text files to edit |
| `data/` | built from `library/` by `build.ps1`; don't edit by hand |
| `test/` | checks, with invented dictations only |

## Working on it

```powershell
.\build.ps1                # rebuild data/ after editing library/
.\serve.ps1                # then open http://localhost:8765/ and http://localhost:8765/test/
node test/run.js           # the same checks, without a browser
```

## Limits

- The templates have not been reviewed by RSNA, the ACR or any other body. See [NOTICE.md](NOTICE.md) for where each comes from.
- Every report needs a radiologist's review before signing.
- Never put patient information in this repository.
