# ClinicMate bug report — 3 Dec 2026

> **Status: all 37 fixed on 3 Dec 2026** and re-tested in the browser at iPad sizes (landscape and portrait) on the test origin. Two parts of #15 still need checking on a real iPad from the Home-Screen icon:
> - downloads (Backup, CSV export)
> - `window.print()`
>
> The fixes that change how things work are listed in [DEVIATIONS.md](DEVIATIONS.md). The storage changes made for a future FHIR server are described in [FHIR.md](FHIR.md).
>
> **Review pass (same day).** A line-by-line review of the fixes and a scripted re-test of every item (about 140 checks in the browser) found and fixed eight more problems:
> - Vitals and lab results saved in bulk had no version / update time.
> - A follow-up date typed by hand moved when the visit date changed; only presets ("2w") should.
> - Vaccinations: removed doses were deleted before the dates were checked, and every Save rewrote unchanged doses.
> - #16 was changed on review: deleting a prescription now **keeps** the lab results entered with it (they're the patient's results) and only unlinks them. It also reads them fresh, so a chart drawn before the results were added doesn't miss them.
> - During a pregnancy, the Rx printed the menstrual-history LMP. Next to a USG EDD, that date didn't match the pregnancy. It now prints only the pregnancy's own LMP, or none if the pregnancy was dated by USG.
> - The vaccination and bill dialogs focused a field on opening, which pops up the iPad date picker / keyboard.
> - The cancel-bill prompt didn't escape the receipt number.
> - History stamping now passes the full address explicitly.

Tested on `http://127.0.0.1:8080/emr/` (the test origin: mock data only, separate from the real import) at iPad sizes: landscape 1180×820 and portrait 820×1180. I also read every file in `js/`.

- **Confirmed** means I reproduced it in the browser.
- **From code** means I found it by reading the code and the cause is clear, but I didn't click through it.
- **Check on iPad** means it depends on how Safari behaves on a real device, which the desktop browser can't show.

Severity: 🔴 can lose or corrupt data, or puts a patient at risk · 🟠 wrong result or a broken workflow · 🟡 confusing or rough edge.

---

## 🔴 High

### 1. A negative or tiny "lock after N minutes" value locks you out permanently — Confirmed
Settings → Passcode → set the lock time to `-1`. The app locks at once. After you unlock, the next tap locks it again, every time. The only way out is clearing the site data with developer tools, which also deletes every patient.
- Cause: `bind()` (`settings.js:27`) accepts any finite number. `armIdle()` (`main.js:108`) then runs `setTimeout(lockNow, -60000)`, which fires immediately. A value such as `0.001` does the same.
- Fix: clamp to 1–240 in `armIdle` (`Math.max(1, …)`) and when saving.

### 2. Back → Cancel → Back can open a *different patient's* consult — Confirmed
Steps: open Aarti's chart, then Chhavi's consult, and add a symptom. Swipe back (or use browser Back) → "Leave this consult?" → **Cancel**. Swipe back again → **Leave**. You land in a **new consult for Aarti**, not on Chhavi's chart.
- Cause: on Cancel, `route()` does `history.replaceState(shownHash)` (`main.js:26`). The browser has already moved back one entry, so the *previous* history entry is overwritten with the consult URL, and the history stack no longer matches what was opened. Each later Back walks into older, unrelated screens.
- On an iPad, the edge-swipe gesture makes this easy to trigger by accident. Prescribing for the wrong patient is a real risk.
- Fix: on Cancel, use `history.go(1)` (or `pushState`) to return to the entry you came from, instead of rewriting the previous one.

### 3. Double-tapping "Save" on a bill makes two bills with the same receipt number — Confirmed
Two quick taps on Save (a common iPad double-tap) created **two `R-1` bills**. Accounting then counts the money twice, and the app has **no way to delete or edit a bill**.
- Cause: `billModal` `save()` (`clinic.js:423`) has no busy guard, and `receiptNext` is only saved after `DB.put` resolves.
- The same unguarded pattern is in the certificate "Save & print" (`clinic.js:391`, duplicate certificates) and the vaccination Save.
- Fix: disable the button on first tap, and reserve the receipt number before any `await`.

### 4. Bills can't be edited, deleted or paid off later — From code
The "Due" badge stays forever. A patient who pays the balance next week can't be recorded, and a mistaken bill can't be removed, so Accounting's "Pending" total stays permanently wrong.

### 5. Follow Up / Repeat silently hides an unsaved consult draft, and the next edit overwrites it — Confirmed
Leave a consult unsaved (it becomes a draft) → in the chart, tap **Follow Up** → Continue. The carried-forward consult opens **without the draft and without any warning**. The draft stays in storage, but the first change you make overwrites it, and saving deletes it.
- Cause: `consult.js:35-44` replaces `V` with a blank visit in carry mode, and `dirty` is computed as false, so "Exit" doesn't prompt either.
- Fix: if a draft exists, ask "You have an unsaved consult from <date>: open it, or discard it and continue with the follow-up?"

### 6. A pregnancy dated by USG only (no LMP) is never tracked — Confirmed
With "Mark currently pregnant" set and **EDD by USG** filled but LMP left blank, `pregInfo()` returns `null`. There is no Pregnancy card, no ANC chart, and the patient is missing from the pregnancy list and from the dashboard's "deliveries due" counts. This is common when a patient doesn't remember her LMP.
- `lmpFromEdd()` already exists in `util.js` but nothing uses it. Fix: in `pregInfo` (`state.js:129`), fall back to `lmpFromEdd(eddUsg)`.

### 7. EDD is 1–3 days late for some LMP dates — Confirmed
`eddFromLmp('2026-05-31')` returns **10 Mar 2027**. Naegele's rule should give **7 Mar 2027** (31 May + 9 months is "31 Feb", which JavaScript rolls over to 3 Mar, and then 7 days are added). LMPs of 29–31 May, 31 Jul, 31 Oct, 31 Dec and similar are off by 1–3 days. The wrong EDD prints on the prescription, the certificates and the pregnancy list.
- Fix (`util.js:38`): clamp the day to the last day of the target month before adding 7 days, or use LMP + 280 days.

### 8. An LMP more than ~10 months old makes the pregnancy disappear silently; a future LMP is accepted — Confirmed
- A typo in the year (for example 2025 instead of 2026) gives `pregInfo` = `null`. The patient is "marked pregnant" in the editor, but nothing shows anywhere, and nothing explains why.
- A future LMP is saved, the GA is blank and the EDD is 10+ months away.
- Fix: validate in the obstetric editor ("LMP can't be in the future" / "LMP is over 42 weeks ago, is the year right?").

---

## 🟠 Medium

9. **The same symptom or finding can be added twice — Confirmed.** Tap the "Pregnancy" chip, then search "Pregnancy" and press Enter: it's listed twice and prints twice. Diagnoses and tests are de-duplicated; complaints, findings and the examination chips are not (`consult.js:171, 176`).
10. **A recurring vaccine can only be recorded once per patient — From code.** The vaccination grid is keyed by vaccine **name** (`clinic.js:347`), so a second Influenza dose next year, or Tdap / Anti-D in a second pregnancy, overwrites the first.
11. **Renaming a vaccine in Settings orphans patients' records — From code.** The old name shows up as an extra row, and the new name shows up empty.
12. **Searching for punctuation matches every patient — Confirmed.** Typing `.`, `-`, `/` or `(` in the patient search lists all patients, and **Enter opens the first one** (`state.js:105`: `norm()` turns the query into an empty string, which every name "starts with").
13. **Restoring an older backup overwrites newer visits, vitals, labs and bills — From code.** Only patients are protected by `updatedAt` (`state.js:277`); every other store is put over the newer data. Restore also brings back the backup's `pinOff` / `lockOn` and its old `lastBackup` date.
14. **"Share backup file" may do nothing on iPad — Check on iPad.** `navigator.share` runs only after building and gzipping the whole backup (`settings.js:198-201`). With 2,550 patients that takes seconds, and Safari's user-activation window has expired by then. The error is swallowed by `catch {}`, so the button silently does nothing. Fix: build the file first, then show a second "Share now" button, and show the error if sharing fails.
15. **Downloads, printing and the WhatsApp window in the Home-Screen (installed) app — Check on iPad.** iOS standalone web apps have historically handled blob downloads (Backup, CSV export) and `window.print()` poorly, and the blank `window.open` used by "Save & send on WhatsApp" can strand the user in a tab with no way back. Test each from the installed icon, not only in Safari.
16. **Deleting a prescription leaves its lab results behind — From code** (`clinic.js:321` deletes the visit's vitals but not its labs or bills).
17. **Bill amounts aren't validated — From code.** Negative quantity, rate or discount are accepted. A discount larger than the subtotal silently makes the total ₹0. "Paid" can exceed the total, and no change is shown.
18. **Manually typed office IDs aren't checked for duplicates — From code** (`panels.js:49`). Two patients can share `SD100`.
19. **Two different LMPs can disagree on the printed Rx — From code.** The menstrual history LMP and the pregnancy LMP are stored separately. For visits without a saved snapshot, `rxHtml` prints the menstrual LMP next to an EDD worked out from the pregnancy LMP (`rx.js:290`).
20. **Stale search library after replacing the mock library with the real one — From code.** The `ranked()` cache key (`state.js:193`) only checks whether a library exists, not which one, so searches keep showing mock items until the page is reloaded.

---

## 🟡 Low / confusing

21. **Taps land on the wrong item after a pick.** After a pick, the selected list grows and pushes the search box down, so the next tap on the iPad can hit the item just added and open its detail popup instead of the search box (I did this by accident while testing).
22. **The "when" (timing) chip in the dose editor can't be turned off once picked** (`consult.js:296`).
23. **The test date is a free-text `YYYY-MM-DD` prompt** (`consult.js:364`). It's awkward on the iPad keyboard, and anything else is silently dropped. Use a date input.
24. **The follow-up date isn't recalculated when the visit date is changed** after choosing "2w" and similar presets. Past follow-up dates are allowed, and show as "Missed" at once.
25. **The patient header's WhatsApp button shows when there's no mobile number** and opens `wa.me/` with no number.
26. **A date of birth in the future shows the age as "-1m"**, and a bad date shows "NaNm" (`util.js:25`).
27. **Clearing a real DOB doesn't remove it** if the age box is left unchanged (`panels.js:48`).
28. **The "Remove all data" box needs `DELETE` in capitals,** but iPad auto-capitalises only the first letter. Add `autocapitalize="characters"`.
29. **Lab entry: Save stays disabled until you tap a search result.** Typing a test name and pressing Save does nothing and gives no hint.
30. **Lab entry accepts any date**, including future dates.
31. **The patient list doesn't refresh after editing a patient's name**; the old name stays until the list is redrawn.
32. **Portrait (820 px) layout:**
    - The search placeholder is cut off ("Search name, mol…").
    - The patient list keeps 330 px, leaving the chart about 490 px.
    - In the ANC table, the sticky label column overlaps the half-visible first cells ("alpable", "ular").
    - Consider auto-collapsing the list in portrait once a patient is open.
33. **Accounting sorts receipts as text:** `R-10` comes before `R-9`.
34. **A `queue:YYYY-MM-DD` key is kept for every day forever** and copied into every backup.
35. **"Photos & documents" accepts images only**, so a PDF lab report can't be attached.
36. **Certificates:**
    - `{diagnosis}` is never filled in.
    - Ages under 2 show as "18m".
    - The certificate date is always today.
37. **Templates can only be deleted,** not renamed or edited.

---

## What worked well

- Passcode keypad and hardware-keyboard entry, and the lock overlay keeping the screen underneath intact.
- Double-tapping **Save Rx** saves one visit, with no errors.
- The draft is restored after leaving a consult.
- The leave-guard prompt appears on Back.
- Mock data load, iPad landscape layout of the dashboard, consult and preview, and the slideshow of past prescriptions.

## Suggested order to fix

1. Clamp the lock minutes (#1).
2. Fix history on Cancel (#2).
3. Add busy guards to every Save (#3).
4. Bill edit/delete/pay balance (#4).
5. Draft vs follow-up prompt (#5).
6. USG-only pregnancies, EDD rollover and LMP validation (#6–8).
7. Duplicate symptoms and repeat vaccines (#9–10).
8. Then test #14–15 on a real iPad, from the Home-Screen icon.
