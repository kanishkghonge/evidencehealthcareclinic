# Moving to a FHIR server (HAPI FHIR) — plan

ClinicMate keeps all data in the browser today. This note describes how it could move to a [HAPI FHIR](https://hapifhir.io/) server (FHIR R4), which would also put it on the path to India's ABDM health records (ABDM uses FHIR R4 with NRCES profiles: OPConsultRecord, Prescription, DiagnosticReport, ImmunizationRecord).

## What is already in place (Phase 0, done 3 Dec 2026)

- **Version and update time on every record.** `DB.put()` stamps every patient, visit, vital, lab, vaccination, certificate, attachment and bill with `updatedAt` (ISO time) and a `version` number that goes up by one on each save. These become FHIR `meta.lastUpdated` and `meta.versionId`.
- **Nothing is erased.** A deleted record keeps its id and gets a `deleted` time, and normal screens skip it (FHIR: `entered-in-error`). Backups carry these deletions, so a future sync can pass them on. Bills are never deleted: they are **cancelled** with a reason (FHIR `Invoice.status = cancelled`).
- **IDs that FHIR accepts.** FHIR ids may contain only letters, digits, `-` and `.`. New ids use `-` (for example `P-mx7a…`). Older ids with `_` (from the import and the mock data) must be mapped on export, for example by replacing `_` with `-`.
- **One record per vaccine dose** (FHIR `Immunization`), not one per vaccine name.
- **Pregnancy dated by USG** is stored as its own value, and the LMP is marked as known or not known.
- **Restoring an older backup keeps newer records.** This is the same rule a sync needs.

## How the data maps

| ClinicMate | FHIR R4 |
|---|---|
| patient | `Patient` (office ID → `identifier`, mobile → `telecom`) |
| visit | `Encounter` + `Composition` (the printed Rx) |
| complaints, findings | `Condition` (category: problem-list / encounter-diagnosis) or `Observation` |
| diagnosis | `Condition` |
| medicines | `MedicationRequest` (quantity, frequency, timing, duration → `dosageInstruction`; Indian brands stay as text plus composition) |
| advised tests | `ServiceRequest` |
| lab results | `Observation`, grouped in a `DiagnosticReport` |
| vitals (BP split, weight, fundal height…) | `Observation` (vital-signs profile, LOINC codes) |
| LMP, EDD, EDD by USG, GA, GPAL | `Observation` (LOINC 8665-2 LMP, 11778-8 EDD, 11996-6 gravida, 11977-6 para; check the exact code for EDD by USG when building the export) |
| pregnancy status | `Observation` (LOINC 82810-3) |
| instructions, diet plans | `CarePlan` / `MedicationRequest.note` |
| follow-up | `Appointment` or `ServiceRequest` |
| referral | `ServiceRequest` (category referral) |
| vaccination dose | `Immunization` |
| certificate | `DocumentReference` (+ `Binary` for the printed HTML/PDF) |
| photos and PDFs | `DocumentReference` + `Binary` |
| bill, payments | `Invoice`, `ChargeItem`, `PaymentReconciliation` |
| settings, templates, learned terms | not clinical; they stay app data |

Codes: start with text-only `CodeableConcept`s. Add SNOMED CT (free to use in India) and LOINC codes later.

## Phase 1: export (done, 3 Dec 2026)

`js/fhir.js` turns everything on the device into FHIR R4 resources. Settings → Backup & data → **FHIR (R4)** has two buttons:

- **Download FHIR export (.json)** saves the whole device as one transaction bundle. It is a local file, like a backup.
- **Send mock patients to the test server** posts the made-up `MOCK_` patients to a FHIR server, 10 patients per transaction. Real patients cannot be sent this way: the code picks only `MOCK_` ids. The doctor is sent as "Test Doctor", never the name from Settings.

How the export behaves:

- **Ids.** Every resource has a fixed id made from the app's own id, with `_` changed to `-` (for example `MOCK_V001_0` becomes `Encounter/MOCK-V001-0`). Each send is therefore a `PUT`: sending again updates the same resources instead of adding copies.
- **Deletions.** Deleted records are sent as `DELETE`. A deleted prescription takes its diagnoses, medicines, tests and plan with it, so nothing is left pointing at a missing visit.
- **Changes over time.** A vaccine dose that was due and is now given swaps an `ImmunizationRecommendation` for an `Immunization`. A pregnancy that has ended removes its "Pregnant" status, LMP and EDD observations.
- **Doctor and narrative.** Every resource has a one-line human-readable summary (narrative). Visits, orders and observations name the doctor (`Practitioner/clinicmate-doctor`).
- **Left out.** The private note on a visit stays on the device. An age typed in years is not sent as a birth date.

### Test against HAPI (public test server hapi.fhir.org/baseR4, HAPI FHIR 8.13, FHIR 4.0.1)

Only the invented mock patients were sent.

- **Accepted.** All transactions went through: 37 patients and 1,720 entries in 4 bundles, with no errors.
- **Validated.** `$validate` on one resource of every type and category (21 kinds) returned **no errors**. The only warnings left are "LOINC is not loaded on this server", which is a limit of the public server.
- **Round trip.** The LMP, EDD, visit times (+05:30), medicines per visit, office ID and pregnancy count read back from the server match the app.
- **Sending again** made no duplicates: 5 visits on the device, 5 encounters on the server.
- **Changes made in the app reached the server:**
  - a deleted prescription removed its encounter and conditions;
  - a due vaccine marked given became an `Immunization`;
  - an ended pregnancy removed its "Pregnant" observation.

## Next phases

1. ~~**Export.**~~ Done, see above. Originally planned as: Add a "Download as FHIR bundle" button and validate the bundle against HAPI running locally in Docker (`docker run -p 8080:8080 hapiproject/hapi:latest`). This doesn't change how the app works.
2. **One-way push.** The device stays the main copy; an outbox sends changed records to the server (`PUT` with `If-Match` on `version`).
3. **Two-way sync.** Pull changes from the server, settle conflicts (the newer `updatedAt` wins, or ask the user), and support several devices.
4. **Before any real patient data goes to a server:**
   - Login: HAPI has none of its own. Use Keycloak or SMART on FHIR in front of it.
   - HTTPS.
   - `AuditEvent` logging.
   - Encrypted server backups.
   - A server located in India.
   - Compliance with the DPDP Act 2023.
   - HAPI needs Java and Postgres (about 2 GB RAM). GitHub Pages can't host it.
