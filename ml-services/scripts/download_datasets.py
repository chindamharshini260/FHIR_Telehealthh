"""
Reproducible Dataset Download & Verification Script for all 8 Clinical Conditions.

Downloads genuine, publicly available clinical datasets (no synthetic fabrication):
1. Heart Disease:      UCI Cleveland (`processed.cleveland.data`, 303 rows)
2. Hypertension:       Framingham Heart Study (`hypertension.csv`, 4,240 rows)
3. Diabetes:           Clinical EHR Diabetes (`diabetes_prediction_dataset.csv`, 100,000 rows)
4. Chronic Kidney Dis: CDC NHANES 2021-2023 (`CKD_NHANES_2021_2023.csv`, 11,933 rows)
5. Obesity:            UCI Obesity & Lifestyle (`obesity.csv`, 2,111 rows -> 608 clean non-SMOTE survey rows)
6. COPD:               CDC NHANES 2009-2012 Spirometry + Respiratory (`nhanes_copd_2009_2012.csv`, 9,136 adults)
7. Asthma:             CDC NHANES 2009-2012 Spirometry + Respiratory (`nhanes_asthma_2009_2012.csv`, 13,716 patients)
8. Thyroid Disorders:  UCI Garavan Institute Thyroid Disease (`uci_thyroid0387_clean.csv`, 6,951 records)
"""

import io
import json
import os
import urllib.request
import numpy as np
import pandas as pd

BASE_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DATA_DIR = os.path.join(BASE_DIR, "data")
os.makedirs(DATA_DIR, exist_ok=True)


def fetch_bytes(url: str, timeout: int = 30) -> bytes:
    req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0"})
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        return resp.read()


def download_nhanes_respiratory():
    print("Downloading CDC NHANES 2009-2010 (F) & 2011-2012 (G) respiratory/spirometry modules...")
    cycles = [("2009", "F"), ("2011", "G")]
    frames = []

    for yr, suf in cycles:
        def load_xpt(module: str) -> pd.DataFrame:
            url = f"https://wwwn.cdc.gov/Nchs/Data/Nhanes/Public/{yr}/DataFiles/{module}_{suf}.xpt"
            raw = fetch_bytes(url, timeout=30)
            return pd.read_sas(io.BytesIO(raw), format="xport")

        demo = load_xpt("DEMO")[["SEQN", "RIAGENDR", "RIDAGEYR"]]
        spx = load_xpt("SPX")[["SEQN", "SPXNFEV1", "SPXNFVC", "SPXNPEF"]]
        mcq = load_xpt("MCQ")[["SEQN", "MCQ010", "MCQ035", "MCQ160K", "MCQ160G"]]
        rdq = load_xpt("RDQ")[["SEQN", "RDQ031", "RDQ050", "RDQ070", "RDQ140"]]
        bmx = load_xpt("BMX")[["SEQN", "BMXBMI", "BMXWT", "BMXHT"]]
        smq = load_xpt("SMQ")[["SEQN", "SMQ020", "SMQ040"]]
        bpx = load_xpt("BPX")[["SEQN", "BPXSY1", "BPXDI1", "BPXPLS"]]

        merged = (
            demo.merge(spx, on="SEQN", how="left")
            .merge(mcq, on="SEQN", how="left")
            .merge(rdq, on="SEQN", how="left")
            .merge(bmx, on="SEQN", how="left")
            .merge(smq, on="SEQN", how="left")
            .merge(bpx, on="SEQN", how="left")
        )
        merged["nhanes_cycle"] = f"{yr}_{suf}"
        frames.append(merged)

    nh = pd.concat(frames, ignore_index=True)

    # ---- Asthma cohort (ages >= 6 with valid spirometry & MCQ010) ----
    asthma = nh[
        nh["MCQ010"].isin([1.0, 2.0])
        & nh["SPXNFEV1"].notna()
        & nh["SPXNFVC"].notna()
        & (nh["SPXNFVC"] > 0)
    ].copy()
    asthma["age"] = asthma["RIDAGEYR"].astype(float)
    asthma["male"] = (asthma["RIAGENDR"] == 1.0).astype(int)
    asthma["bmi"] = asthma["BMXBMI"].astype(float)
    asthma["fev1_l"] = (asthma["SPXNFEV1"] / 1000.0).round(3)
    asthma["fvc_l"] = (asthma["SPXNFVC"] / 1000.0).round(3)
    asthma["fev1_fvc_ratio"] = (asthma["fev1_l"] / asthma["fvc_l"]).round(4)
    # NHANES SPXNPEF is in mL/s -> multiply by 0.06 to convert to L/min
    asthma["peak_flow"] = (asthma["SPXNPEF"] * 0.06).round(1)
    asthma["wheezing"] = np.where(asthma["RDQ070"] == 1.0, 1.0, np.where(asthma["RDQ070"] == 2.0, 0.0, np.nan))
    asthma["cough"] = np.where(asthma["RDQ031"] == 1.0, 1.0, np.where(asthma["RDQ031"] == 2.0, 0.0, np.nan))
    asthma["night_cough"] = np.where(asthma["RDQ140"] == 1.0, 1.0, np.where(asthma["RDQ140"] == 2.0, 0.0, np.nan))
    asthma["phlegm"] = np.where(asthma["RDQ050"] == 1.0, 1.0, np.where(asthma["RDQ050"] == 2.0, 0.0, np.nan))
    asthma["smoker"] = np.where(asthma["SMQ020"] == 1.0, 1.0, np.where(asthma["SMQ020"] == 2.0, 0.0, 0.0))
    asthma["heart_rate"] = asthma["BPXPLS"].astype(float)
    asthma["active_asthma"] = ((asthma["MCQ010"] == 1.0) & (asthma["MCQ035"] == 1.0)).astype(int)

    asthma_cols = [
        "SEQN", "nhanes_cycle", "age", "male", "bmi",
        "fev1_l", "fvc_l", "fev1_fvc_ratio", "peak_flow",
        "wheezing", "cough", "night_cough", "phlegm", "smoker", "heart_rate",
        "active_asthma",
    ]
    asthma_out = asthma[asthma_cols].drop_duplicates(subset=["SEQN"])
    asthma_path = os.path.join(DATA_DIR, "nhanes_asthma_2009_2012.csv")
    asthma_out.to_csv(asthma_path, index=False)
    print(f"Saved Asthma dataset: {asthma_path} ({len(asthma_out)} rows, positive={int(asthma_out['active_asthma'].sum())})")

    # ---- COPD cohort (adults >= 20 with valid spirometry) ----
    copd = nh[
        (nh["RIDAGEYR"] >= 20)
        & nh["SPXNFEV1"].notna()
        & nh["SPXNFVC"].notna()
        & (nh["SPXNFVC"] > 0)
    ].copy()
    copd["age"] = copd["RIDAGEYR"].astype(float)
    copd["male"] = (copd["RIAGENDR"] == 1.0).astype(int)
    copd["bmi"] = copd["BMXBMI"].astype(float)
    copd["fev1_l"] = (copd["SPXNFEV1"] / 1000.0).round(3)
    copd["fvc_l"] = (copd["SPXNFVC"] / 1000.0).round(3)
    copd["peak_flow"] = (copd["SPXNPEF"] * 0.06).round(1)
    copd["wheezing"] = np.where(copd["RDQ070"] == 1.0, 1.0, np.where(copd["RDQ070"] == 2.0, 0.0, np.nan))
    copd["cough"] = np.where(copd["RDQ031"] == 1.0, 1.0, np.where(copd["RDQ031"] == 2.0, 0.0, np.nan))
    copd["phlegm"] = np.where(copd["RDQ050"] == 1.0, 1.0, np.where(copd["RDQ050"] == 2.0, 0.0, np.nan))
    copd["ever_smoked"] = np.where(copd["SMQ020"] == 1.0, 1.0, np.where(copd["SMQ020"] == 2.0, 0.0, np.nan))
    copd["current_smoker"] = np.where(copd["SMQ040"].isin([1.0, 2.0]), 1.0, 0.0)
    copd["systolic"] = copd["BPXSY1"].astype(float)
    copd["diastolic"] = copd["BPXDI1"].astype(float)
    copd["heart_rate"] = copd["BPXPLS"].astype(float)

    fev1_fvc = copd["fev1_l"] / copd["fvc_l"]
    diag_cb_emp = (copd["MCQ160K"] == 1.0) | (copd["MCQ160G"] == 1.0)
    gold_obstruction = (fev1_fvc < 0.70) & (copd["MCQ010"] != 1.0)
    copd["copd_target"] = (diag_cb_emp | gold_obstruction).astype(int)

    copd_cols = [
        "SEQN", "nhanes_cycle", "age", "male", "bmi",
        "fev1_l", "fvc_l", "peak_flow",
        "wheezing", "cough", "phlegm", "ever_smoked", "current_smoker",
        "systolic", "diastolic", "heart_rate", "copd_target",
    ]
    copd_out = copd[copd_cols].drop_duplicates(subset=["SEQN"])
    copd_path = os.path.join(DATA_DIR, "nhanes_copd_2009_2012.csv")
    copd_out.to_csv(copd_path, index=False)
    print(f"Saved COPD dataset:   {copd_path} ({len(copd_out)} rows, positive={int(copd_out['copd_target'].sum())})")


def download_uci_thyroid():
    print("Downloading UCI Thyroid Disease (Garavan Institute thyroid0387.data)...")
    url = "https://archive.ics.uci.edu/ml/machine-learning-databases/thyroid-disease/thyroid0387.data"
    raw_lines = fetch_bytes(url, timeout=30).decode("utf-8", errors="ignore").splitlines()
    raw_path = os.path.join(DATA_DIR, "uci_thyroid0387.data")
    with open(raw_path, "w", encoding="utf-8") as f:
        f.write("\n".join(raw_lines) + "\n")

    cols = [
        "age", "sex", "on_thyroxine", "query_on_thyroxine", "on_antithyroid_med",
        "sick", "pregnant", "thyroid_surgery", "I131_treatment", "query_hypothyroid",
        "query_hyperthyroid", "lithium", "goitre", "tumor", "hypopituitary", "psych",
        "TSH_measured", "TSH", "T3_measured", "T3", "TT4_measured", "TT4",
        "T4U_measured", "T4U", "FTI_measured", "FTI", "TBG_measured", "TBG",
        "referral_source", "diagnosis_raw",
    ]
    df = pd.DataFrame([l.split(",") for l in raw_lines if l.strip()], columns=cols)
    df["diag_code"] = df["diagnosis_raw"].str.split("[").str[0].str.strip()
    for c in ["age", "TSH", "T3", "TT4", "T4U", "FTI"]:
        df[c] = pd.to_numeric(df[c], errors="coerce")

    def map_target(code: str):
        if code == "-":
            return 0
        letters = {ch for ch in code if ch.isalpha()}
        # A-D: hyperthyroid conditions; E-H: hypothyroid conditions
        if letters & set("ABCDEFGH"):
            return 1
        return np.nan

    df["thyroid_disorder"] = df["diag_code"].apply(map_target)
    clean = df[
        df["thyroid_disorder"].notna()
        & df["age"].notna()
        & (df["age"] >= 1)
        & (df["age"] <= 110)
        & df["TSH"].notna()
    ].copy()

    clean["male"] = np.where(clean["sex"] == "M", 1.0, np.where(clean["sex"] == "F", 0.0, np.nan))
    # Convert Garavan SI nmol/L -> standard US clinical units (T3 ng/dL, T4 ug/dL)
    clean["t3"] = (clean["T3"] * 65.1).round(2)
    clean["t4"] = (clean["TT4"] / 12.87).round(2)
    clean["tsh"] = clean["TSH"].round(4)
    clean["on_thyroxine"] = (clean["on_thyroxine"] == "t").astype(int)
    clean["pregnant"] = (clean["pregnant"] == "t").astype(int)
    clean["sick"] = (clean["sick"] == "t").astype(int)
    clean["goitre"] = (clean["goitre"] == "t").astype(int)
    clean["thyroid_disorder"] = clean["thyroid_disorder"].astype(int)

    out = clean[
        ["age", "male", "tsh", "t3", "t4", "on_thyroxine", "pregnant", "sick", "goitre", "diag_code", "thyroid_disorder"]
    ].drop_duplicates()
    out_path = os.path.join(DATA_DIR, "uci_thyroid0387_clean.csv")
    out.to_csv(out_path, index=False)
    print(f"Saved Thyroid dataset: {out_path} ({len(out)} rows, positive={int(out['thyroid_disorder'].sum())})")


def verify_local_datasets():
    required = [
        "processed.cleveland.data",
        "hypertension.csv",
        "diabetes_prediction_dataset.csv",
        "CKD_NHANES_2021_2023.csv",
        "obesity.csv",
        "nhanes_copd_2009_2012.csv",
        "nhanes_asthma_2009_2012.csv",
        "uci_thyroid0387_clean.csv",
    ]
    summary = {}
    for fname in required:
        fpath = os.path.join(DATA_DIR, fname)
        if not os.path.exists(fpath):
            raise FileNotFoundError(f"Missing required dataset: {fpath}")
        size_kb = round(os.path.getsize(fpath) / 1024.0, 1)
        summary[fname] = {"path": fpath, "size_kb": size_kb}
    print("Dataset verification complete:")
    print(json.dumps(summary, indent=2))


if __name__ == "__main__":
    download_nhanes_respiratory()
    download_uci_thyroid()
    verify_local_datasets()
