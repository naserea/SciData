# VeriStat Lab

AI-powered scientific data analysis, statistical reproduction, Analytical Chemistry / EME optimisation, DOE / Response Surface Methodology (RSM), and publication-grade visualisation platform.

## Desktop downloads

Pre-built installers for Windows and macOS are published on the [GitHub Releases page](https://github.com/naserea/SciData/releases/latest).

- **Windows 10/11 (64-bit):** download the `.exe` installer.
- **macOS Apple Silicon (M1/M2/M3/M4):** download the `arm64.dmg` installer.
- **macOS Intel:** download the `x64.dmg` installer.

See [DESKTOP_BUILD.md](DESKTOP_BUILD.md) for build details, platform support, signing status, and verification notes.

## Licence and commercial use

The original VeriStat Lab software in this repository is made publicly available under the **PolyForm Noncommercial License 1.0.0**. The source code can be viewed, and the software can be used, modified, and redistributed only for purposes permitted by that licence. **Commercial use is not granted by this public repository.** Commercial use, resale, commercial deployment, or offering the software as part of a paid product or service requires a separate written commercial licence from the copyright holder.

The PolyForm Noncommercial licence expressly permits qualifying noncommercial uses, including use by educational institutions and public research organisations, subject to its full terms. It is a source-available, noncommercial licence and **is not an OSI-approved Open Source licence**, because it restricts commercial use.

For commercial licensing enquiries, contact the repository owner through the [GitHub profile](https://github.com/naserea).

The licence applies only to software and other material for which the VeriStat Lab copyright holder has the rights to grant it. Third-party dependencies, fonts, icons, datasets, and other separately credited assets remain subject to their own licences and terms. Product names and trademarks are not licensed by this notice.

This licence applies to the project-owned software in the current default branch and to releases from **v1.0.2 onwards**, unless a file or release contains an explicit, different licensing notice. Earlier tags and release binaries were published before this licence was added and are not covered by this grant unless separately stated.

## Prerequisites

- **Node.js** `>= 22.12.0` (Node 22 LTS recommended — includes native TypeScript support for `npm start`)
- **npm** `>= 10` (bundled with Node 22)
- Optional: a Google Gemini API key (`GEMINI_API_KEY`) for AI-assisted full-section paper analysis (`/api/analyze-paper`) and published table/figure reconstruction (`/api/reconstruct-paper`). All local statistical, DOE/RSM, EME, calibration, digitiser, CSV/Excel/ODS parsing, and export workflows run offline without an API key.

## Local Setup & Run (macOS / Linux / Windows)

1. **Install dependencies:**
   ```bash
   npm install
   ```

2. **Configure environment variables (optional, only required for AI paper endpoints):**
   ```bash
   cp .env.example .env
   ```
   Edit `.env` and set `GEMINI_API_KEY` to your Gemini API key. Never commit `.env`.

3. **Start the development server (port 3000):**
   ```bash
   npm run dev
   ```
   Open `http://localhost:3000` in your browser.

## Production Build & Launch

```bash
npm run build
npm start
```

> **Note:** On macOS/Linux, `npm start` sets `NODE_ENV=production` and serves the compiled `dist/` bundle via `node server.ts` on `http://localhost:3000` (override the port with `PORT=8080 npm start`). On Windows PowerShell, run `$env:NODE_ENV="production"; node server.ts`.

## Verification Commands

```bash
npm run lint   # TypeScript type-check (tsc --noEmit)
npm test       # Run all unit tests (stats, advanced, DOE/RSM, XLSX/ODS & storage migration)
npm run build  # Production Vite bundle
```

## Supported File Formats

- **Import:** `.pdf` (research articles), `.xlsx` (Excel OOXML), `.ods` (OpenDocument Spreadsheet), `.csv` / `.tsv` (UTF-8, UTF-16, Windows-1252 auto-detected), `.png` / `.jpg` / `.webp` (Figure Digitiser).
  - *Note on legacy `.xls`:* Binary Excel 97–2003 (`.xls`) files are intentionally rejected after replacing `xlsx@0.18.5` (SheetJS) to eliminate its high-severity advisories (`GHSA-4r6h-8v6p-xvw6`, `GHSA-5pgg-2g8v-p4x9`). Re-save legacy `.xls` files as `.xlsx` or `.csv` in Excel, LibreOffice Calc, or Apple Numbers.
- **Export:** Individual `.svg`, 300/600 DPI `.png`, `.pdf`, `.csv`, `.tex` (LaTeX `booktabs`), `.md`, multi-sheet `.xlsx`, Audit `.pdf`, `.json`, plus bulk `Download All Figures (.zip)`, `Download All Tables (.zip)`, and `Complete Scientific Report (.pdf)`.
