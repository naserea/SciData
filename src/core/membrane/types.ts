/**
 * Domain types for the VeriStat Lab Advanced Membrane Library and
 * Electromembrane Extraction (EME) Membrane Optimisation Engine.
 *
 * Strictly separates:
 *  1. Molar ratio of DES constituents (dimensionless stoichiometric ratio)
 *  2. DES concentration in the membrane (separate from its internal molar ratio)
 *  3. Base gel / polymer matrix percentage
 *  4. Total membrane concentration or percentage
 *  5. Individual additive concentrations / percentages
 */

export type MembraneFamilyKind =
  | 'gel_ag'
  | 'gel_ag_st'
  | 'gel_ag_pa'
  | 'des_modified'
  | 'polymer_modified'
  | string;

export interface CustomMembraneFamily {
  id: string;
  label: string;
  labelFa?: string;
  color: string;
  description?: string;
  isPredefined?: boolean;
}

export type MembraneConstituentRole =
  | 'base_matrix'
  | 'co_polymer'
  | 'additive'
  | 'surfactant'
  | 'hba'
  | 'hbd'
  | 'des_component'
  | 'other';

export interface MembraneConstituent {
  id: string;
  /** Exact chemical symbol/abbreviation or name — never expanded without user confirmation */
  name: string;
  role: MembraneConstituentRole;
  /** Individual additive / constituent concentration value (optional if not yet recorded) */
  concentration?: number | null;
  concentrationUnit?: string; // e.g., '% w/v', '% w/w', 'mg/mL', 'mM', 'µL'
  /** Individual component percentage in membrane formulation (distinct from DES molar ratio) */
  percentage?: number | null;
  percentageBasis?: '% w/w' | '% w/v' | '% v/v' | 'wt fraction';
  notes?: string;
}

export interface DesConstituentEntry {
  id: string;
  name: string;
  role: 'HBA' | 'HBD' | 'Additional';
  /** Stoichiometric molar ratio part — null when intentionally unspecified / user-configurable */
  molarPart: number | null;
}

export interface DesFormulationSpec {
  desCode: string; // e.g., 'DES1', 'DES3', user-defined
  constituents: DesConstituentEntry[];
  /** True ONLY when the user or predefined experimental record specifies all molar parts */
  molarRatioConfigured: boolean;
  /** Human note when molar ratio must not be assumed (e.g., DES3) */
  molarRatioNote?: string;
  /** Preparation temperature / stirring / heating conditions */
  preparationConditions?: string;
  /** Concentration of the DES added into the membrane casting solution / final membrane */
  desConcentration?: number | null;
  desConcentrationUnit?: string; // '% w/v', '% w/w', '% v/v', 'mg/mL', 'mM'
  /** Percentage of DES in the final membrane (if tracked separately from casting concentration) */
  desPercentageInMembrane?: number | null;
}

export interface CompositionConstraintSpec {
  enabled: boolean;
  targetTotal: number; // e.g., 100 for %, 1 for fraction
  unit: '% w/w' | '% w/v' | '% v/v' | 'fraction';
  tolerance: number;
  note?: string;
}

export interface MembraneFormulation {
  id: string; // e.g., 'M01'..'M12', 'DES1', 'DES3', 'M_USER_...'
  /** Exact formulation label (preserved verbatim for M01–M12 and DES systems) */
  name: string;
  family: MembraneFamilyKind;
  isPredefined: boolean;
  isDesSystem: boolean;
  /** Base gel / polymer matrix code (e.g., 'AG', 'AG/ST', 'AG/PA') */
  baseMatrix: string;
  /** Explicit percentage of base gel / polymer matrix (distinct from total membrane %) */
  baseMatrixPercentage?: number | null;
  baseMatrixUnit?: string;
  /** Individual chemical constituents, additive concentrations & percentages */
  constituents: MembraneConstituent[];
  /** Optional DES-specific stoichiometric specification (for DES1, DES3, and custom DES) */
  desSpec?: DesFormulationSpec;
  /** Total membrane concentration or percentage (distinct from base gel % and DES molar ratio) */
  totalMembraneConcentration?: number | null;
  totalMembraneUnit?: string; // '% w/v', '% w/w', 'mg/mL'
  preparationMethod: string;
  preparationDate: string; // ISO date string or ''
  notes: string;
  associatedAnalyte: string;
  associatedDatasetId?: string;
  associatedDatasetName?: string;
  /** Optional user-defined composition sum constraint (only enforced when enabled!) */
  compositionConstraint?: CompositionConstraintSpec;
  /** Persistent publication colour across comparative charts */
  color: string;
  /** True when abbreviations are preserved verbatim without assumed expansion */
  abbreviationsUnexpanded?: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface MembraneLibraryStore {
  version: number;
  formulations: MembraneFormulation[];
  families: CustomMembraneFamily[];
}

export interface MembraneColumnMapping {
  tableId?: string;
  membraneCol?: string;
  membraneConcCol?: string;
  membraneConcUnit?: string;
  desConcCol?: string;
  desConcUnit?: string;
  desTypeCol?: string;
  componentCols?: string[];
  replicateCol?: string;
  analyteCol?: string;
  batchCol?: string;
  recoveryCol?: string;
  efficiencyCol?: string;
  efCol?: string;
  signalCol?: string;
  cInitialCol?: string;
  cAcceptorCol?: string;
  vDonorCol?: string;
  vAcceptorCol?: string;
  extractedAmountCol?: string;
  rsdCol?: string;
  // EME process variable mappings for integrated optimisation
  donorPhCol?: string;
  acceptorPhCol?: string;
  voltageCol?: string;
  timeCol?: string;
}

export interface RankingCriterionConfig {
  id: string;
  column: string;
  label: string;
  metric: 'mean' | 'rsd' | 'sd' | 'median';
  goal: 'maximize' | 'minimize' | 'target';
  target?: number;
  lower?: number; // auto from observed range if undefined
  upper?: number;
  weight: number; // 0..5 relative importance
  enabled: boolean;
}

export interface SavedValidationRecord {
  validatedMembraneId?: string;
  validatedMembraneName?: string;
  experimentDate?: string;
  conditionsNote?: string;
  observedRecovery?: number | null;
  observedRecoverySd?: number | null;
  observedEf?: number | null;
  observedRsd?: number | null;
  replicateN?: number | null;
  notes?: string;
}

export interface MembraneWorkspaceState {
  selectedMembraneId?: string;
  selectedTotalPct?: number | null;
  selectedTotalPctUnit?: string;
  selectedDesId?: string;
  selectedDesConc?: number | null;
  selectedDesConcUnit?: string;
  columnMapping: MembraneColumnMapping;
  rankingCriteria?: RankingCriterionConfig[];
  completedWorkflowSteps?: string[];
  validationRecord?: SavedValidationRecord;
  /** User-configurable notes captured for the final membrane report */
  reportNotes?: string;
}

export type MembraneSubSection =
  | 'library'
  | 'screening'
  | 'composition'
  | 'total_pct'
  | 'des_opt'
  | 'ranking'
  | 'calculator'
  | 'integrated'
  | 'report';

export type MultiplicityCorrection = 'bonferroni' | 'holm' | 'bh' | 'none';
