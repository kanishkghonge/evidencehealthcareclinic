"""Build the EMR import file from the old app's export.

    py -I emr/tools/build_import.py <full_export.json> <images_dir> <out.json.gz>

Input:  full_export.json made by the extraction tools
Output: one gzipped JSON file with patients, visits, labs, vitals, vaccinations,
        certificates, photos, the doctor's libraries from the old app and settings.
        Load it in the app: Settings -> Data -> Import patient data.

THE OUTPUT HOLDS REAL PATIENT RECORDS. Never commit it, upload it or email it.
This script itself contains no patient data.
"""
import base64
import collections
import datetime as dt
import gzip
import json
import os
import re
import sys

IST = dt.timedelta(hours=5, minutes=30)


# ---------- helpers ----------
def utc_iso_to_ist(s):
    """'2022-02-25T14:39:20' (UTC, from the export) -> '2022-02-25T20:09' IST."""
    if not s or not isinstance(s, str):
        return None
    try:
        t = dt.datetime.fromisoformat(s[:19]) + IST
        return t.strftime("%Y-%m-%dT%H:%M")
    except ValueError:
        return None


def ist_date(s):
    """Any date from the old app ('2021-07-16 18:30:00 +0000' or ISO UTC) -> 'YYYY-MM-DD' in IST."""
    if not s or not isinstance(s, str):
        return None
    m = re.match(r"(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2}:\d{2})", s)
    if not m:
        return None
    t = dt.datetime.fromisoformat(m.group(1) + "T" + m.group(2)) + IST
    if t.year < 1900:
        return None
    return t.strftime("%Y-%m-%d")


def clean(s):
    if s is None:
        return ""
    s = str(s).strip()
    # "None" is kept: in this data it is a real answer ("Congenital anomaly: None", pain "None"),
    # never a stand-in for a missing value (missing values arrive as null)
    return "" if s == "()" else s


def num(x):
    try:
        f = float(x)
        return int(f) if f == int(f) else f
    except (TypeError, ValueError):
        return 0


def drop_empty(d):
    return {k: v for k, v in d.items() if v not in (None, "", [], {}, 0) or k in ("v",)}


# ---------- main ----------
def main(src, img_dir, out):
    print("reading", src)
    d = json.load(open(src, encoding="utf-8"))

    pt_by_pk = {p["Z_PK"]: p for p in d["patientrecord"]}
    inv_name = {i["investigationid"]: i["name"] for i in d["investigation"]}

    # ----- patients -----
    patients = []
    for p in d["patientrecord"]:
        name = " ".join(clean(p.get(k)) for k in ("firstname", "middlename", "lastname") if clean(p.get(k)))
        dob = ist_date(p.get("dateofbirth")) or ist_date(p.get("estimateddob"))
        addr = ", ".join(x for x in (clean(p.get("address")), clean(p.get("street")), clean(p.get("locality")), clean(p.get("city")), clean(p.get("pincode"))) if x)
        patients.append(drop_empty({
            "id": p["patientid"],
            "officeId": clean(p.get("officeid")),
            "name": name,
            "sex": clean(p.get("sex")) or "Female",
            "dob": dob,
            "dobEstimated": 0 if p.get("dateofbirth") else 1,
            "mobile": clean(p.get("mobilenumber")),
            "mobile2": clean(p.get("mobilenumbersecondary")),
            "email": clean(p.get("email")),
            "address": addr,
            "bloodGroup": clean(p.get("bloodgroup")),
            "relative": clean(p.get("fathername")),
            "profession": clean(p.get("profession")),
            "referredBy": clean(p.get("referredby")),
            "allergies": clean(p.get("allergies")),
            "medicalHistory": clean(p.get("significanthistory")),
            "familyHistory": clean(p.get("familyhistory")),
            "surgicalHistory": clean(p.get("hospitalization")),
            "notes": clean(p.get("additionalnotes")),
            "createdAt": utc_iso_to_ist(p.get("createddate")),
            "src": "import",
        }))

    # ----- obstetric + menstrual history (casesheet) -----
    latest = {}
    for r in d["casesheet"]:
        k = r["resultid"]
        if k not in latest or (r.get("clientupdatedat") or "") >= (latest[k].get("clientupdatedat") or ""):
            latest[k] = r
    obs = collections.defaultdict(lambda: {"gpale": {}, "preg": collections.defaultdict(dict), "cur": {}, "men": {}, "lmps": []})
    for r in latest.values():
        if r.get("status") == "deleted":
            continue
        q = r.get("question") or {}
        title = (q.get("title") if isinstance(q, dict) else "") or ""
        title = title.rstrip(":").strip()
        val = (r.get("value") or {}).get("value") if isinstance(r.get("value"), dict) else r.get("value")
        if isinstance(val, list):
            val = ", ".join(str(x) for x in val)
        if val is None or val == "":
            continue
        val = str(val)
        if re.match(r"\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}", val):
            val = ist_date(val)
        o = obs[r["patientid"]]
        sg = r.get("subgroup") or ""
        if r["name"] == "Menstrual History":
            if title == "LMP":
                o["lmps"].append(val)
            elif title:
                o["men"][title] = val
        elif sg == "GPALE":
            o["gpale"][title[:1]] = val  # G P A L E
        elif re.match(r"G\d+$", sg):
            o["preg"][sg][title or "Note"] = val
        elif sg == "":
            o["cur"][title] = val
    by_id = {p["id"]: p for p in patients}
    for pid, o in obs.items():
        p = by_id.get(pid)
        if not p:
            continue
        g = {}
        g["gpale"] = {k: v for k, v in o["gpale"].items() if k in "GPALE"}
        g["pregnancies"] = [dict(n=k, **v) for k, v in sorted(o["preg"].items(), key=lambda kv: int(kv[0][1:]))]
        if o["cur"]:
            g["current"] = o["cur"]
        if o["lmps"] or o["men"]:
            lm = sorted(set(o["lmps"]))
            p["menstrual"] = drop_empty({"lmp": lm[-1] if lm else None, "lmpHistory": lm, **o["men"]})
        p["obstetric"] = drop_empty(g)

    # ----- visits -----
    def sym_item(s):
        a = s.get("attributes") or {}
        h = [[clean(x.get("query")), clean(x.get("value"))] for x in (s.get("hopis") or []) if clean(x.get("value"))]
        return drop_empty({
            "id": s.get("symptomID"), "n": clean(s.get("name")), "f": 1 if num(s.get("isFinding")) else 0,
            "note": clean(a.get("note")), "dur": clean(a.get("duration")),
            "durT": clean(a.get("durationType")) if clean(a.get("duration")) else "",
            "sev": clean(a.get("severity")), "h": h,
        })

    def med_item(m):
        md = m.get("medication") or {}
        sch = clean(md.get("dosageSchedule"))
        return drop_empty({
            "id": m.get("medicineID"), "n": clean(m.get("name")), "cat": clean(m.get("category")),
            "comp": clean(m.get("compositionName")),
            "q": clean(md.get("quantity")), "qt": clean(md.get("quantityType")),
            "f": " ".join(x for x in (clean(md.get("frequency1")), clean(md.get("frequency2")), clean(md.get("frequency3"))) if x),
            "sch": "" if not sch or set(sch.replace(",", "")) <= {"0"} else sch,
            "t": clean(md.get("timing")), "d": clean(md.get("duration")),
            "dt": clean(md.get("durationType")) if clean(md.get("duration")) else "",
            "note": clean(md.get("note")), "route": clean(md.get("route")),
        })

    def gynae_snapshot(gi):
        if not isinstance(gi, dict):
            return None
        s = {}
        for r in (gi.get("obstetric") or []) + (gi.get("menstrual") or []):
            q = (r.get("question") or {}).get("title", "")
            val = (r.get("value") or {}).get("value") if isinstance(r.get("value"), dict) else None
            if not val:
                continue
            val = str(val)
            if re.match(r"\d{4}-\d{2}-\d{2} \d{2}", val):
                val = ist_date(val)
            sg = r.get("subgroup") or ""
            if sg == "GPALE":
                s.setdefault("gpale", {})[q[:1]] = val
            elif q == "LMP":
                s["lmp"] = val
            elif q == "EDD by date":
                s["edd"] = val
            elif q == "Gestational age":
                s["ga"] = val
            elif q == "EDD by USG":
                s["eddUsg"] = val
            elif q == "GA by USG":
                s["gaUsg"] = val
            elif q == "Type" and re.match(r"G\d+$", sg) and val == "Pregnant":
                s["pregnant"] = 1
        return s or None

    notes_by_pk = {n["Z_PK"]: n for n in d["notes"]}
    visits = []
    visit_by_pk = {}
    for v in d["visit"]:
        p = pt_by_pk.get(v["patient"])
        if not p:
            continue
        syms = {}
        for s in v.get("symptoms") or []:
            syms[s.get("symptomID") or s.get("name")] = s
        groups = {}
        for e in v.get("exams") or []:
            for s in e.get("symptoms") or []:
                k = s.get("symptomID") or s.get("name")
                groups[k] = e.get("shortName") or e.get("name")
                old = syms.get(k)
                if not old or sum(1 for x in s.get("hopis") or [] if x.get("value")) > sum(1 for x in old.get("hopis") or [] if x.get("value")):
                    syms[k] = s
        comp = []
        for k, s in syms.items():
            it = sym_item(s)
            if k in groups:
                it["g"] = groups[k]
            comp.append(it)
        n = notes_by_pk.get(v.get("note")) if v.get("note") else None
        date = utc_iso_to_ist(v.get("datetime") or v.get("starttime"))
        fu_days = int(num(v.get("followupdays")))
        fu = None
        if fu_days > 0 and date:
            fu_date = (dt.date.fromisoformat(date[:10]) + dt.timedelta(days=fu_days)).isoformat()
            fu = drop_empty({"days": fu_days, "date": fu_date, "note": clean(v.get("followupplan"))})
        elif clean(v.get("followupplan")):
            fu = {"note": clean(v.get("followupplan"))}
        ref = [r for r in (v.get("referrals") or []) if clean(r.get("name")) or clean(r.get("referNote"))]
        vis = drop_empty({
            "id": v["visitid"], "patientId": p["patientid"], "date": date,
            "end": utc_iso_to_ist(v.get("endtime")),
            "complaints": [c for c in comp if not c.get("f")],
            "findings": [c for c in comp if c.get("f")],
            "diagnosis": [drop_empty({"id": x.get("diagnosisID"), "n": clean(x.get("name")),
                                      "note": clean((x.get("attributes") or {}).get("note"))}) for x in v.get("diagnosis") or []],
            "meds": [med_item(m) for m in v.get("medicines") or []],
            "tests": [drop_empty({"id": x.get("investigationID"), "n": clean(x.get("name")), "type": clean(x.get("type")),
                                  "on": ist_date((x.get("details") or {}).get("scheduledDate"))}) for x in v.get("investigations") or []],
            "advice": [clean(x.get("text")) for x in v.get("instructions") or [] if clean(x.get("text"))],
            "procedures": [drop_empty({"n": clean(x.get("procedureName")), "type": clean(x.get("type")),
                                       "params": [[clean(q.get("name")), clean(q.get("value"))] for q in x.get("parameters") or [] if clean(q.get("value"))]})
                           for x in v.get("procedureresults") or []],
            "plans": [drop_empty({"n": clean(x.get("name")), "type": clean(x.get("type")),
                                  "items": [[clean(a.get("name")), clean(a.get("text"))] for a in x.get("activities") or []]}) for x in v.get("plans") or []],
            "gynae": gynae_snapshot(v.get("gynaeinfo")),
            "followUp": fu,
            "refer": [drop_empty({"n": clean(r.get("name")), "spec": clean(r.get("speciality")), "note": clean(r.get("referNote")),
                                  "phone": clean(r.get("mobileNumber"))}) for r in ref],
            "rxNote": clean(n.get("additionalnotes")) if n else "",
            "src": "import",
        })
        visits.append(vis)
        visit_by_pk[v["Z_PK"]] = vis

    # ----- vitals, labs, vaccinations, certificates -----
    vit_key = {"weight": "weight", "bmi": "bmi", "bsa": "bsa", "systolic": "sys", "diastolic": "dia",
               "fundal ht.": "fundal", "pulse": "pulse", "height": "height", "temperature": "temp",
               "spo2": "spo2", "r rate": "rr", "spot blood sugar": "rbs", "general-rbs": "rbs"}
    vitals = []
    for r in d["patientvitals"]:
        if r.get("status") == "deleted" or not clean(r.get("value")):
            continue
        vitals.append({"id": r["patientVitalID"] if "patientVitalID" in r else r["patientvitalid"], "patientId": r["patientid"],
                       "date": ist_date(r.get("date")), "k": vit_key.get((r.get("name") or "").lower(), (r.get("name") or "").lower()),
                       "v": clean(r.get("value"))})

    labs = []
    for r in d["investigationresult"]:
        if r.get("status") == "deleted" or not clean(r.get("value")):
            continue
        labs.append(drop_empty({"id": r["investigationresultid"], "patientId": r["patientid"], "date": ist_date(r.get("date")),
                                "testId": r.get("investigationid"), "test": inv_name.get(r.get("investigationid"), ""),
                                "param": clean(r.get("name")), "v": clean(r.get("value")), "unit": clean(r.get("unit")),
                                "range": clean(r.get("range")), "note": clean(r.get("note"))}))

    vaccinations = []
    for r in d["vaccination"]:
        vac = r.get("vaccine") or {}
        if r.get("status") == "deleted":
            continue
        due = ist_date(r.get("duedate"))
        vaccinations.append(drop_empty({"id": r["vaccinationid"], "patientId": r["patientid"],
                                        "vaccineId": vac.get("vaccineID") if isinstance(vac, dict) else "",
                                        "n": vac.get("name") if isinstance(vac, dict) else str(vac),
                                        "due": due if due and due > "1990" else None, "given": ist_date(r.get("givendate")),
                                        "brand": clean(r.get("brand")), "note": clean(r.get("notes"))}))

    certificates = []
    for f in d["form"]:
        vis = visit_by_pk.get(f.get("visit"))
        if not vis:
            continue
        certificates.append({"id": f["formid"], "patientId": vis["patientId"], "visitId": vis["id"],
                             "date": vis.get("date"), "title": clean(f.get("name")), "html": f.get("text") or ""})

    attachments = []
    for im in d["image"]:
        if im.get("type") == "Template" or not im.get("patientid"):
            continue
        fn = None
        for ext in ("", ".jpeg", ".jpg", ".png"):
            pth = os.path.join(img_dir, im["imageid"] + ext)
            if os.path.isfile(pth):
                fn = pth
                break
        rec = {"id": im["imageid"], "patientId": im["patientid"], "date": utc_iso_to_ist(im.get("imagedate")),
               "kind": im.get("type") or "", "visitId": im.get("visitid") or "", "name": im["imageid"]}
        if fn:
            rec["mime"] = "image/jpeg"
            rec["data"] = base64.b64encode(open(fn, "rb").read()).decode()
        else:
            rec["missing"] = 1  # lived on the old app's servers, never downloaded to the iPad
        attachments.append(rec)

    # ----- the doctor's libraries -----
    def hopi_lib(hs):
        return [drop_empty({"q": clean(h.get("query")), "o": [x.strip() for x in (h.get("options") or "").split(",") if x.strip()],
                            "t": clean(h.get("type"))}) for h in hs or []]

    lib = {}
    lib["symptoms"] = [drop_empty({"id": s["symptomid"], "n": clean(s["name"]), "f": 1 if s.get("isfinding") else 0,
                                   "c": int(num(s.get("counter"))), "h": hopi_lib(s.get("hopis"))})
                       for s in d["symptom"] if clean(s.get("name"))]
    lib["diagnoses"] = [drop_empty({"id": x["diagnosisid"], "n": clean(x["name"]), "c": int(num(x.get("counter")))})
                        for x in d["diagnosis"] if clean(x.get("name"))]
    tmpl_by_med = {}
    templates = []
    for t in d["template"]:
        if t.get("status") == "deleted":
            continue
        det = t.get("details") or {}
        if t.get("type") == "Medication":
            md = det.get("medication") or {}
            item = med_item({"medicineID": det.get("medicineID"), "name": det.get("name"), "category": det.get("category"),
                             "compositionName": det.get("compositionName"), "medication": md})
            tmpl_by_med[det.get("medicineID")] = item
        else:
            templates.append({"id": t["templateid"], "n": clean(t.get("name")), "type": "visit",
                              "complaints": [sym_item(s) for s in det.get("symptoms") or [] if not num(s.get("isFinding"))],
                              "findings": [sym_item(s) for s in det.get("symptoms") or [] if num(s.get("isFinding"))],
                              "diagnosis": [{"n": clean(x.get("name"))} for x in det.get("diagnosis") or []],
                              "meds": [med_item(m) for m in det.get("medicines") or []],
                              "tests": [{"n": clean(x.get("name")), "type": clean(x.get("type"))} for x in det.get("investigations") or []],
                              "advice": [clean(x.get("text")) for x in det.get("instructions") or []]})
    lib["templates"] = templates
    meds = []
    for m in d["medicine"]:
        if not clean(m.get("name")):
            continue
        rec = drop_empty({"id": m["medicineid"], "n": clean(m["name"]), "cat": clean(m.get("category")),
                          "comp": clean(m.get("compositionname")), "mfr": clean(m.get("manufacturer")),
                          "c": int(num(m.get("counter"))), "cid": clean(m.get("compositionid"))})
        dose = tmpl_by_med.get(m["medicineid"]) or (med_item({"medication": m["medication"]}) if isinstance(m.get("medication"), dict) else None)
        if dose:
            rec["dose"] = {k: dose[k] for k in ("q", "qt", "f", "sch", "t", "d", "dt", "note") if k in dose}
        meds.append(rec)
    lib["medicines"] = meds
    params = collections.defaultdict(list)
    for p in d["investigationparameters"]:
        for iid in p.get("investigationids") or [p.get("investigationid")]:
            params[iid].append(drop_empty({"id": p["parameterid"], "n": clean(p.get("name")), "unit": clean(p.get("unit")),
                                           "range": clean(p.get("range")), "t": clean(p.get("type")),
                                           "o": [x for x in (p.get("options") or []) if isinstance(x, str)] or
                                                [x.strip() for x in (p.get("optionsvalue") or "").split(",") if x.strip()]}))
    lib["tests"] = [drop_empty({"id": i["investigationid"], "n": clean(i["name"]), "type": clean(i.get("type")),
                                "c": int(num(i.get("counter"))), "p": params.get(i["investigationid"], [])})
                    for i in d["investigation"] if clean(i.get("name"))]
    lib["panels"] = [{"id": p["investigationpanelid"], "n": clean(p["name"]), "tests": p.get("investigationids") or []} for p in d["investigationpanel"]]
    lib["procedures"] = [drop_empty({"id": x["procedureid"], "n": clean(x["name"]), "c": int(num(x.get("counter")))})
                         for x in d["procedure"] if clean(x.get("name")) and x.get("status") != "deleted"]
    lib["advice"] = [drop_empty({"id": x["instructionid"], "n": clean(x["text"]), "c": int(num(x.get("counter")))})
                     for x in d["instruction"] if clean(x.get("text"))]
    lib["exams"] = [{"id": e["examid"], "n": clean(e["name"]), "short": clean(e.get("shortname")),
                     "items": [c.get("typeID") for c in e.get("collections") or []]} for e in d["examination"]]
    lib["vaccines"] = [drop_empty({"id": v["vaccineid"], "n": clean(v["name"]), "group": clean(v.get("agegroup")),
                                   "days": int(num(v.get("daysafterbirth"))), "brands": [b for b in (v.get("brands") or "").split(",") if b],
                                   "dep": clean(v.get("dependency"))}) for v in d["vaccine"]]
    lib["plans"] = [{"id": p["planid"], "n": clean(p["name"]), "type": clean(p.get("type")),
                     "items": [[clean(a.get("name")), clean(a.get("text"))] for a in p.get("activities") or []]} for p in d["plan"]]
    # suggestion links: complaint -> diagnoses, diagnosis -> medicines / tests / advice
    comp2med = collections.defaultdict(list)
    for r in d["composition2medicine"]:
        comp2med[r["compositionid"]].append(r["medicineid"])
    links = collections.defaultdict(lambda: collections.defaultdict(list))
    for r in sorted(d["diagnosis2composition"], key=lambda r: -num(r.get("counter"))):
        links[r["diagnosisid"]]["m"].extend(comp2med.get(r["compositionid"], [])[:2])
    for r in sorted(d["diagnosis2investigation"], key=lambda r: -num(r.get("counter"))):
        links[r["diagnosisid"]]["t"].append(r["investigationid"])
    for r in sorted(d["diagnosis2instruction"], key=lambda r: -num(r.get("counter"))):
        links[r["diagnosisid"]]["a"].append(r["instructionid"])
    lib["dxLinks"] = {k: {kk: vv[:12] for kk, vv in v.items()} for k, v in links.items()}
    s2d = collections.defaultdict(list)
    for r in sorted(d["symptom2diagnosis"], key=lambda r: -num(r.get("counter"))):
        s2d[r["symptomid"]].append(r["diagnosisid"])
    lib["symLinks"] = {k: v[:10] for k, v in s2d.items()}

    # ----- settings -----
    doc = d["doctor"][0] if d["doctor"] else {}
    cl = d["clinic"][0] if d["clinic"] else {}
    addr = cl.get("address") or {}
    max_office = 0
    for p in patients:
        m = re.match(r"([A-Za-z]+)(\d+)$", p.get("officeId", ""))
        if m:
            max_office = max(max_office, int(m.group(2)))
    settings = drop_empty({
        "name": "Dr. " + " ".join(x for x in (clean(doc.get("firstname")), clean(doc.get("lastname"))) if x),
        "qual": clean(doc.get("education")),
        "spec": clean(doc.get("speciality")),
        "reg": clean(doc.get("registration")),
        "clinic": clean(cl.get("name")),
        "address": ", ".join(str(x) for x in (addr.get("line2"), addr.get("area"), addr.get("city"), addr.get("pincode")) if x),
        "phone": clean(cl.get("contact")) or clean(doc.get("mobilenumber")),
        "email": clean(doc.get("email")),
        "officeNext": max_office + 1,
    })

    out_obj = {
        "format": "evhc-emr", "version": 1, "source": "import",
        "builtAt": dt.datetime.now().isoformat(timespec="seconds"),
        "counts": {},
        "settings": settings,
        "patients": patients, "visits": visits, "vitals": vitals, "labs": labs,
        "vaccinations": vaccinations, "certificates": certificates, "attachments": attachments,
        "library": lib,
    }
    out_obj["counts"] = {k: len(v) for k, v in out_obj.items() if isinstance(v, list)}
    out_obj["counts"].update({"lib_" + k: len(v) for k, v in lib.items()})
    raw = json.dumps(out_obj, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
    os.makedirs(os.path.dirname(os.path.abspath(out)), exist_ok=True)
    with gzip.open(out, "wb", compresslevel=9) as f:
        f.write(raw)
    print(json.dumps(out_obj["counts"], indent=1))
    print(f"raw {len(raw)/1e6:.1f} MB -> {out} {os.path.getsize(out)/1e6:.1f} MB")


if __name__ == "__main__":
    if len(sys.argv) != 4:
        sys.exit(__doc__)
    main(*sys.argv[1:])
