# Set up your device

[← Back to the front page](../README.md)

There are two parts. **Part 1** gives you the page. **Part 2** puts it beside the program you dictate in, on Windows. You can stop after part 1 and use the page on its own.

| You need | For |
| --- | --- |
| A Claude account that can create artifacts | the page |
| The Claude desktop app, signed in | getting your own copy, and the side window |
| Windows | the side window |
| A made-up exam, not a real patient | the first test |

## Part 1. Get the page

**Already have the page on your account?** Open it and go to [part 2](#part-2-put-it-beside-your-dictation-app).

1. On the [front page of this project](https://github.com/cyrus514/radiology-report-assistant), press **Code**, then **Download ZIP**. Open the ZIP and choose **Extract all**.
2. In the Claude desktop app, open the **Code** tab and choose the extracted folder. Pick the one that holds `index.html`.
3. Paste this and send it:

   ```text
   Publish the page in this folder as a private artifact called "Radiology Report Assistant".
   Send these files without changing them: index.html, text.js, matcher.js, report.js, side.js,
   app.js, desktop.js, and every .json file in the data folder.
   Give the artifact the capabilities sample, dictation and desktop. Then give me the link.
   ```

4. Open the link. Press **Load example** to see what a report looks like.

The page is private to your account unless you share it.

### Try it on the page

1. Press **Clear**.
2. Press **Dictate**, allow the microphone if asked, and speak a made-up exam. Press **Stop**.
3. Press **Write report**. Allow Claude if asked.
4. Read it, then press **Copy report**.

## Part 2. Put it beside your dictation app

### 1. Install it

<img src="images/setup-install.png" alt="The top of the page with the Install as app button." width="520">

Open the page in the **Claude desktop app** and press **Install as app**. Follow what Claude shows, then open the new app.

### 2. Allow the helper

<img src="images/setup-allow.png" alt="The side window explains the helper and shows a Continue button." width="520">

Press **Continue**, then allow access when Claude asks. The helper is a small script that reads the text box you choose, or text you copy in that program. It writes only when you press **Put in** or **Undo**. Claude asks again after each update of the app.

### 3. Choose your dictation app

<img src="images/setup-choose.png" alt="Which app do you dictate in? A list of open programs with a search box." width="520">

Open your dictation program first. Then say its name, type it or click it in the list. If it isn't there, press **Refresh the list**.

### 4. Show it the right box

<img src="images/setup-confirm.png" alt="Is the outlined box the right one? Yes, use this, or use copy and paste instead." width="520">

Click in the box where your dictation appears. The app outlines it. If it's the right one, press **Yes, use this**. MediFilm's report box is found without this step.

Your choice is remembered. **Change app** lets you pick another program.

### 5. Dictate, pause, make the report

<img src="images/setup-ask.png" alt="Dictation ready. Make the report? With a language choice and a Make report button." width="520">

Dictate as you always do. About four seconds after you stop, this card appears. Choose the report language, then press **Make report** or Ctrl+Shift+F9.

### 6. Check it and put it back

<img src="images/setup-put.png" alt="The finished report in the side window, with the Undo and Copy report buttons." width="520">

Read the report and what's listed under **Check before signing**. Then check that the right exam is open and press **Put in**. **Undo** gives your dictation back.

### 7. Do a safe first test

Use a made-up exam, never a real patient.

- [ ] Dictate it and make the report.
- [ ] Press **Put in**, then **Undo**. Your dictation should be back exactly.
- [ ] Put the report in again and save the exam in your program.
- [ ] Close and reopen the exam. The report should still be there.

If one of these fails, use **Copy report** instead and [tell us what happened](https://github.com/cyrus514/radiology-report-assistant/issues), without patient information.

## If something doesn't work

| What you see | What to do |
| --- | --- |
| No **Install as app** button | Open the page in the Claude desktop app for Windows, not in a browser. |
| Windows access wasn't allowed | Press **Continue** again. You can still use **All options** and **Copy report**. |
| Your program isn't in the list | Open it, then press **Refresh the list**. |
| It can't read your box, for example in Word or Remote Desktop | Press **Use copy and paste instead**. Copy your dictation, make the report, press **Copy report** and paste it. |
| The report box is locked | Open an exam in your program first. |
| **Dictate** in the side window writes in the wrong language | Press Windows+Space to change the language. If yours is missing, add it in Windows Settings, under Time & language. |
| **Dictate** does nothing on the page | Allow the microphone, or press Windows+H to use Windows voice typing. |
| **Put in** is off | The box or the text changed. Make the report again, or use **Copy report**. |

More detail is in the [detailed guide](details.md).
