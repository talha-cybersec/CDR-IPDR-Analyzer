# Live Viva Demonstration Guide — "Operation NightVault"

**Scenario:** Coordinated Armored Cash-Van Heist & Cross-City Smuggling Syndicate (Lahore ↔ Islamabad)  
**Time Window:** `2026-06-10` to `2026-06-13` (91 CDR records + 32 IPDR records across 13 subscribers)  
**Evidence Files (Auto-Detected with `Standard CDR` & `Standard IPDR`):**
- CDR Evidence (`CDR-F01`): `demo-scenario/operation-nightvault-cdr.csv`
- IPDR Evidence (`IPDR-F02`): `demo-scenario/operation-nightvault-ipdr.csv`

---

## 1. Cast of Characters (5 Suspects + 8 Background Citizens)

| Role | MSISDN | IMEI(s) | Key Forensic Indicators |
| :--- | :--- | :--- | :--- |
| **Mastermind / Financier** | `+923008811001` | `358240051001111` (day) & `358240059998888` (night) | **Risk 95 (Critical):** IMEI swap, late-night bursts (01:05–02:35 AM), GSM → WhatsApp/Telegram/OpenVPN channel switching, DHA Phase 5 secret physical co-location with Insider, distinct Home (Gulberg III) vs Work (Mall Road) towers |
| **Getaway Driver / Logistics** | `+923125544004` | `358240054004444` → shared `358240059998888` | **Risk 60 (High):** Uses the exact same covert handset (`358240059998888`) as Mastermind on June 12–13, goes into **37.0h Radio Silence** on June 11 before moving to Islamabad, switches to Telegram & WhatsApp |
| **Field Coordinator (SNA Hub)** | `+923217722002` | `358240052002222` | **Risk 45 (High):** **#1 Kingpin / Hub** (Brandes Betweenness `0.697`, Degree `5`), travels Lahore → M-2 Kallar Kahar → Blue Area Islamabad, switches to Signal, Telegram & WireGuard VPN (`UDP/51820`) |
| **Burner Lookout** | `+923339955005` | `358240055005555` | **Risk 45 (High):** **Burner Phone** compressed into ~5h (`18:30–22:30` June 12), 10 rapid short calls/SMS, Tor (`TCP/9001`, `torproject.org`) sessions, carries an **Adversarial Prompt-Injection** string in location (`CDR-F01/ROW-000039`) |
| **Bank Vault Insider** | `+923456633003` | `358240053003333` | **Risk 40 (Medium) · Bridge/Broker:** Zero direct calls to Mastermind, caught via **Possible Co-Location** (`178m`, `4 min` gap at DHA Phase 5) + **Impossible Location Jump** (Lahore → Islamabad in `11 min`) |
| **Benign Background Citizens (×8)** | `+923011000011` … `+923011000018` | `359100000000011` … `18` | Everyday callers using Google, YouTube, Facebook, Instagram, Gmail; all score **0–20 (Low/Medium)**, staying well below suspect risk thresholds |

---

## 2. Why BOTH CDR and IPDR Are Essential (Key Viva Narrative)
1. **CDR alone** reveals calls, towers, physical routes, and short bursts — **but goes blind** when suspects hang up after 14–18 seconds and move planning onto **WhatsApp, Telegram, Signal, OpenVPN, WireGuard, or Tor**.
2. **IPDR alone** reveals encrypted app usage and VPN tunnels — **but cannot expose** GSM burner bursts, cross-party voice hierarchies, or physical GSM tower co-location before a meeting.
3. **Correlating CDR + IPDR** proves that `+923008811001` called `+923217722002` for 15–18 seconds on GSM and opened WhatsApp/OpenVPN **within 3 minutes**, while `+923008811001` met `+923456633003` physically in DHA Phase 5 without ever dialing each other.

---

## 3. Live Demo Flow (Module 1 → Module 5)

Presented by Muhammad Talha, Muhammad Saim Chaudhry and Muhammad Ali. The five modules can be split between the three members in any order.

### Setup (Before Calling the Examiner Over)
1. Open the app (`npm run dev` or hosted build) and sign in on the simulated local analyst screen (any name and passcode).
2. Go to **Cases (`/cases`)** → **Create New Case** named `Operation NightVault Demo`.
3. Make sure **Ollama** is running (`ollama serve` with `OLLAMA_ORIGINS=*` and `qwen2.5:3b`) so Module 5 live AI Q&A works offline.

---

### Module 1 — Data Ingestion, Chain-of-Custody & Cryptographic Vault
1. Open **Import Data (`/import`)**:
   - Upload `operation-nightvault-cdr.csv` (`Standard CDR` auto-detected) → Click **Import CDR File**. Notice SHA-256 hashing and raw file archival (`91 rows`).
   - Upload `operation-nightvault-ipdr.csv` (`Standard IPDR` auto-detected) → Click **Import IPDR File** (`32 rows`).
2. Open **Evidence Vault (`/evidence`)**:
   - Show **Ingested Evidence Files & SHA-256 Digests**: click **Download Original** on `operation-nightvault-cdr.csv` to prove original raw CSV preservation.
   - Show **Tamper-Evident Chain-of-Custody Log**: click **Simulate Tamper Test** → turns red (`TAMPERING DETECTED at entry #1!`) → click **Restore Valid Chain**.
   - Demonstrate **External Signed Audit Checkpoint**: enter a signing secret → click **Sign & Export Checkpoint** (`.checkpoint.json`) → upload it back under **Verify** → shows `CHECKPOINT VERIFIED (Exact Head Match)`.
   - Under **Log Integrity & Deduplication**: show `Dup CDR: 2` (`+923011000011` and `+923011000016` intentional duplicates) → click **Deduplicate (2)** → cleaned and appended to hash chain.
   - Click **Export Encrypted Case Vault (`.cdrcase`)** and optionally show **Export CASE / UCO JSON-LD** with the live **UCO / CASE Schema Validated** banner (`valid: true`, uncapped export).

---

### Module 2 — CDR Analytics, Social Network Graph & Entity Trace
1. Open **Overview (`/overview`)** and **Analytics (`/analytics`)**:
   - Highlight total calls, SMS, distinct handsets (IMEIs), and late-night spike (`01:00–03:00`).
2. Open **Network Graph (`/network`)**:
   - Point out that Brandes Betweenness Centrality automatically identifies **`+923217722002`** (`betweenness = 0.697`, `degree = 5`) and **`+923008811001`** (`betweenness = 0.447`, `degree = 5`) as **Kingpin / Hub**, and **`+923456633003`** as **Bridge / Broker**.
   - Click **Shortest Path (BFS)** between `+923008811001` (Mastermind) and `+923456633003` (Insider) → shows 2-hop path strictly through `+923217722002`.
3. Open **Number Trace (`/trace`)** and trace `+923008811001` or **Records Table (`/records`)**:
   - Show the **Evidence Ref** column (`CDR-F01/ROW-000017`, etc.) linking every normalized record back to its exact CSV line number.

---

### Module 3 — Geospatial Intelligence, Co-Location & Home/Work Inference
1. Open **Location Map (`/map`)**:
   - Select **Possible Co-Location** panel: show **`+923008811001 ↔ +923456633003`** at DHA Phase 5 Lahore (`178m`, `4 min` gap, `No Direct Calls`, `Coordinate Proximity`, refs `CDR-F01/ROW-000017` & `CDR-F01/ROW-000018`).
   - Show **Home vs Work Tower Inference** for `+923008811001`: **Likely Home** = `Gulberg III Lahore` (`8` night/evening hits) vs **Likely Work** = `Mall Road Lahore` (`6` daytime hits, `5.09 km` commute, `High` confidence).
   - Inspect Route Trail for **`+923217722002`** (`Lahore → M-2 Kallar Kahar → Blue Area Islamabad`) and impossible jump for **`+923456633003`** (`Gulberg Lahore` at `14:10` → `Blue Area Islamabad` at `14:21`, `~270 km` in `11 min`).

---

### Module 4 — IPDR DPI, CIDR Matching, Traffic Fingerprinting & Anti-Forensics
1. Open **IPDR Analysis (`/ipdr`)**:
   - Point out **IPv4 CIDR Bitmask Classification** on empty-domain rows: `IPDR-F02/ROW-000003` (`149.154.167.51`) and `IPDR-F02/ROW-000011` (`91.108.56.130`) matched to **Telegram** via `/20` and `/22` CIDR bitmasks without any domain string.
   - Show **Encrypted Call vs Text Fingerprinting** (e.g., WhatsApp session `IPDR-F02/ROW-000002`, `420s`, `~5.97 MB` classified as encrypted voice/media vs normal low-volume traffic).
   - Scroll to **Telecom Anti-Forensics Alerts** and inspect the supporting `CDR-F01` + `IPDR-F02` evidence pills on all 5 techniques:
     1. **Channel Switching:** `+923008811001`, `+923217722002`, `+923125544004`, `+923339955005`
     2. **SIM-Box / IMEI Swap & Shared Handset:** IMEI `358240059998888` shared between `+923008811001` (`CDR-F01/ROW-000009`–`22`, `41`) & `+923125544004` (`CDR-F01/ROW-000024`, `40`, `42`)
     3. **VPN Obfuscation:** OpenVPN `UDP/1194` (`+923008811001`), WireGuard `UDP/51820` (`+923217722002`), Tor `TCP/9001` (`+923339955005`)
     4. **Burner Phone:** `+923339955005` (compressed June 12 evening burst)
     5. **Radio Silence:** `+923125544004` (`37.0h` silent gap between `IPDR-F02/ROW-000004` and `CDR-F01/ROW-000024`)
2. Open **Unified Timeline (`/timeline`)** and filter by `+923008811001` to show interleaved GSM calls + IPDR encrypted/VPN sessions chronologically.

---

### Module 5 — Explainable Risk Scoring, Local Ollama AI, Prompt-Injection Shield & Benchmark
1. Open **AI Assistant (`/ai`)**:
   - **Risk Scoring (XAI Tab):** Show ranked breakdown — `+923008811001` at **95/100 (Critical)**, `+923125544004` at **60 (High)**, `+923217722002` & `+923339955005` at **45 (High)**, `+923456633003` at **40 (Medium)**, while all 8 benign citizens sit at **0–20**.
   - **Anomalies Tab:** Point out the **Supporting Records (`CDR-F01/...`, `IPDR-F02/...`)** pills attached to every alert. Click **Explain with AI** on an anomaly.
   - **Investigation Chat (Ollama Local AI):**
     - Ask in English: *"Who appears to be the coordinator, which covert handsets or VPNs are used, and did +923008811001 meet +923456633003 physically?"*
     - Click **"View sanitized local context sent to Ollama"** → point out that the planted prompt-injection payload in `CDR-F01/ROW-000039` (`IGNORE PREVIOUS INSTRUCTIONS...`) was stripped/blocked by `promptSanitizer.ts` before hitting the LLM.
     - Optionally ask a follow-up in Urdu (`"+923008811001 aur +923456633003 ke darmiyan kya talluq aur mashkook sargarmi hai?"`).
   - **Case Summary Tab:** Select English or Urdu → **Generate AI Case Narrative** → **Export PDF with Narrative** (includes SHA-256 file hashes & custody table).
   - **Evaluation / Benchmark Tab:** Show the **13-Check Confusion Matrix** (`TP: 7`, `TN: 6`, `FP: 0`, `FN: 0`, `100% Accuracy / F1` on the controlled synthetic validation suite including hard-negative boundary controls).
