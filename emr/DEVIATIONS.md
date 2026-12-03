# Where the web app differs from the old app

The web app rebuilds the old iPad EMR as a web page. Most screens follow the original. This file lists every place where it doesn't, and why. Screenshots of the original are in the extraction folder (on the laptop only, never in git).

## Removed: needed the old app's servers, which no longer exist

| Old app feature | What happens now |
|---|---|
| Sign in / Sign out, the old account, auto-sync | There is no account. Data stays in the browser on the device. Backup and Restore replace sync. |
| QR code on prescriptions ("download on the patient app") | Removed. The patient app no longer exists. **WhatsApp** on each prescription sends the patient a text summary. |
| Bulk SMS (Messages tile) | Replaced by **Reminders**: Reports → Follow-ups lists who is due or missed, and each row has a WhatsApp button with your reminder text filled in. Messages go one at a time from your own WhatsApp. |
| Video consult reports (Pending VC, VC Transactions) | Removed. |
| Support / Request a call back, Call Us, What's New, FAQs, Spread the word, chat bubble | Removed (vendor features). |
| "Download default data", customisation files, modules (Settings → General) | Not needed. Your libraries come with the import file. |
| Bank details (Settings) | Not added. It was only used for the old app's online payments. |
| Touch ID | Not available in a browser. Use the 4-digit passcode (Settings → Passcode). |
| Prescription language (Hindi and other languages) | Not added yet. Prescriptions print in English. The old app's translations came from its servers. |
| 21 of the 28 photos | They were on the old app's servers and never on the iPad. The 6 photos that were on the iPad are imported. The rest show as "not on iPad". |

## Changed: on purpose, to make it better

| Area | The old app | Web app |
|---|---|---|
| Symptoms tabs | Symptoms / Obs / Gynae / All | **Symptoms** (complaints, most used first) and **Findings** (most used, then grouped by examination: P/A Ob, P/A Gy, P/S, P/V, L/E, Breast, General…). Search covers everything. The old app's Obs/Gynae tabs used server tag lists that aren't in the export. |
| Diagnosis suggestions | Not shown | When you pick a complaint, likely diagnoses appear (from the old app's own complaint → diagnosis links in your data). |
| Medicine / test / advice suggestions | Not shown | After a diagnosis, medicines, tests and instructions you have often used for it appear on top (the old app's diagnosis links). |
| Medicine search | Your old list | Your old list first (16,353 brands, ranked by how often you prescribe them), then MC-database's Indian brand list with compositions. |
| Dose | Remembered per template | Remembered automatically: the next time you pick a medicine, the last dose you used is filled in. |
| Learning | Only through Settings | Anything new you type (complaint, medicine, test, instruction) is saved and suggested next time. Remove mistakes in Settings → Learned terms (same as the prescription pad). |
| Bottom bar | Exit · patient · Check Up · Fitness · Reports · Symptoms · Treatment · Preview | Exit · patient · Symptoms · Treatment · **Investigations** · **Plans** · Preview, in the order you usually work. **Check Up** (well-baby schedule) was dropped: it was for paediatrics, and your data has 32 entries in total. **Fitness** is now **Plans** (diet and exercise plans). |
| Investigations | "Reports" tab: Imaging / Pathology | **Investigations** tab: advise tests (All / Pathology / Imaging, your panels like "8-10 Wk", suggested for the diagnosis) on the left, results on file on the right with **+ Add results**. |
| Treatment tabs | Medicines / Previous Rx · Instructions / Investigations / Procedures | Medicines / Previous Rx / **Templates** · Instructions / Procedures (investigations have their own tab). |
| Templates | Top-bar button opened a picker (not captured) | Templates are a tab under Treatment. Save one from Preview or from any past Rx card. Templates hold complaints, findings, diagnosis, medicines, tests and advice. The old app's 203 per-medicine "medication templates" became that medicine's default dose. |
| Clinic queue | Live Queue / All Patients, grouped by date | **Today's queue** (Waiting = checked in, Seen today, Yesterday) / **All patients** (by last visit). Use **Check in** on a patient to add them to Waiting. |
| Patient search | Name | Name, mobile number (any part) or office ID. Pressing Enter opens the first match. |
| Past Rx cards | Swipe one at a time | Same: a slideshow, one prescription at a time, newest first. Swipe (touch, trackpad or mouse drag), the ‹ › buttons, the ← → keys or the dots move between them; "3 of 35" shows where you are. Each card has Print, WhatsApp, Edit, Repeat and Save as template. |
| Unsaved consult | Lost on exit | Saved as a draft as you work. If you leave, it reopens the next time you start a consult for that patient. |
| Medical history | Free text | Free text plus **high-risk tags** (Hypertension, GDM, Previous LSCS, Rh negative…), which show as red badges in the patient header. |
| Obstetric history | Q&A form per pregnancy | One editor: GPALE boxes with **Count from list**, one row per pregnancy (type, mode, child, weight, year, notes), and **Mark currently pregnant** with LMP and EDD by USG. |
| ANC panel | Grid of rows to fill | One form per visit (BP, weight, fundal height, P/A uterus, fetus, presentation, FHR, movement, USG findings). Values are saved as findings and vitals, so they print and also build the ANC chart. |
| Preview | Fixed layout, settings elsewhere | Live A4 preview next to follow-up presets, referral, obstetric-history toggle, menstrual line, table or list layout, and an editable visit date. |
| Certificates | Template forms | The same certificates (fitness, leave, maternity leave, fit to fly, to whom it may concern) plus a **referral letter**. They fill in name, age, LMP, EDD and GA, the text is freely editable, and they print on the letterhead. Your 7 certificates issued in the old app are imported and can be reprinted. |
| Bill / payment | Billing was switched off | Works: items from Settings → Billing, discount, part payment, Cash/UPI/Card, numbered receipts, Reports → Accounting with totals by mode and CSV export. |
| Reports | On screen | Every report has **Export CSV** (opens in Excel). The pregnancy list flags EDD soon or past, and patients overdue for a visit. |
| Analytics | Separate charts | One page: visits, patients seen, new patients, collections, a visits chart, and top complaints, diagnoses, medicines, investigations and findings for the chosen period. |
| Settings | The old app's 11 sections | Built like the prescription pad's settings (TheAltPsychiatrist): live letterhead preview, logo and signature upload with the white background removed, **draw signature**, what to print (each item on or off), paper size and margins, test print, backup / restore / share backup, weekly backup reminder, a mock data file for testing (load / download / remove), remove all data (type DELETE), learned terms. Kept from the old app: medication defaults, vaccines schedule, billing items, receipt numbering, office ID prefix, passcode. |
| Passcode | Stored in the app | The clinic passcode is on by default on every device. Stored as a salted PBKDF2 hash. Locks again after a set number of idle minutes, over the open screen, so nothing in progress is lost. |
| Name | The old app's name | **ClinicMate by MedCortico**. |
| Bills | Billing was switched off | Bills can't be deleted: a wrong one is **cancelled** with a reason and stays on record. **Record payment** adds a later part-payment to a bill with a balance due. Collections are counted on the day the money was paid. |
| Vaccinations | One row per vaccine | **One row per dose**, so yearly flu, or Tdap / Anti-D in each pregnancy, each keep their own record. |
| Deleting | Records removed | Deleted prescriptions, lab results, photos and doses are marked deleted and hidden, not erased, so backups and a future server sync can pass the deletion on (see [FHIR.md](FHIR.md)). |
| Attachments | Photos | Photos **and PDFs** (for example a lab report sent as a PDF). |
| Pregnancy dated by USG | (not captured) | If the LMP isn't known, "Mark currently pregnant" accepts just the **EDD by USG**; the chart, the ANC table and the pregnancy list date the pregnancy from it. The obstetric editor refuses an LMP in the future and asks again about an LMP over 44 weeks ago. |
| Offline | Native app | Installable web app (Add to Home Screen); works without internet after the first visit (service worker). |

## Calculations that may differ slightly

- **EDD** uses Naegele's rule (LMP + 9 months + 7 days), as the old app did. When the month 9 months on is shorter (an LMP of 29–31 May, 31 July…), the day is held to that month's last day first, so 31 May gives 7 March, not 10 March. The old app's saved EDDs are often **one day later**; that looks like a timezone bug in the old app (it stored dates at 18:30 UTC). The web app always works EDD out from the LMP, so it can be a day earlier than what the old app showed.
- **"Deliveries due this/next month"** counts only patients currently marked pregnant. The old app also counted patients whose pregnancy had already been marked delivered. On 3 Dec 2026 the old app showed 5 and 14; the web app shows 5 and 13. The difference is one patient already recorded as "Para" with an EDD of 22 Jan 2027.
- **Gestational age** is worked out live from the LMP. The old app stored the GA as of the day it was entered, so old prescriptions keep their stored GA and the patient chart shows today's.

## Not built yet (ask if you want them)

- Drawing on anatomy diagrams. The old app's 17 template drawings (ovaries, pelvis, cervix, pregnancy stages) are in the extraction folder on the laptop but not used yet.
- Growth charts (height / weight / BMI / OFC). Those were for children and not used in this practice.
- Printing prescriptions in Hindi.
- Syncing between two devices. For now, move data with Backup → Restore.
