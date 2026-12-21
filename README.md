<p align="center">
  <img src="docs/images/hero.jpg" alt="Radiology Report Assistant. A radiologist with a headset at a desk, seen from behind, with a shoulder X-ray on one screen and the assistant beside a dictation app on the other." width="100%">
</p>

<h1 align="center">Radiology Report Assistant</h1>

<p align="center">
  Speak your findings in French or English. Claude turns them into a formal report in the right order,<br>
  with a short conclusion. You check it, correct it by voice and sign.
</p>

<p align="center">
  <a href="https://github.com/cyrus514/radiology-report-assistant/actions/workflows/checks.yml"><img src="https://github.com/cyrus514/radiology-report-assistant/actions/workflows/checks.yml/badge.svg?branch=main" alt="Status of the automatic checks"></a>
  <img src="https://img.shields.io/badge/templates-463-0a6a7e" alt="463 templates">
  <img src="https://img.shields.io/badge/languages-French%20%7C%20English-0a6a7e" alt="French and English">
  <img src="https://img.shields.io/badge/side%20window-Windows-0a6a7e" alt="Side window for Windows">
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-0a6a7e" alt="MIT license"></a>
</p>

<p align="center">
  <a href="#see-it-work"><b>See it work</b></a> ·
  <a href="#what-it-does"><b>What it does</b></a> ·
  <a href="docs/setup.md"><b>Set it up</b></a> ·
  <a href="#how-it-works"><b>How it works</b></a> ·
  <a href="#privacy-and-limits"><b>Privacy and limits</b></a>
</p>

<p align="center">
  <a href="https://buymeacoffee.com/cyrus_514"><img src="docs/images/coffee.png" alt="Buy me a coffee" width="200"></a>
</p>

## See it work

The assistant sits beside the program you already dictate in. It waits for you to finish, writes the report and puts it back when you say so.

<picture>
  <source media="(prefers-reduced-motion: reduce)" srcset="docs/images/demo-still.png">
  <img src="docs/images/demo.png" alt="A 33-second recording. A shoulder MRI is dictated in French, one press makes an English report, spoken feedback shortens the conclusion to two points, and one press puts the report back in the dictation app." width="100%">
</picture>

<img src="docs/images/people.jpg" alt="Three pictures. A radiologist speaks findings in French. A hand points at the finished English report. The radiologist asks for two points at most in the conclusion." width="100%">

> Every exam shown here is made up. The screens are the real app, with a stand-in for the dictation program and reports prepared in advance. The radiologist is not a real person: those pictures were made with AI. The shoulder X-ray is real and in the public domain ([credit](NOTICE.md#pictures)).

## What it does

<table>
  <tr>
    <td width="50%" valign="top">
      <img src="docs/images/dictate.png" alt="The dictation box while listening, with the last words shown below it.">
      <h3>Speak into any box</h3>
      Every text box has a <b>Dictate</b> button. Your words appear as you say them, and the closest template is found while you talk.
    </td>
    <td width="50%" valign="top">
      <img src="docs/images/languages.png" alt="The same knee MRI report in French and in English.">
      <h3>French in, English out</h3>
      Or the other way around. The language you speak and the language of the report are separate choices.
    </td>
  </tr>
  <tr>
    <td valign="top">
      <img src="docs/images/conclusion.png" alt="A shoulder MRI report with its three-bullet impression enlarged.">
      <h3>A conclusion you read in one look</h3>
      Usually one to three short bullets with what matters, not a second copy of the findings. The page warns you when it gets long.
    </td>
    <td valign="top">
      <img src="docs/images/check.png" alt="The words tendon scapulaire lead to a note that they were read as the subscapularis.">
      <h3>It thinks before it asks</h3>
      Unclear words are worked out from the rest of the dictation and listed under <b>Check before signing</b>. It asks two questions at most, and you can ignore them.
    </td>
  </tr>
  <tr>
    <td valign="top">
      <img src="docs/images/advice.png" alt="An added sentence recommending osteoporosis assessment, underlined in the report, with its source and a Remove button.">
      <h3>Recommendations, only when needed</h3>
      It compares your advice with matching follow-up rules and may add up to two short sentences. Additions are listed with their basis and a <b>Remove</b> button.
    </td>
    <td valign="top">
      <img src="docs/images/feedback.png" alt="The feedback box asks for two points at most, and the preference is saved below it.">
      <h3>Tell it what to change</h3>
      Answer, correct or complain in one box, by voice if you like. It works out what it got wrong and saves a general rule for your next reports. You see each rule and can remove it.
    </td>
  </tr>
  <tr>
    <td valign="top">
      <img src="docs/images/library.png" alt="The template library after a search for knee.">
      <h3>463 templates to build on</h3>
      X-ray, CT, MRI, ultrasound, mammography, fluoroscopy, nuclear medicine, bone density and procedures. If none fits exactly, it combines the closest ones.
    </td>
    <td valign="top">
      <img src="docs/images/dark.png" alt="The whole page in dark colours.">
      <h3>Easy on the eyes in a dark room</h3>
      The page follows your computer's light or dark setting.
    </td>
  </tr>
</table>

### Two ways to use it

| | On the page | Beside your dictation app |
| --- | --- | --- |
| **Works in** | a browser or the Claude app | Windows, installed from the Claude desktop app |
| **You dictate** | in the page | in your usual program |
| **The report goes back** | with **Copy report** | with **Put in**, or by copy and paste |

<img src="docs/images/page.png" alt="The page, with the dictation on the left and the finished report on the right." width="100%">

## Set it up

You need a Claude account. For the side window you also need Windows and the Claude desktop app.

<table>
  <tr>
    <td width="33%" valign="top"><img src="docs/images/setup-install.png" alt="The Install as app button at the top of the page."><br><b>1. Install</b><br>Open the page in the Claude desktop app and press <b>Install as app</b>.</td>
    <td width="33%" valign="top"><img src="docs/images/setup-choose.png" alt="A list of open programs."><br><b>2. Choose your app</b><br>Say, type or click the program you dictate in.</td>
    <td width="33%" valign="top"><img src="docs/images/setup-ask.png" alt="A card that says the dictation is ready, with a Make report button."><br><b>3. Dictate</b><br>Pause for about four seconds, then press <b>Make report</b>.</td>
  </tr>
</table>

### [Open the full setup guide, with a picture for each step →](docs/setup.md)

It starts with getting your own copy of the page, and ends with a safe first test.

## How it works

<img src="docs/images/how.png" alt="Five steps: your words, matching with templates and rules, Claude writes, checks, you decide." width="100%">

1. **Your words** are typed, spoken or picked up from the box you chose in your dictation app.
2. **Matching** finds the closest templates and follow-up rules on your computer.
3. **Claude writes** the report from your words, using the templates for order and headings only.
4. **Checks** compare numbers, sides and advice with what you said, and list what to look at.
5. **You decide.** Nothing is copied or put back until you press the button. It never signs, saves or closes an exam.

The [detailed guide](docs/details.md) explains every option, what each kind of program supports, and how to work on the code.

## Privacy and limits

- **Don't dictate patient names.** They can't be recognised and would be sent to Claude. In the side window, health card, telephone and file numbers and birth dates in the usual formats are taken out first, but some can be missed. The page itself doesn't remove anything.
- **What is sent:** your dictation, the current report and your feedback go to Claude. With the **Dictate** buttons, speech goes to Claude on the page and to Microsoft in the side window.
- **What is kept:** the page saves your draft in your browser until you clear it. The side window doesn't save dictated text.
- **Read everything before you sign.** Checks can miss errors. Guidance can be out of date or not apply to your patient.
- **Where it stands:** the automatic checks use invented exams, stand-in windows and prepared answers. Try it with a made-up exam in your own program before using it for real ones, and ask your clinic whether dictation may be sent to Claude.
- It is a writing aid. It is not a medical device and doesn't read images.

## Sources

The layout of 192 templates is adapted from RSNA reporting templates, and 151 were written with a published standard as the guide. The other 120 are checklists written for this tool. RSNA has not reviewed or endorsed the result. [NOTICE.md](NOTICE.md) has the attribution and the basis of the follow-up rules.

## License

[MIT](LICENSE). You can use, change and share it, as long as you keep the copyright and license notice. It comes without any warranty. Material from other sources, such as the RSNA template structure, stays under its owners' terms, listed in [NOTICE.md](NOTICE.md).

## Support

If it saves you time, you can [buy me a coffee](https://buymeacoffee.com/cyrus_514). Found a problem? [Open an issue](https://github.com/cyrus514/radiology-report-assistant/issues), and never include patient information.
