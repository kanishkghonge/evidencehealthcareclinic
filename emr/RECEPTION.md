# Reception desk (`/emr/reception/`)

The reception PC (Debian, any browser) opens `/emr/reception/`, unlocks it with the clinic passcode, and enters a patient: name (required), phone, age, sex, address, height, weight, BP, pulse, SpO2, temperature. Any field except the name can be left empty.

The entry goes to Firestore. The doctor's iPad picks it up within a second or two: it creates the patient (or updates the existing one with the same phone number and name), saves the vitals for today, and adds them to **Today's queue**. Reception's list then shows "With doctor" and the office ID.

Only these reception entries are in the cloud. The doctor's records stay in the iPad's IndexedDB as before.

## One-time setup (about 10 minutes)

1. Go to https://console.firebase.google.com → **Add project** (Google Analytics: off).
2. **Build → Firestore Database → Create database**. Location: **asia-south1 (Mumbai)**. Start in production mode.
3. **Firestore → Rules**, paste this, and replace the email with the clinic account's:

       rules_version = '2';
       service cloud.firestore {
         match /databases/{db}/documents {
           match /intake/{id} {
             allow read, write: if request.auth != null && request.auth.token.email == 'CLINIC-SYNC-EMAIL';
           }
         }
       }

4. **Build → Authentication → Get started → Email/Password → Enable**. Under **Users → Add user**, create one clinic account with a strong password (not the 4-digit passcode).
5. **Authentication → Settings → Authorized domains**: add the site's domain.
6. **Project settings → Your apps → Web (</>)**, register an app, and copy `apiKey`, `authDomain`, `projectId` and `appId` into `js/cloud-config.js`. These values are not secret and can be committed.
7. On the iPad: ClinicMate → **Settings → Reception sync** → sign in with the clinic account.
8. On the reception PC: open `/emr/reception/`, enter the passcode, and sign in once with the same account.

The passcode on the reception page is the clinic's default passcode. If the doctor changes the passcode on the iPad, the reception passcode stays the same.

Firestore's free tier covers far more than one clinic uses.
