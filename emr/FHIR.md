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

## Next phases

1. **Export.** Add a "Download as FHIR bundle" button and validate the bundle against HAPI running locally in Docker (`docker run -p 8080:8080 hapiproject/hapi:latest`). This doesn't change how the app works.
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
