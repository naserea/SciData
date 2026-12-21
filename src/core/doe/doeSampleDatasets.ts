/**
 * Representative Analytical Chemistry, EME, and DOE Validation Datasets.
 * NOTE: These are NEVER preloaded into user project history on app startup.
 * They are used for automated unit tests and optional user-initiated DOE/EME trials.
 */

import { parseCsvBytesToTables } from '../ingest/csvParser';
import type { DataTableAsset } from '../types';

const enc = new TextEncoder();

/** 1. 2^3 Full Factorial EME Screening Design with 3 Centre Points (11 runs) */
export const EME_FACTORIAL_2_3_CSV = `Std_Order,Run_Order,Block,Point_Type,Applied_Voltage_V,Extraction_Time_min,Donor_pH,Extraction_Recovery_pct,Enrichment_Factor
1,4,1,Factorial,20,10,5.0,41.2,4.1
2,8,1,Factorial,60,10,5.0,63.8,6.4
3,1,1,Factorial,20,30,5.0,55.4,5.5
4,10,1,Factorial,60,30,5.0,79.1,7.9
5,2,1,Factorial,20,10,9.0,58.6,5.9
6,6,1,Factorial,60,10,9.0,82.4,8.2
7,9,1,Factorial,20,30,9.0,71.9,7.2
8,5,1,Factorial,60,30,9.0,94.6,9.5
9,3,1,Centre,40,20,7.0,74.5,7.4
10,7,1,Centre,40,20,7.0,73.1,7.3
11,11,1,Centre,40,20,7.0,75.2,7.5`;

/** 2. 3-Factor Central Composite Design (CCD, 20 runs, 6 centre points) — EME Multi-Response */
export const EME_CCD_20_CSV = `Std_Order,Run_Order,Block,Point_Type,Applied_Voltage_V,Extraction_Time_min,Donor_pH,Extraction_Recovery_pct,Enrichment_Factor,RSD_pct,Current_mA
1,12,1,Factorial,30,15,6.0,58.6,11.7,5.8,0.42
2,3,1,Factorial,60,15,6.0,73.1,14.6,4.9,0.95
3,17,1,Factorial,30,30,6.0,67.8,13.6,5.1,0.48
4,7,1,Factorial,60,30,6.0,77.9,15.6,4.7,1.08
5,14,1,Factorial,30,15,8.5,65.2,13.0,5.2,0.46
6,1,1,Factorial,60,15,8.5,80.4,16.1,4.1,1.02
7,19,1,Factorial,30,30,8.5,73.9,14.8,4.6,0.53
8,9,1,Factorial,60,30,8.5,84.1,16.8,4.3,1.18
9,5,1,Axial,19.77,22.5,7.25,58.9,11.8,7.1,0.29
10,16,1,Axial,70.23,22.5,7.25,79.6,15.9,6.4,1.52
11,2,1,Axial,45,9.89,7.25,68.4,13.7,5.9,0.61
12,11,1,Axial,45,35.11,7.25,81.9,16.4,5.3,0.89
13,8,1,Axial,45,22.5,5.15,69.5,13.9,6.0,0.64
14,20,1,Axial,45,22.5,9.35,80.2,16.0,5.2,0.78
15,4,1,Centre,45,22.5,7.25,92.4,18.5,2.9,0.72
16,6,1,Centre,45,22.5,7.25,91.2,18.2,3.1,0.74
17,10,1,Centre,45,22.5,7.25,93.1,18.6,2.8,0.71
18,13,1,Centre,45,22.5,7.25,91.8,18.4,3.0,0.73
19,15,1,Centre,45,22.5,7.25,92.8,18.6,2.7,0.72
20,18,1,Centre,45,22.5,7.25,90.9,18.2,3.2,0.75`;

/** 3. 3-Factor Box–Behnken Design (BBD, 15 runs, 3 centre points) — DES-Agarose Multi-Analyte EME */
export const EME_BBD_15_CSV = `Std_Order,Run_Order,Point_Type,Agarose_pct,DES_Conc_pct,Applied_Voltage_V,Recovery_Caffeine_pct,Recovery_Ibuprofen_pct,Selectivity_Ratio,Current_mA
1,6,Factorial,1.5,10,40,71.2,54.8,1.30,0.64
2,11,Factorial,3.5,10,40,62.4,66.2,0.94,0.41
3,2,Factorial,1.5,30,40,78.5,61.0,1.29,0.92
4,14,Factorial,3.5,30,40,68.1,76.8,0.89,0.58
5,9,Factorial,1.5,20,20,64.8,49.5,1.31,0.38
6,4,Factorial,3.5,20,20,58.0,59.4,0.98,0.24
7,13,Factorial,1.5,20,60,82.4,57.2,1.44,1.26
8,1,Factorial,3.5,20,60,72.6,79.8,0.91,0.84
9,7,Factorial,2.5,10,20,67.5,58.6,1.15,0.31
10,15,Factorial,2.5,30,20,74.2,65.4,1.13,0.49
11,3,Factorial,2.5,10,60,80.1,71.2,1.12,0.94
12,10,Factorial,2.5,30,60,88.6,81.5,1.09,1.35
13,5,Centre,2.5,20,40,91.4,85.2,1.07,0.68
14,8,Centre,2.5,20,40,90.2,86.1,1.05,0.66
15,12,Centre,2.5,20,40,92.1,84.4,1.09,0.69`;

/** 4. Multi-Formulation Membrane Comparison Dataset (Agarose vs Polymer-Modified vs DES-Modified) */
export const EME_MEMBRANE_COMPARE_CSV = `Membrane_Formulation,Applied_Voltage_V,Donor_pH,Acceptor_pH,Extraction_Time_min,Recovery_AnalyteA_pct,Recovery_AnalyteB_pct,Enrichment_Factor,RSD_pct,Acceptor_Volume_uL
Agarose_Plain,30,7.0,2.5,20,54.2,48.6,8.1,6.4,148
Agarose_Plain,45,7.0,2.5,20,62.8,55.1,9.4,5.9,144
Agarose_Plain,60,7.0,2.5,20,58.4,51.2,8.8,7.2,139
Agarose_Plain,45,8.5,2.5,20,66.1,57.4,9.9,5.5,146
Agarose_Polymer,30,7.0,2.5,20,71.5,64.2,12.4,4.2,151
Agarose_Polymer,45,7.0,2.5,20,84.6,76.8,15.1,3.4,150
Agarose_Polymer,60,7.0,2.5,20,81.2,74.0,14.5,4.1,147
Agarose_Polymer,45,8.5,2.5,20,88.9,79.5,16.2,3.1,149
Agarose_DES,30,7.0,2.5,20,78.4,73.1,14.8,3.6,152
Agarose_DES,45,7.0,2.5,20,94.2,89.4,18.9,2.4,150
Agarose_DES,60,7.0,2.5,20,91.0,86.8,18.1,3.0,148
Agarose_DES,45,8.5,2.5,20,96.1,91.2,19.4,2.2,150`;

/** 5. Analytical Calibration Curve Dataset (HPLC-UV, 7 levels × 2 replicates) */
export const ANALYTICAL_CALIBRATION_CSV = `Analyte_Conc_mg_L,Peak_Area_mAU_s,Matrix_Peak_Area_mAU_s,Replicate
0.5,14.8,13.9,1
0.5,15.6,14.6,2
2.0,52.4,49.8,1
2.0,54.1,51.2,2
5.0,128.6,122.4,1
5.0,131.2,124.9,2
10.0,254.0,241.5,1
10.0,259.4,246.8,2
25.0,632.5,601.2,1
25.0,641.8,609.4,2
50.0,1262.0,1198.5,1
50.0,1278.4,1215.2,2
100.0,2518.0,2392.0,1
100.0,2544.0,2416.5,2`;

export function loadValidationDataset(
  key: 'factorial' | 'ccd' | 'bbd' | 'membrane' | 'calibration'
): DataTableAsset {
  const map = {
    factorial: {
      csv: EME_FACTORIAL_2_3_CSV,
      file: 'eme_full_factorial_2x3.csv',
      name: '2³ Full Factorial EME Screening (11 runs)',
      desc: 'Validation test dataset: 2³ factorial + 3 centre points (Voltage, Time, Donor pH → Recovery%, EF).',
    },
    ccd: {
      csv: EME_CCD_20_CSV,
      file: 'eme_ccd_20runs.csv',
      name: '3-Factor CCD EME Multi-Response (20 runs)',
      desc: 'Validation test dataset: Rotatable CCD with 6 centre points (Voltage, Time, Donor pH → Recovery%, EF, RSD%, Current).',
    },
    bbd: {
      csv: EME_BBD_15_CSV,
      file: 'eme_bbd_15runs_multianalyte.csv',
      name: '3-Factor BBD DES-Agarose EME (15 runs)',
      desc: 'Validation test dataset: Box–Behnken design for multi-analyte extraction (Agarose%, DES%, Voltage → Caffeine%, Ibuprofen%, Selectivity).',
    },
    membrane: {
      csv: EME_MEMBRANE_COMPARE_CSV,
      file: 'eme_membrane_formulations.csv',
      name: 'EME Membrane Formulations (12 runs)',
      desc: 'Validation test dataset: Plain Agarose vs Polymer-Modified vs DES-Modified membranes across voltage & donor pH.',
    },
    calibration: {
      csv: ANALYTICAL_CALIBRATION_CSV,
      file: 'hplc_calibration_matrix.csv',
      name: 'Analytical Calibration & Matrix Effect (14 pts)',
      desc: 'Validation test dataset: 7-level duplicate calibration curve in neat solvent and spiked matrix (0.5–100 mg/L).',
    },
  };
  const info = map[key];
  const tables = parseCsvBytesToTables(enc.encode(info.csv), info.file, `val_${key}`);
  const t = tables[0];
  return {
    ...t,
    name: info.name,
    description: info.desc,
    provenance: 'simulated',
  };
}
