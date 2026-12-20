# CDR / IPDR Analyzer

![tests](https://img.shields.io/badge/tests-16%20passing-brightgreen)
![react](https://img.shields.io/badge/React-19-61dafb)
![typescript](https://img.shields.io/badge/TypeScript-strict-3178c6)
![vite](https://img.shields.io/badge/Vite-8-646cff)
![ai](https://img.shields.io/badge/AI-local%20Ollama-black)

A forensic tool for telecom records that runs in the browser. It reads **Call Detail Records (CDR)** and **IP Detail Records (IPDR)**, links them together and helps an investigator answer questions like *who is the leader, who met whom, which phone was swapped, and who moved their chats to WhatsApp, Telegram or a VPN*.

All data stays in the investigator's own browser (IndexedDB). Nothing is uploaded to a server. The AI part runs on the investigator's own PC through **Ollama**, so the records never leave the machine.

**Digital Forensics semester project, BS Cyber Security, Air University Islamabad (Fall 2026)**

| Member | Roll no. |
|---|---|
| Muhammad Talha | 241547 |
| Muhammad Saim Chaudhry | 241559 |
| Muhammad Ali | 241499 |

📄 **Full report:** [docs/CDR_IPDR_Analyzer_Report.pdf](docs/CDR_IPDR_Analyzer_Report.pdf)

---

## Contents

- [Why CDR and IPDR together](#why-cdr-and-ipdr-together)
- [Features](#features)
- [Screenshots](#screenshots)
- [Getting started](#getting-started)
- [Demo case: Operation NightVault](#demo-case-operation-nightvault)
- [Local AI setup (Ollama)](#local-ai-setup-ollama)
- [Testing](#testing)
- [Project structure](#project-structure)
- [How it works](#how-it-works)
- [Deploying on a web server](#deploying-on-a-web-server)
- [Limitations](#limitations)

---

## Why CDR and IPDR together

- A **CDR** shows calls and SMS: who called whom, when, for how long, from which tower and on which handset (IMEI). It goes blind when suspects hang up after a few seconds and continue on WhatsApp, Telegram, Signal or a VPN.
- An **IPDR** shows internet sessions: which IP, port and domain a subscriber used and how much data was sent. It shows the app and the VPN, but not the voice calls or the tower meetings.
- **Together** they show the full picture, for example a 15-second call followed by a WhatsApp session three minutes later, or two people at the same tower who never called each other.

## Features

The app has 14 pages in four groups.

| Group | Page | What it does |
|---|---|---|
| **Data & cases** | Import Data | Reads CSV, TSV, XLSX and XLS files in a background worker. Detects CDR or IPDR on its own and maps the columns. Presets for Standard CDR, **Jazz, Zong, Telenor, Ufone**, Standard IPDR, Wireshark CSV and Zeek conn.log, plus your own saved presets. |
| | Cases | Several investigations, each kept separately in the browser. |
| | Evidence Vault | SHA-256 hash of every imported file and a copy of the original. A hash-chained chain-of-custody log with a tamper test. Signed (HMAC-SHA256) audit checkpoints, duplicate removal, clock-skew check, an AES-256-GCM encrypted case export (`.cdrcase`) and a CASE/UCO JSON-LD export. |
| **CDR analysis** | Overview | Totals, top numbers, top pairs, PDF and Excel reports. |
| | Analytics | Calls vs SMS, 24-hour activity, daily timeline, operator share. |
| | Location Map | OpenStreetMap with clusters, markers, heatmap and route playback. Co-location (two numbers at the same place without calling each other), home/work tower guess, crime-scene tower dump, impossible-travel check. KML and GeoJSON export. |
| | Network Graph | Link graph with communities, betweenness centrality (finds the **hub** and the **bridge**), shortest path between two numbers, GraphML export for Gephi. |
| | Entity Matrix | Who-talks-to-whom heatmap and pair strength. |
| | Number Trace | Everything about one number: handsets (IMEI), towers, contacts, timeline, PDF export. |
| | Records Table | Search, filter, sort and export. Every row keeps an **evidence reference** (for example `CDR-F01/ROW-000017`) back to its line in the original file. |
| **IPDR & linking** | IPDR Analysis | Finds the app behind each session (WhatsApp, Telegram, Signal, IMO, Facebook, Instagram, TikTok, YouTube, Google, Apple, DNS, and VPN or Tor tunnels) by domain, port and **IP range (CIDR)**, even when the domain is empty. Separates voice/media sessions from text. Detects five anti-forensics techniques: channel switching, IMEI swap / shared handset, VPN use, burner phone and radio silence. |
| | Unified Timeline | Calls, SMS and internet sessions of one number in one timeline, and calls followed by a chat or VPN session within 10 minutes. |
| **Local AI** | AI Assistant | Chat with the case data in **English or Urdu**, explainable 0–100 risk score for each number, anomaly list with an AI explanation, auto case summary in English or Urdu inside the PDF report, and a built-in accuracy benchmark. Text from the records is cleaned of **prompt-injection** before it reaches the model. |
| | Settings | Ollama address, model and language. |

## Screenshots

All screenshots use the demo case in `demo-scenario/` (made-up data).

| Login | Import and column mapping |
|---|---|
| ![Login](docs/images/login.png) | ![Import](docs/images/import.png) |
| **Evidence Vault** | **Overview** |
| ![Evidence Vault](docs/images/evidence.png) | ![Overview](docs/images/overview.png) |
| **Network Graph** | **Number Trace** |
| ![Network Graph](docs/images/network.png) | ![Number Trace](docs/images/trace.png) |
| **IPDR Analysis** | **Unified Timeline** |
| ![IPDR Analysis](docs/images/ipdr.png) | ![Unified Timeline](docs/images/timeline.png) |
| **Explainable risk scores** | **Benchmark** |
| ![Risk scores](docs/images/ai_risk.png) | ![Benchmark](docs/images/ai_benchmark.png) |
| **Anomalies** | **Records with evidence references** |
| ![Anomalies](docs/images/ai_anomalies.png) | ![Records](docs/images/records.png) |

## Getting started

### Option 1: with Node.js (for development)

Needs [Node.js](https://nodejs.org) 20.19 or newer (22 recommended).

```bash
git clone https://github.com/talha-cybersec/CDR-IPDR-Analyzer.git
cd CDR-IPDR-Analyzer
npm install
npm run dev
```

Open the address it prints (usually http://localhost:5173).

### Option 2: on Windows without Node.js

A ready-built copy of the app is in `run-local/site`. It only needs Python 3.

1. Download the repository (green **Code** button → **Download ZIP**) and unzip it.
2. Double-click **`START-APP.bat`**. The app opens in your browser at http://localhost:5173.
3. Keep the black window open while you use the app. Close it to stop the app.

On Linux or macOS: `python3 run-local/serve.py`.

> After changing anything in `src/`, rebuild this copy with `npm run build:local`.

### First steps in the app

1. On the login page, type any name and passcode. The login only labels your name in the audit log; it is not real security (see [Limitations](#limitations)).
2. Go to **Import Data**, pick a file or click **+ Enhanced Sample CDR** / **+ Sample IPDR**, check the column mapping and click **Import**.
3. Open the other pages from the left menu.

## Demo case: Operation NightVault

`demo-scenario/` holds a complete made-up case for the viva: a cash-van heist planned in Lahore and finished in Islamabad, 10–13 June 2026.

- `operation-nightvault-cdr.csv`: 91 call and SMS records
- `operation-nightvault-ipdr.csv`: 32 internet sessions
- 13 subscribers: 5 suspects and 8 normal citizens
- `VIVA_DEMO_SCRIPT.md`: the full demo, page by page, with what each page should show

What the tool finds in it:

| Number | Role in the story | What the tool shows | Risk |
|---|---|---|---|
| +923008811001 | Mastermind | Two handsets, late-night bursts, GSM → WhatsApp/Telegram/OpenVPN, secret meeting with the insider | **95 Critical** |
| +923125544004 | Getaway driver | Uses the mastermind's second handset, 37 hours of radio silence | **60 High** |
| +923217722002 | Field coordinator | Network **hub** (highest betweenness), Signal and WireGuard VPN | **45 High** |
| +923339955005 | Lookout | Burner phone used for one evening, Tor sessions, a planted prompt-injection text | **45 High** |
| +923456633003 | Bank insider | Never calls the mastermind but meets him (178 m, 4 minutes apart), impossible travel Lahore → Islamabad in 11 minutes | **40 Medium** |
| 8 citizens | Background | Normal use | 0–20 |

These scores are checked by the automated tests.

## Local AI setup (Ollama)

The AI Assistant page needs Ollama on the same PC. Everything else works without it.

1. Install Ollama from https://ollama.com.
2. Download the model (good for English and Urdu, about 2 GB):
   ```bash
   ollama pull qwen2.5:3b
   ```
3. In the app, open **Settings**, click **Test Connection & Refresh Models**, choose the model and save.

When the app is opened from a website instead of `localhost`, the browser must be allowed to reach Ollama. In Windows PowerShell, then restart Ollama:

```powershell
[System.Environment]::SetEnvironmentVariable("OLLAMA_ORIGINS", "https://your-domain.example", "User")
```

Only short summaries of the case, never the raw files, are sent to the model, and the text is first cleaned of prompt-injection phrases. The AI page shows exactly what was sent.

## Testing

```bash
npm test
```

16 automated tests (Vitest) run the real analysis code on the demo case. They check:

- the demo files are detected as CDR and IPDR and all 91 + 32 rows are read
- Pakistani number formats (`+92…`, `92…`, `03…`) become one number
- the coordinator is found as the network hub, and the shortest path from the mastermind to the insider goes through him
- the meeting between the mastermind and the insider is found
- Telegram is recognised from its IP range without a domain
- all five anti-forensics techniques are reported
- the five suspects get the risk scores in the table above, and every citizen stays at 20 or below
- prompt-injection text is removed before it reaches the model
- the built-in benchmark passes all 13 checks
- SHA-256 hashing, the encrypted case vault (wrong password fails) and the signed audit checkpoint (a changed log fails)

`npm run build` also runs the TypeScript compiler in strict mode. All 14 pages were opened in a browser with the demo case loaded, with no errors.

The in-app benchmark (**AI Assistant → Evaluation & Benchmark**) builds its own test case with 7 planted attacks and 6 look-alike normal cases. It scores 100% on this data, but the data was written by us, so it shows that the rules work as designed, not how they perform on real telecom records.

## Project structure

```
CDR-IPDR-Analyzer/
├── src/
│   ├── pages/                 # The 14 pages (Import, Evidence, Overview, Map, Network, IPDR, AI ...)
│   ├── lib/                   # Analysis code, no user interface
│   │   ├── columnPresets.ts       # File type detection, Jazz/Zong/Telenor/Ufone column presets
│   │   ├── recordMapper.ts        # Turns raw rows into CDR / IPDR records with evidence references
│   │   ├── normalizers.ts         # Phone numbers, dates, durations
│   │   ├── cdrAnalytics.ts        # Totals, pairs, number trace
│   │   ├── graphAnalytics.ts      # Communities, betweenness, shortest path
│   │   ├── geoForensics.ts        # Co-location, home/work, routes, impossible travel
│   │   ├── appSignatures.ts       # App detection by domain, port and CIDR
│   │   ├── ipdrAnalytics.ts       # IPDR stats, unified timeline, call-to-chat links
│   │   ├── antiForensics.ts       # Channel switching, IMEI swap, VPN, burner, radio silence
│   │   ├── anomalyDetector.ts     # Anomaly rules and the local query engine for the chat
│   │   ├── riskScoring.ts         # Explainable 0-100 risk score
│   │   ├── promptSanitizer.ts     # Removes prompt-injection text
│   │   ├── ollamaClient.ts        # Talks to local Ollama
│   │   ├── forensicCrypto.ts      # SHA-256, AES-256-GCM vault, HMAC checkpoints
│   │   ├── forensicIntegrity.ts   # Duplicates, clock skew, missing fields
│   │   ├── forensicBenchmark.ts   # Built-in 13-check benchmark
│   │   ├── dfirInteroperability.ts# KML, GeoJSON, GraphML, CASE/UCO JSON-LD
│   │   └── exporters.ts           # PDF and Excel reports
│   ├── db/database.ts         # IndexedDB tables (Dexie)
│   ├── workers/               # File parsing in the background
│   └── context/               # Login, active case, theme
├── public/samples/            # Small sample CDR and IPDR files
├── demo-scenario/             # Operation NightVault case and the viva demo script
├── tests/                     # Automated tests
├── run-local/                 # Ready-built app + Python server (no Node.js needed)
├── START-APP.bat              # Windows launcher for run-local
├── docs/                      # Report (PDF and Word) and screenshots
└── package.json
```

## How it works

```
CSV / XLSX file
   │  parsed in a web worker, SHA-256 hashed, original kept
   ▼
Column mapping (auto-detect + operator presets)
   │  phone numbers, times and durations normalised, each row tagged CDR-F01/ROW-000017
   ▼
IndexedDB (per case) ──► chain-of-custody log (hash chain)
   │
   ├─► CDR analysis: stats, graph, map, trace
   ├─► IPDR analysis: app detection, traffic profile, anti-forensics
   └─► Linking: unified timeline, call → chat/VPN within 10 minutes
          │
          ▼
   Risk scores and anomalies (rules, each with its evidence rows)
          │
          ▼
   Local AI (Ollama): only a cleaned summary is sent; answers in English or Urdu
          │
          ▼
   Reports: PDF, Excel, KML, GeoJSON, GraphML, CASE/UCO, encrypted .cdrcase
```

The findings come from rules, not from the AI. The AI only explains and summarises them, so every alert can be traced back to the exact rows in the original file.

## Deploying on a web server

```bash
npm run build
```

Upload the contents of `dist/` to the web server (for example `public_html` on cPanel). `public/.htaccess` is copied into the build and makes page links work on Apache. Protect the site with the server's own password protection; when you edit `.htaccess`, keep that section at the bottom.

## Limitations

- **The login is only a label.** Real access control must come from the web server.
- **Demo data only.** The demo case and the benchmark were written by us. The tool has not been tested on real operator records, whose columns and quality vary.
- **Rules, not proof.** A high risk score or an alert is a lead for the investigator to check, not evidence of a crime.
- **Map tiles need internet.** The map loads OpenStreetMap tiles online; everything else works offline.
- **Browser storage.** IndexedDB has size limits and can be cleared by the browser, so export the encrypted case vault to keep a case.
- **One investigator per browser.** There is no shared server, so cases are not shared between investigators unless exported.
