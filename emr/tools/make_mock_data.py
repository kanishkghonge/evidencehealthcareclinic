"""Make emr/data/mock-import.json: made-up patients for testing the EMR.

    py -I emr/tools/make_mock_data.py

Every name, number and record here is invented. IDs start with MOCK_ so Settings can remove them again.
Dates are written relative to BASE; the app shifts them to today when the file is loaded.
"""
import datetime as dt
import json
import os
import random

random.seed(108)
BASE = dt.date(2026, 12, 1)
OUT = os.path.join(os.path.dirname(__file__), "..", "data", "mock-import.json")

FIRST = ["Aarti", "Bhavna", "Chhavi", "Deepa", "Esha", "Farah", "Gauri", "Heena", "Isha", "Jyoti", "Kirti", "Lata", "Meera", "Nidhi", "Ojasvi",
         "Pooja", "Rashmi", "Sakshi", "Tanvi", "Uma", "Vandana", "Yamini", "Zoya", "Anjali", "Komal", "Shalini", "Ritu", "Swati", "Neelam", "Payal"]
LAST = ["Demo", "Testwal", "Sampleton", "Mockerjee", "Exampleja", "Dummyani"]

LIB = {
    "symptoms": [
        {"id": "MS1", "n": "Pregnancy", "c": 400}, {"id": "MS2", "n": "Irregular periods", "c": 120, "h": [{"q": "Cycle", "o": ["Delayed", "Frequent", "Unpredictable"]}]},
        {"id": "MS3", "n": "Heavy flow during periods", "c": 90, "h": [{"q": "Clots", "o": ["Yes", "No"]}, {"q": "Pads per day", "o": ["3-4", "5-6", ">6"]}]},
        {"id": "MS4", "n": "White vaginal discharge", "c": 80, "h": [{"q": "", "o": ["Itching", "Foul smell", "Curdy", "Watery"], "t": "Multioptions"}]},
        {"id": "MS5", "n": "Pain in abdomen", "c": 70, "h": [{"q": "Site", "o": ["Lower abdomen", "Right iliac fossa", "Left iliac fossa", "Epigastric"]}]},
        {"id": "MS6", "n": "Nausea and vomiting", "c": 60}, {"id": "MS7", "n": "Trying to conceive", "c": 55}, {"id": "MS8", "n": "Hot flushes", "c": 30},
        {"id": "MS9", "n": "Urine pregnancy test positive", "c": 50}, {"id": "MS10", "n": "Routine check up", "c": 45},
        {"id": "MF1", "n": "P/A", "f": 1, "c": 300, "h": [{"q": "", "o": ["NAD", "Soft", "Tender", "Distended"]}]},
        {"id": "MF2", "n": "P/A Uterus", "f": 1, "c": 200, "h": [{"q": "", "o": ["12-14 wks", "16-18 wks", "20-22 wks", "24-26 wks", "28-30 wks", "32-34 wks", "36 wks"]}, {"q": "", "o": ["Palpable", "Not palpable"]}]},
        {"id": "MF3", "n": "Fetal Heart Rate", "f": 1, "c": 180, "h": [{"q": "", "o": ["Present", "Absent"]}, {"q": "", "o": ["Regular", "Irregular"]}]},
        {"id": "MF4", "n": "P/S Cervix", "f": 1, "c": 90, "h": [{"q": "", "o": ["Healthy", "Erosion", "Hypertrophied", "Polyp"]}]},
        {"id": "MF5", "n": "P/V Uterus", "f": 1, "c": 80, "h": [{"q": "Size", "o": ["Normal size", "Bulky", "6 wks", "8 wks"]}, {"q": "Position", "o": ["AV", "RV"]}]},
        {"id": "MF6", "n": "Fetal Presentation", "f": 1, "c": 60, "h": [{"q": "", "o": ["Cephalic", "Breech", "Transverse"]}]},
    ],
    "diagnoses": [{"id": "MD1", "n": "Pregnancy", "c": 400}, {"id": "MD2", "n": "PCOS - Polycystic ovarian syndrome", "c": 120}, {"id": "MD3", "n": "Hypothyroidism", "c": 100},
                  {"id": "MD4", "n": "Uterine fibroid", "c": 60}, {"id": "MD5", "n": "GDM - Gestational diabetes mellitus", "c": 40}, {"id": "MD6", "n": "Vaginal candidiasis", "c": 50},
                  {"id": "MD7", "n": "Anaemia in pregnancy", "c": 45}, {"id": "MD8", "n": "Perimenopause", "c": 25}],
    "medicines": [
        {"id": "MM1", "n": "Fol-XT", "cat": "Tablet", "comp": "L-methylfolate + Pyridoxal 5 Phosphate + Mecobalamin", "c": 300, "dose": {"q": "1", "qt": "tablet", "f": "Once a day", "t": "After Food", "d": "1", "dt": "Months"}},
        {"id": "MM2", "n": "Shelcal XT", "cat": "Tablet", "comp": "Calcium + Vitamin D3 + L-methylfolate", "c": 250, "dose": {"q": "1", "qt": "tablet", "f": "Once a day", "t": "After Food", "d": "1", "dt": "Months"}},
        {"id": "MM3", "n": "Thyronorm (50 mcg)", "cat": "Tablet", "comp": "Thyroxine (50 mcg)", "c": 120, "dose": {"q": "1", "qt": "tablet", "f": "Once a day", "t": "Empty Stomach", "d": "3", "dt": "Months"}},
        {"id": "MM4", "n": "Doxinate", "cat": "Tablet", "comp": "Doxylamine + Pyridoxine", "c": 80, "dose": {"q": "1", "qt": "tablet", "f": "At bedtime", "d": "15", "dt": "Days"}},
        {"id": "MM5", "n": "Candid V6", "cat": "Vaginal Tablet", "comp": "Clotrimazole (100 mg)", "c": 60, "dose": {"q": "1", "qt": "tablet", "f": "At bedtime", "d": "6", "dt": "Days", "note": "Insert vaginally"}},
        {"id": "MM6", "n": "Metformin SR (500 mg)", "cat": "Tablet", "comp": "Metformin (500 mg)", "c": 70, "dose": {"q": "1", "qt": "tablet", "f": "Twice a day", "t": "After Food", "d": "3", "dt": "Months"}},
        {"id": "MM7", "n": "Orofer XT", "cat": "Tablet", "comp": "Ferrous Ascorbate + Folic acid", "c": 90, "dose": {"q": "1", "qt": "tablet", "f": "Once a day", "t": "After Food", "d": "1", "dt": "Months"}},
        {"id": "MM8", "n": "Meftal Spas", "cat": "Tablet", "comp": "Mefenamic acid + Dicyclomine", "c": 50, "dose": {"q": "1", "qt": "tablet", "f": "SOS", "d": "SoS"}},
        {"id": "MM9", "n": "Duphaston", "cat": "Tablet", "comp": "Dydrogesterone (10 mg)", "c": 40, "dose": {"q": "1", "qt": "tablet", "f": "Twice a day", "d": "10", "dt": "Days"}},
        {"id": "MM10", "n": "Protein powder (demo)", "cat": "Powder", "comp": "Whey protein", "c": 30, "dose": {"q": "1", "qt": "scoop", "f": "Once a day", "d": "1", "dt": "Months", "note": "In milk"}},
    ],
    "tests": [
        {"id": "MT1", "n": "CBC - Complete Blood Count", "type": "Pathology", "c": 300, "p": [{"id": "p1", "n": "Haemoglobin", "unit": "g/dL", "range": "12-15", "t": "Number"}, {"id": "p2", "n": "Platelet count", "unit": "lakh/cmm", "range": "1.5-4", "t": "Number"}]},
        {"id": "MT2", "n": "TSH", "type": "Pathology", "c": 200, "p": [{"id": "p3", "n": "TSH", "unit": "mIU/L", "range": "0.4-4.0", "t": "Number"}]},
        {"id": "MT3", "n": "Fasting Blood Sugar", "type": "Pathology", "c": 150, "p": [{"id": "p4", "n": "FBS", "unit": "mg/dL", "range": "70-100", "t": "Number"}]},
        {"id": "MT4", "n": "Urine Routine", "type": "Pathology", "c": 150},
        {"id": "MT5", "n": "Ultrasound NT scan", "type": "Imaging", "c": 80, "p": [{"id": "p5", "n": "Nuchal Translucency", "unit": "mm", "t": "Number"}, {"id": "p6", "n": "Nasal Bone", "t": "Options", "o": ["Visible", "Not visible"]}]},
        {"id": "MT6", "n": "Ultrasound anomaly scan", "type": "Imaging", "c": 70},
        {"id": "MT7", "n": "OGTT 75 g", "type": "Pathology", "c": 60},
        {"id": "MT8", "n": "Ultrasound pelvis - TVS", "type": "Imaging", "c": 90},
    ],
    "panels": [{"id": "MP1", "n": "First trimester", "tests": ["MT1", "MT2", "MT3", "MT4"]}],
    "procedures": [{"id": "MPR1", "n": "Pap smear", "c": 40}, {"id": "MPR2", "n": "Copper-T insertion", "c": 20}, {"id": "MPR3", "n": "Endometrial biopsy", "c": 10}],
    "advice": [{"id": "MA1", "n": "Plenty of fluids", "c": 200}, {"id": "MA2", "n": "Frequent small meals", "c": 150}, {"id": "MA3", "n": "Daily fetal movement count after 28 weeks", "c": 100},
               {"id": "MA4", "n": "Regular walking 30 minutes a day", "c": 120}, {"id": "MA5", "n": "Report immediately if bleeding, leaking or pain", "c": 90}, {"id": "MA6", "n": "Avoid sugar and fried food", "c": 70}],
    "exams": [{"id": "MEX1", "n": "P/A: Obstetric", "short": "P/A: Ob", "items": ["MF2", "MF3", "MF6"]}, {"id": "MEX2", "n": "P/S & P/V: Gynae", "short": "P/S P/V", "items": ["MF4", "MF5"]}],
    "plans": [{"id": "MPL1", "n": "GDM diet 1800 kcal (demo)", "type": "Diet", "items": [["Breakfast", "1 bowl poha / 2 multigrain toast + 1 egg"], ["Lunch", "2 phulka + dal + sabzi + salad"], ["Dinner", "2 phulka + paneer / dal + sabzi"]]}],
    "vaccines": [],
    "templates": [{"id": "MTPL1", "n": "First ANC visit (demo)", "type": "visit", "complaints": [{"n": "Pregnancy"}], "findings": [], "diagnosis": [{"id": "MD1", "n": "Pregnancy"}],
                   "meds": [{"n": "Fol-XT", "cat": "Tablet", "q": "1", "qt": "tablet", "f": "Once a day", "t": "After Food", "d": "1", "dt": "Months"}],
                   "tests": [{"n": "CBC - Complete Blood Count", "type": "Pathology"}, {"n": "TSH", "type": "Pathology"}, {"n": "Ultrasound NT scan", "type": "Imaging"}], "advice": ["Plenty of fluids", "Frequent small meals"]}],
    "dxLinks": {"MD1": {"m": ["MM1", "MM2"], "t": ["MT1", "MT2", "MT5"], "a": ["MA1", "MA2"]}, "MD2": {"m": ["MM6"], "t": ["MT8", "MT3"], "a": ["MA4", "MA6"]},
                "MD3": {"m": ["MM3"], "t": ["MT2"]}, "MD6": {"m": ["MM5"]}, "MD7": {"m": ["MM7"], "t": ["MT1"]}, "MD5": {"m": ["MM6"], "t": ["MT7"], "a": ["MA6"]}},
    "symLinks": {"MS1": ["MD1", "MD7"], "MS2": ["MD2", "MD3"], "MS3": ["MD4"], "MS4": ["MD6"], "MS8": ["MD8"], "MS9": ["MD1"]},
}
M = {m["n"]: m for m in LIB["medicines"]}


def d(off):
    return (BASE + dt.timedelta(days=off)).isoformat()


def med(name):
    m = M[name]
    return {"id": m["id"], "n": m["n"], "cat": m["cat"], "comp": m["comp"], **m["dose"]}


patients, visits, vitals, labs, vaccs, certs = [], [], [], [], [], []
for i in range(36):
    pid = f"MOCK_P{i + 1:03d}"
    age = random.randint(20, 52)
    kind = "preg" if i < 14 else "pcos" if i < 21 else "thyroid" if i < 26 else "peri" if age > 42 else "gyn"
    p = {"id": pid, "officeId": f"DM{1000 + i}", "name": f"{FIRST[i % len(FIRST)]} {LAST[i % len(LAST)]}", "sex": "Female",
         "dob": d(-age * 365 - random.randint(0, 300)), "dobEstimated": 1, "mobile": f"90000{i + 1:05d}", "createdAt": d(-400 + i * 5) + "T10:00", "src": "mock"}
    if i % 7 == 0:
        p["flags"] = ["Hypothyroid"] if kind != "preg" else ["Previous LSCS"]
    if i % 9 == 0:
        p["allergies"] = "Sulfa drugs"
    nvis = random.randint(2, 7)
    if kind == "preg":
        lmp_off = -random.randint(40, 285)   # spread EDDs over the coming months
        lmp = d(lmp_off)
        p["obstetric"] = {"gpale": {"G": "2", "P": "1", "L": "1"} if i % 2 else {"G": "1"},
                          "pregnancies": ([{"n": "G1", "Type": "Para", "Mode": "LSCS" if i % 7 == 0 else "NVD", "Child": "Male", "Date of delivery": "2022"}] if i % 2 else []) +
                                         [{"n": "G2" if i % 2 else "G1", "Type": "Pregnant", "Pregnancy Start Date": lmp}],
                          "current": {"LMP": lmp}}
        p["menstrual"] = {"lmp": lmp, "lmpHistory": [lmp]}
        dates = sorted({min(-1, lmp_off + 42 + k * random.randint(25, 35)) for k in range(nvis)})
    else:
        lmp = d(-random.randint(5, 40))
        p["menstrual"] = {"lmp": lmp, "lmpHistory": [lmp], "Cycle": "Irregular" if kind == "pcos" else "Menopause" if kind == "peri" and i % 2 else "Regular"}
        dates = sorted({-random.randint(1, 360) for _ in range(nvis)})
    patients.append(p)
    for j, off in enumerate(dates):
        date = d(off)
        v = {"id": f"MOCK_V{i + 1:03d}_{j}", "patientId": pid, "date": f"{date}T{random.randint(10, 19):02d}:{random.choice(['05', '20', '35', '50'])}",
             "complaints": [], "findings": [], "diagnosis": [], "meds": [], "tests": [], "advice": [], "procedures": [], "plans": [], "src": "mock"}
        if kind == "preg":
            ga_w = (off - lmp_off) // 7
            v["complaints"] = [{"id": "MS1", "n": "Pregnancy", "note": f"{ga_w} weeks"}] + ([{"id": "MS6", "n": "Nausea and vomiting", "dur": "5", "durT": "Days"}] if ga_w < 14 else [])
            v["findings"] = [{"id": "MF1", "n": "P/A", "f": 1, "h": [["", "Soft"]]}] if ga_w < 14 else [
                {"id": "MF2", "n": "P/A Uterus", "f": 1, "g": "P/A: Ob", "h": [["", f"{min(36, ga_w - ga_w % 2)}-{min(36, ga_w - ga_w % 2) + 2} wks"], ["", "Palpable"]]},
                {"id": "MF3", "n": "Fetal Heart Rate", "f": 1, "g": "P/A: Ob", "h": [["", "Present"], ["", "Regular"]]}]
            v["diagnosis"] = [{"id": "MD1", "n": "Pregnancy"}] + ([{"id": "MD7", "n": "Anaemia in pregnancy"}] if i % 5 == 0 else [])
            v["meds"] = [med("Fol-XT")] if ga_w < 14 else [med("Shelcal XT"), med("Orofer XT")]
            if ga_w < 14:
                v["meds"].append(med("Doxinate"))
                v["tests"] = [{"id": "MT1", "n": "CBC - Complete Blood Count", "type": "Pathology"}, {"id": "MT2", "n": "TSH", "type": "Pathology"}, {"id": "MT5", "n": "Ultrasound NT scan", "type": "Imaging"}]
            elif 18 <= ga_w <= 22:
                v["tests"] = [{"id": "MT6", "n": "Ultrasound anomaly scan", "type": "Imaging"}]
            elif 24 <= ga_w <= 28:
                v["tests"] = [{"id": "MT7", "n": "OGTT 75 g", "type": "Pathology"}]
            v["advice"] = ["Plenty of fluids", "Frequent small meals"] + (["Daily fetal movement count after 28 weeks"] if ga_w >= 28 else [])
            v["gynae"] = {"pregnant": 1, "lmp": lmp, "ga": f"{ga_w}w {(off - lmp_off) % 7}d"}
            base_w = 52 + i % 9
            vitals += [{"id": f"{v['id']}_w", "patientId": pid, "date": date, "k": "weight", "v": str(base_w + ga_w // 4)},
                       {"id": f"{v['id']}_s", "patientId": pid, "date": date, "k": "sys", "v": str(random.choice([100, 110, 110, 120, 130]))},
                       {"id": f"{v['id']}_d", "patientId": pid, "date": date, "k": "dia", "v": str(random.choice([60, 70, 70, 80, 84]))}]
            if ga_w >= 24:
                vitals.append({"id": f"{v['id']}_f", "patientId": pid, "date": date, "k": "fundal", "v": str(ga_w - 2)})
            if ga_w < 14 and j == 0:
                labs += [{"id": f"MOCK_L{i}_hb", "patientId": pid, "date": d(off + 3), "testId": "MT1", "test": "CBC - Complete Blood Count", "param": "Haemoglobin", "v": str(round(random.uniform(9.5, 12.8), 1)), "unit": "g/dL", "range": "12-15"},
                         {"id": f"MOCK_L{i}_tsh", "patientId": pid, "date": d(off + 3), "testId": "MT2", "test": "TSH", "param": "TSH", "v": str(round(random.uniform(0.8, 5.2), 2)), "unit": "mIU/L", "range": "0.4-4.0"}]
        elif kind == "pcos":
            v["complaints"] = [{"id": "MS2", "n": "Irregular periods", "h": [["Cycle", "Delayed"]], "dur": "6", "durT": "Months"}]
            v["diagnosis"] = [{"id": "MD2", "n": "PCOS - Polycystic ovarian syndrome"}]
            v["meds"] = [med("Metformin SR (500 mg)")]
            v["tests"] = [{"id": "MT8", "n": "Ultrasound pelvis - TVS", "type": "Imaging"}, {"id": "MT3", "n": "Fasting Blood Sugar", "type": "Pathology"}]
            v["advice"] = ["Regular walking 30 minutes a day", "Avoid sugar and fried food"]
        elif kind == "thyroid":
            v["complaints"] = [{"id": "MS10", "n": "Routine check up"}]
            v["diagnosis"] = [{"id": "MD3", "n": "Hypothyroidism"}]
            v["meds"] = [med("Thyronorm (50 mcg)")]
            v["tests"] = [{"id": "MT2", "n": "TSH", "type": "Pathology"}]
        else:
            v["complaints"] = [{"id": "MS4", "n": "White vaginal discharge", "h": [["", "Itching, Curdy"]], "dur": "1", "durT": "Weeks"}] if kind == "gyn" else [{"id": "MS8", "n": "Hot flushes", "dur": "3", "durT": "Months"}]
            v["findings"] = [{"id": "MF4", "n": "P/S Cervix", "f": 1, "h": [["", "Healthy"]]}]
            v["diagnosis"] = [{"id": "MD6", "n": "Vaginal candidiasis"}] if kind == "gyn" else [{"id": "MD8", "n": "Perimenopause"}]
            v["meds"] = [med("Candid V6")] if kind == "gyn" else [med("Shelcal XT")]
            if kind == "gyn" and j == 0:
                v["procedures"] = [{"n": "Pap smear", "type": "advised"}]
        if j == len(dates) - 1:
            fu = random.choice([7, 14, 30])
            v["followUp"] = {"days": fu, "date": d(off + fu), "note": "Review with reports"}
        visits.append(v)
    if kind == "gyn" and i % 2 == 0:
        vaccs += [{"id": f"MOCK_VAC{i}_1", "patientId": pid, "vaccineId": "vac_1", "n": "HPV 1", "given": d(-120), "brand": "Gardasil 9"},
                  {"id": f"MOCK_VAC{i}_2", "patientId": pid, "vaccineId": "vac_2", "n": "HPV 2", "due": d(i % 3 - 1)}]
    if kind == "preg" and i % 4 == 0:
        vaccs.append({"id": f"MOCK_VAC{i}_t", "patientId": pid, "vaccineId": "vac_4", "n": "Tdap (pregnancy)", "due": d(random.randint(0, 20))})
certs.append({"id": "MOCK_C1", "patientId": "MOCK_P020", "visitId": "", "date": d(-10) + "T11:00", "title": "MEDICAL FITNESS CERTIFICATE",
              "html": "I certify that I have examined <b>a demo patient</b> and she is fit to resume work."})

out = {"format": "evhc-emr", "version": 1, "source": "mock", "baseDate": BASE.isoformat(),
       "note": "Made-up test data. Every name and number is invented.",
       "settings": {"name": "Dr. Demo Doctor", "spec": "Obstetrician & Gynaecologist", "clinic": "Demo Clinic", "address": "Sector 0, Demo City", "phone": "90000 00000"},
       "patients": patients, "visits": visits, "vitals": vitals, "labs": labs, "vaccinations": vaccs, "certificates": certs, "attachments": [], "library": LIB}
with open(OUT, "w", encoding="utf-8") as f:
    json.dump(out, f, ensure_ascii=False, separators=(",", ":"))
print({k: len(v) for k, v in out.items() if isinstance(v, list)}, os.path.getsize(OUT), "bytes")
