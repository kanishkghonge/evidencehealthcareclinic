# MedCortico's ClinicMate (`/emr/`)

ClinicMate by MedCortico is a web rebuild of the old iPad EMR app for the clinic. What differs from the old app, and why, is in [DEVIATIONS.md](DEVIATIONS.md).

- **Private page.** Nothing on the main site links to it, and it is `noindex, nofollow`. It is not listed in `robots.txt`, because that file is public and would show the path. Anyone with the URL can still open the app, but it opens empty: there is no patient data on the server.
- **Where the data lives.** All patients and visits are stored in the browser's IndexedDB on the device where they were entered or imported. The only exception is reception sync: entries made at `/emr/reception/` go through Firestore (Mumbai region) to the doctor's device. See [RECEPTION.md](RECEPTION.md). The service worker caches only app files and medicine lists.
- **No build step.** Plain HTML, CSS and ES modules. It is served as part of the GitHub Pages site.

## Loading your patients

The import file is **not in git** and must never be committed. It is made on the laptop from the old app's extraction:

    py -I emr/tools/build_import.py <path to the export json> <path to the attachments folder> claude/EVHC-import/evhc-import.json.gz

Then, in the browser that will be used at the clinic, open `/emr/` and go to **Settings → Backup & data → Import patient data**, and pick `evhc-import.json.gz`. On a laptop this takes about 10 seconds. Importing again updates records without duplicating them.

The file contains 2,550 patients, 9,314 visits, 5,555 vitals, 1,594 lab results, 680 vaccinations, 7 certificates, 6 photos, and the libraries from the old app (16,353 medicines, 2,802 complaints and findings, 1,971 diagnoses, 1,990 tests with their fields, 2,287 procedures, 341 instructions, 9 diet plans, vaccine schedule). It also holds the doctor's profile from the old app.

`.gitignore` blocks `claude/`, `*.evhc.json*`, `*.sqlite`, `*.xlsx` and similar files. Before every push, run `git status` and check that nothing from `claude/` or any `.gz` / `.json` patient file is staged.

## Mock data for testing

`data/mock-import.json` has 36 made-up patients (14 pregnant), 171 visits, vitals, lab results, vaccinations and a small demo library. Every name and number in it is invented. Use Settings → Backup & data → **Load mock data** to load it, or **Download mock data file** to save a copy. When loaded, its dates move to today, it doesn't change your settings, and it doesn't replace a real library from the old app. **Remove mock data** deletes only records whose ID starts with `MOCK_`. To regenerate it: `py -I emr/tools/make_mock_data.py`.

## Keeping data safe

- **Back up.** Settings → Backup & data → *Back up everything* downloads a `.json.gz` with every record. *Share backup file* sends it through the share sheet (for example WhatsApp to yourself). The dashboard reminds you after 7 days (you can change this).
- **Passcode.** Every device starts locked with the clinic's 4-digit passcode (ask the doctor; only its salted hash is in the code). Settings → Passcode changes it or turns it off. The lock comes back after a set number of idle minutes, covers the screen without closing it (an open consult or form is still there after unlocking), and stays when "Remove all data" is used. It keeps people at the desk out. It is not encryption, so also use the computer's own login and disk encryption (BitLocker / FileVault).
- **Protected storage.** Settings → Backup & data → *Ask browser* asks the browser not to clear the data when the disk runs low.
- Use one browser on one main device. To move to another device: Backup there, then Restore here.

## Files

| Path | What |
|---|---|
| `index.html`, `app.css` | Page shell and styles |
| `js/main.js` | Start-up, routing, passcode lock, dashboard |
| `js/state.js` | Settings, patients in memory, libraries and search, learning, import / backup |
| `js/db.js` | IndexedDB wrapper |
| `js/clinic.js` | Clinic workspace: patient list, queue, chart, ANC table, Rx cards, follow-up, vaccination, certificate, bill |
| `js/consult.js` | Consultation: symptoms / findings (HOPI), diagnosis, medicines and dosing, instructions, procedures, investigations, plans, ANC / vitals / notes panels, preview and save |
| `js/panels.js` | Patient form, medical / obstetric / menstrual history, lab results entry |
| `js/rx.js` | Prescription, certificate and receipt layout, and printing |
| `js/settings.js`, `js/reports.js` | Settings; reports and analytics |
| `js/fhir.js` | FHIR R4 export, and the test send of mock patients to a FHIR server (see `FHIR.md`) |
| `data/` | Medicine, complaint, test and advice lists generated from [MC-database](https://github.com/MedCortico-pvt-ltd/MC-database), the same files as the prescription pad (TheAltPsychiatrist). |
| `tools/make_mock_data.py` | Makes the mock test file `data/mock-import.json` |
| `tools/build_import.py` | Builds the patient import file from the old app export. Contains no data. |
| `sw.js`, `manifest.webmanifest` | Offline support and install |
| `FHIR.md` | How the data maps to FHIR R4, and the plan for a HAPI FHIR server |
| `BUG-REPORT.md` | The 3 Dec 2026 test report and what was fixed |

## Releasing changes

The service worker always fetches fresh app files when online, so a push is picked up on the next load. After regenerating `data/`, bump `DATA_V` in `sw.js`.
