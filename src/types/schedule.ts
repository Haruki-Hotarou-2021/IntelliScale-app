export interface Shift {
  c: string;
  n: string;
  h?: string;
  w: number;
  mn?: number;
  col: string;
  x?: number;
}

export interface Hor {
  c: string;
  n: string;
  mn: number;
}

export interface Segment {
  a: number;
  b: number;
  w: number;
  o: number;
}

export interface CaixaConfig {
  on: number;
  tot: number;
  rap: string;
  pref: string;
  minr: number;
  norap?: number;
}

export interface Employee {
  id: number;
  name: string;
  fixed: number;
  hor?: string;
  cxf?: number | '';
  cxo?: string;
  cods?: string[];
}

export interface ExtraRules {
  dow: Record<number, number[]>;
  noSame: number[][];
}

export interface MonthData {
  seg: Segment[];
  min: number[];
  maxc: number;
  maxdom: number;
  pairs: boolean;
  rot?: boolean;
  ff?: number;
  cells: Record<number, string[]>;
  locks: Record<number, Record<number, string>>;
  cx?: Record<number, string[]>;
  cxl?: Record<number, Record<number, string>>;
  rtxt?: string;
  rh?: number;
  alk?: [number, number][];
  xr?: ExtraRules;
  rsum?: string[];
  base?: Record<number, string[]>;
  baseLabel?: string;
  closedDays?: number[];
}

export interface SundayRow {
  n: number | '';
  o: string;
  e: string;
  h: string;
}

export interface SundayBlock {
  rows: SundayRow[];
  ext?: SundayRow[];
}

export interface SundayConfig {
  sel: string | number;
  h730: string;
  rap: string;
  max: number;
  mode: string;
  b: Record<string, SundayBlock>;
}

export interface Scale {
  id: number;
  name: string;
  role?: string;
  reg?: { w: number; o: number };
  cxs: CaixaConfig;
  months: Record<string, MonthData>;
  hors: Hor[];
  emps: Employee[];
  shifts: Shift[];
}

export interface QuotaState {
  k: string;
  n: number;
  t?: number;
}

export interface AppState {
  nid: number;
  ym: string;
  seed1?: number;
  seen?: number;
  cur: number;
  nopt?: number;
  ttxt?: string;
  q?: QuotaState;
  aiC?: Record<string, unknown>;
  dom: SundayConfig;
  scales: Scale[];
}

export interface Candidate {
  rows: string[][];
  p: number;
  fa: number;
}

export type TabId = 'e' | 'f' | 'r' | 't' | 'x' | 'd';
