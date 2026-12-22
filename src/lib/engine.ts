import type {
  AppState,
  Candidate,
  Employee,
  MonthData,
  QuotaState,
  Scale,
  Segment,
  Shift,
} from '../types/schedule';
import { DW, mkScale, SEED } from './presets';
import type { PreparedAttachments } from './fileReader';

export const nowK = () => new Date().toISOString().slice(0, 7);

export const ymv = (ym: string): [number, number] => {
  const parts = ym.split('-').map(Number);
  return [parts[0] || new Date().getFullYear(), parts[1] || 1];
};

export const dim = (ym: string) => {
  const [y, m] = ymv(ym);
  return new Date(y, m, 0).getDate();
};

export const dowOf = (ym: string, d: number) => {
  const [y, m] = ymv(ym);
  return new Date(y, m - 1, d).getDay();
};

export const pad = (n: number | string) => String(n).padStart(2, '0');

export const rng = (s?: string): number[] => {
  const o: number[] = [];
  (s || '').split(/[,;\s]+/).forEach((p) => {
    const q = p.match(/^(\d+)(?:-(\d+))?$/);
    if (q) {
      for (let i = +q[1]; i <= +(q[2] || q[1]); i++) o.push(i);
    }
  });
  return o;
};

export function createInitialState(): AppState {
  const state: AppState = {
    nid: 7,
    ym: nowK(),
    seed1: 1,
    seen: 0,
    cur: 0,
    dom: {
      sel: '',
      h730: '2,4,5,7,11,15,20,25,28,30,31',
      rap: '1-6,27-30',
      max: 1,
      mode: 'rod',
      b: {},
    },
    scales: [],
  };
  seedAdd(state);
  return state;
}

export function seedAdd(state: AppState): void {
  SEED.forEach((x) => {
    if (!state.scales.some((s) => s.name === x[0])) {
      state.scales.push(mkScale(x[1], x[0], x[2], x[3], state));
    }
  });
}

export function normalizeScale(scale: Scale): Scale {
  scale.hors = scale.hors || [];
  scale.cxs = scale.cxs || { on: 0, tot: 31, rap: '', pref: '', minr: 0 };
  scale.months = scale.months || {};
  scale.emps = scale.emps || [];
  scale.shifts = scale.shifts || [];
  return scale;
}

export function getMonthData(scale: Scale, ym: string): MonthData {
  normalizeScale(scale);
  if (!scale.months[ym]) {
    const ks = Object.keys(scale.months)
      .filter((x) => x < ym)
      .sort();
    const p = ks.length ? scale.months[ks[ks.length - 1]] : null;
    const g = p ? p.seg[p.seg.length - 1] : scale.reg || { w: 6, o: 1 };
    scale.months[ym] = {
      seg: [{ a: 1, b: dim(ym), w: g.w, o: g.o }],
      min: p ? p.min.slice() : [1, 2, 2, 2, 2, 2, 2],
      maxc: p ? p.maxc : 0,
      maxdom: p ? p.maxdom : 0,
      pairs: p ? p.pairs : true,
      rot: p ? p.rot : undefined,
      ff: p ? p.ff : 0,
      cells: {},
      locks: {},
    };
  }
  return scale.months[ym];
}

export const sh = (scale: Scale, c?: string): Shift | undefined =>
  scale.shifts.find((s) => s.c === c);

export const isW = (scale: Scale, c?: string): boolean => Boolean(sh(scale, c)?.w);

export const Wc = (scale: Scale): string => (scale.shifts.find((s) => s.w) || { c: 'T' }).c;

export const Oc = (scale: Scale): string => (scale.shifts.find((s) => !s.w) || { c: 'F' }).c;

export const segAt = (m: MonthData, d: number): Segment =>
  m.seg.find((s) => d >= s.a && d <= s.b) ||
  m.seg[m.seg.length - 1] || { a: 1, b: 31, w: 6, o: 1 };

export const hmn = (scale: Scale, h?: string): number => {
  const x = scale.hors.find((z) => z.c === h);
  return x ? x.mn || 0 : 0;
};

export const ns = (scale: Scale, m: MonthData, E: Employee[], f: Array<string | null>, i: number) =>
  ((m.xr && m.xr.noSame) || []).some(
    (g) =>
      g.includes(E[i].id) &&
      g.some((id) => {
        const j = E.findIndex((e) => e.id === id);
        return j !== i && j >= 0 && f[j] && !isW(scale, f[j] || undefined);
      }),
  );

function assignCodes(
  scale: Scale,
  m: MonthData,
  E: Employee[],
  f: Array<string | null>,
  free: number[],
  use: Array<Record<string, number>>,
  dayIdx: number,
) {
  const wk = scale.shifts.filter((s) => s.w && !s.x);
  if (wk.length < 2) return;
  const W = Wc(scale);
  const cnt: Record<string, number> = {};
  const fs = new Set(free);
  wk.forEach((s) => (cnt[s.c] = 0));
  f.forEach((c, i) => {
    if (!fs.has(i) && c && isW(scale, c)) cnt[c] = (cnt[c] || 0) + 1;
  });
  const ok = (i: number, c: string) => {
    const a = E[i].cods;
    return !a || !a.length || a.includes(c);
  };
  let pool = free.filter((i) => f[i] === W);
  for (const s of wk.slice().sort(() => Math.random() - 0.5)) {
    while (cnt[s.c] < (s.mn || 0)) {
      const cs = pool.filter((i) => ok(i, s.c));
      if (!cs.length) break;
      cs.sort((a, b) => {
        const aBase = m.base?.[E[a].id]?.[dayIdx] === s.c ? -2 : 0;
        const bBase = m.base?.[E[b].id]?.[dayIdx] === s.c ? -2 : 0;
        return (
          aBase -
          bBase +
          (use[a][s.c] || 0) -
          (use[b][s.c] || 0) +
          (Math.random() - 0.5) * 1.5
        );
      });
      const i = cs[0];
      f[i] = s.c;
      cnt[s.c]++;
      pool = pool.filter((x) => x !== i);
    }
  }
  pool.forEach((i) => {
    const al = wk.filter((s) => ok(i, s.c));
    if (!al.length) return;
    const baseCode = m.base?.[E[i].id]?.[dayIdx];
    const baseMatch = baseCode ? al.find((s) => s.c === baseCode) : undefined;
    let b = baseMatch || al[0];
    if (!baseMatch && m.rot !== false) {
      b = al.sort(
        (a, c) => (use[i][a.c] || 0) - (use[i][c.c] || 0) + (Math.random() - 0.5),
      )[0];
    }
    f[i] = b.c;
    cnt[b.c]++;
  });
  free.forEach((i) => {
    const code = f[i];
    if (code && isW(scale, code)) {
      use[i][code] = (use[i][code] || 0) + 1;
    }
  });
}

function hasBaseRegimeOverride(scale: Scale, m: MonthData, D: number): boolean {
  const base = m.base;
  if (!base) return false;
  const rows = Object.values(base);
  if (!rows.length) return false;

  let nonLeave = 0;
  let offs = 0;
  for (const r of rows) {
    for (let i = 0; i < D; i++) {
      const c = r[i];
      if (!c || c === 'FE' || c === 'AF' || c === 'AT' || c === 'A') continue;
      nonLeave++;
      if (!isW(scale, c)) offs++;
    }
  }
  if (nonLeave === 0) return false;
  const baseOffRate = offs / nonLeave;

  let segOffRateSum = 0;
  for (let d = 1; d <= D; d++) {
    const sg = segAt(m, d);
    const sw = Math.max(1, sg.w || 1);
    const so = Math.max(1, sg.o || 1);
    segOffRateSum += so / (sw + so);
  }
  const segOffRate = segOffRateSum / Math.max(1, D);

  const txt = (m.rtxt || '').trim();
  const textMentionsRegime = /\b\d\s*[x×]\s*\d\b|\b12\s*[x×]\s*36\b/i.test(txt);
  return textMentionsRegime && Math.abs(baseOffRate - segOffRate) > 0.08;
}

function buildBaseCandidate(
  scale: Scale,
  m: MonthData,
  ym: string,
  D: number,
): string[][] {
  const E = scale.emps;
  const W = Wc(scale);
  const O = Oc(scale);
  const closed = new Set(m.closedDays || []);
  if (ym.endsWith('-12') && /natal|25\/12|dia\s*25|25 de dezembro/i.test(m.rtxt || '')) {
    closed.add(25);
  }
  return E.map((e) => {
    const row = Array<string>(D).fill('');
    const existingRow = m.cells?.[e.id] || [];
    const baseRow = m.base?.[e.id] || [];
    for (let d = 1; d <= D; d++) {
      const idx = d - 1;
      if (closed.has(d)) {
        row[idx] = existingRow[idx] || baseRow[idx] || O;
      } else {
        row[idx] = existingRow[idx] || baseRow[idx] || W;
      }
    }
    return row;
  });
}

function attempt(
  scale: Scale,
  m: MonthData,
  ym: string,
  D: number,
  strictBase = false,
): string[][] {
  const E = scale.emps;
  const n = E.length;
  const W = Wc(scale);
  const O = Oc(scale);
  const rows: string[][] = E.map(() => []);
  const use: Array<Record<string, number>> = E.map(() => ({}));
  const cw = Array(n).fill(0);
  const co = Array(n).fill(0);
  const of = Array(n).fill(0);
  const dom = Array(n).fill(0);
  let exp = Array(n).fill(0);
  const hasBase = Boolean(m.base && Object.keys(m.base).length > 0);
  const regimeOverride = hasBase
    ? hasBaseRegimeOverride(scale, m, D)
    : Boolean((m.rtxt || '').trim() || (m.rsum && m.rsum.some((x) => !x.startsWith('Base: '))));
  const baseWeight = strictBase ? 60 : regimeOverride ? 1.5 : 22;

  const [curY, curM] = ymv(nowK());
  const [targetY, targetM] = ymv(ym);
  const isCurrentMonth = targetY === curY && targetM === curM;
  const currentDay = isCurrentMonth ? new Date().getDate() : 1;

  const closed = new Set(m.closedDays || []);
  if (ym.endsWith('-12') && /natal|25\/12|dia\s*25|25 de dezembro/i.test(m.rtxt || '')) {
    closed.add(25);
  }

  for (let d = 1; d <= D; d++) {
    const isPastDay = isCurrentMonth && d < currentDay;
    const isClosedDay = closed.has(d);
    const sg = segAt(m, d);
    const sgW = Math.max(1, sg.w || 1);
    const sgO = Math.max(1, sg.o || 1);
    const rate = sgO / (sgW + sgO);
    const mc = m.maxc || sgW;
    const dw = dowOf(ym, d);
    exp = exp.map((x) => x + rate);

    const f: Array<string | null> = Array(n).fill(null);
    const free: number[] = [];
    let work = 0;

    E.forEach((e, i) => {
      const lk = (m.locks[e.id] || {})[d - 1];
      const baseCode = m.base?.[e.id]?.[d - 1];
      const isLeave = baseCode && ['FE', 'AF', 'AT', 'LC', 'BH', 'FF'].includes(baseCode);
      const existingCell = (m.cells[e.id] || [])[d - 1];
      const hasBaseCell = Boolean(baseCode);

      if (isPastDay) {
        f[i] = existingCell || baseCode || W;
      } else if (isClosedDay) {
        f[i] = lk || (baseCode && !isW(scale, baseCode) ? baseCode : O);
      } else if (isLeave) {
        f[i] = baseCode;
      } else if (lk) {
        f[i] = lk;
      } else if (
        (cw[i] >= mc && (!strictBase || regimeOverride || m.maxc > 0 || !hasBaseCell)) ||
        e.fixed === dw ||
        ((m.xr && m.xr.dow[e.id]) || []).includes(dw) ||
        (dw === 0 && m.maxdom && dom[i] >= m.maxdom)
      ) {
        f[i] = O;
      } else {
        free.push(i);
      }
    });

    if (isPastDay) {
      f.forEach((c, i) => {
        const code = c || W;
        rows[i].push(code);
        if (isW(scale, code)) {
          cw[i]++;
          co[i] = 0;
          if (dw === 0) dom[i]++;
        } else {
          cw[i] = 0;
          co[i]++;
          if (code !== 'FE' && code !== 'AF') of[i]++;
        }
      });
      continue;
    }

    f.forEach((c) => {
      if (c && isW(scale, c)) work++;
    });

    const gw: Record<string, number> = {};
    E.forEach((e, i) => {
      if (e.hor && (f[i] ? isW(scale, f[i] || undefined) : free.includes(i))) {
        gw[e.hor] = (gw[e.hor] || 0) + 1;
      }
    });

    let can = work + free.length - m.min[dw];

    free
      .map((i): [number, number] => {
        let s = exp[i] - of[i] + Math.random() * 0.9 - 0.1;
        if (m.pairs && sg.o >= 2 && co[i] === 1) s += 0.9;
        if (m.pairs === false && co[i] >= 1) s -= 25;
        if (cw[i] >= mc - 1) s += 0.3;
        const baseCode = m.base?.[E[i].id]?.[d - 1];
        if (baseCode) {
          s += isW(scale, baseCode) ? -baseWeight : baseWeight;
        }
        return [i, s];
      })
      .sort((a, b) => b[1] - a[1])
      .forEach(([i, s]) => {
        const g = E[i].hor;
        if (
          can > 0 &&
          s >= 0.5 &&
          !ns(scale, m, E, f, i) &&
          (!g || (gw[g] || 0) > hmn(scale, g))
        ) {
          f[i] = O;
          can--;
          if (g) gw[g]--;
        } else {
          f[i] = W;
        }
      });

    assignCodes(scale, m, E, f, free, use, d - 1);

    f.forEach((c, i) => {
      const code = c || W;
      rows[i].push(code);
      if (isW(scale, code)) {
        cw[i]++;
        co[i] = 0;
        if (dw === 0) dom[i]++;
      } else {
        cw[i] = 0;
        co[i]++;
        if (code !== 'FE' && code !== 'AF') of[i]++;
      }
    });
  }
  return rows;
}

function ffs(scale: Scale, m: MonthData, rows: string[][]): string[][] {
  const n = m.ff || 0;
  if (!n || !sh(scale, 'FF')) return rows;
  const O = Oc(scale);
  rows.forEach((r, j) => {
    const lk = m.locks[scale.emps[j].id] || {};
    const have = r.filter((c) => c === 'FF').length;
    const need = Math.max(0, n - have);
    if (!need) return;
    r.map((_, i) => i)
      .filter((i) => r[i] === O && !lk[i])
      .sort(() => Math.random() - 0.5)
      .slice(0, need)
      .forEach((i) => (r[i] = 'FF'));
  });
  return rows;
}

function score(scale: Scale, m: MonthData, ym: string, D: number, rows: string[][]) {
  let p = 0;
  let fa = 0;
  const by: number[][] = [[], [], [], [], [], [], []];
  const [curY, curM] = ymv(nowK());
  const [targetY, targetM] = ymv(ym);
  const isCurrentMonth = targetY === curY && targetM === curM;
  const currentDay = isCurrentMonth ? new Date().getDate() : 1;

  const closed = new Set(m.closedDays || []);
  if (ym.endsWith('-12') && /natal|25\/12|dia\s*25|25 de dezembro/i.test(m.rtxt || '')) {
    closed.add(25);
  }

  for (let d = 1; d <= D; d++) {
    const isPast = isCurrentMonth && d < currentDay;
    if (isPast) continue;
    const isClosed = (m.closedDays || []).includes(d);
    const dw = dowOf(ym, d);
    const c = rows.filter((r) => isW(scale, r[d - 1])).length;
    by[dw].push(c);
    if (!isClosed && c < m.min[dw]) fa += m.min[dw] - c;

    if (!isClosed) {
      scale.shifts.forEach((s) => {
        if (s.w && s.mn) {
          const k = rows.filter((r) => r[d - 1] === s.c).length;
          if (k < s.mn) fa += s.mn - k;
        }
      });

      scale.hors.forEach((h) => {
        if (h.mn) {
          const k = scale.emps.filter((e, j) => e.hor === h.c && isW(scale, rows[j][d - 1])).length;
          if (k < h.mn) fa += h.mn - k;
        }
      });
    }
  }

  p += fa * 100;

  ((m.xr && m.xr.noSame) || []).forEach((g) => {
    const ix = g.map((id) => scale.emps.findIndex((e) => e.id === id)).filter((i) => i >= 0);
    for (let d = 0; d < D; d++) {
      const isPast = isCurrentMonth && (d + 1) < currentDay;
      if (isPast) continue;
      if (ix.filter((i) => !isW(scale, rows[i][d])).length > 1) {
        p += 80;
        fa++;
      }
    }
  });

  by.forEach((a) => {
    if (a.length) {
      const mu = a.reduce((x, y) => x + y) / a.length;
      a.forEach((v) => (p += (v - mu) ** 2 * 3));
    }
  });

  let ex = 0;
  for (let d = 1; d <= D; d++) {
    const isPast = isCurrentMonth && d < currentDay;
    if (isPast) continue;
    const s = segAt(m, d);
    const sw = Math.max(1, s.w || 1);
    const so = Math.max(1, s.o || 1);
    ex += so / (sw + so);
  }

  const hasBase = Boolean(m.base && Object.keys(m.base).length > 0);
  const regimeOverride = hasBase
    ? hasBaseRegimeOverride(scale, m, D)
    : Boolean((m.rtxt || '').trim() || (m.rsum && m.rsum.some((x) => !x.startsWith('Base: '))));
  const baseWorkDiffPenalty = regimeOverride ? 4 : 45;
  const baseCodeDiffPenalty = regimeOverride ? 1 : 15;

  rows.forEach((r, j) => {
    const activeR = isCurrentMonth ? r.slice(currentDay - 1) : r;
    const leaveDays = activeR.filter((c) => c === 'FE' || c === 'AF').length;
    const activeEx = activeR.length > 0 ? ex * ((activeR.length - leaveDays) / activeR.length) : ex;
    const regularOffs = activeR.filter((c) => !isW(scale, c) && c !== 'FE' && c !== 'AF').length;
    p += Math.abs(regularOffs - activeEx) * (regimeOverride ? 20 : 10);
    const baseRow = m.base?.[scale.emps[j]?.id];
    let run = 0;
    r.forEach((c, i) => {
      const isPast = isCurrentMonth && (i + 1) < currentDay;
      if (isPast) return;

      if (isW(scale, c)) {
        run++;
        if (run > (m.maxc || Math.max(1, segAt(m, i + 1).w || 1))) p += 60;
      } else {
        run = 0;
      }
      if (
        m.pairs &&
        !isW(scale, c) &&
        segAt(m, i + 1).o >= 2 &&
        i > 0 &&
        i < r.length - 1 &&
        isW(scale, r[i - 1]) &&
        isW(scale, r[i + 1])
      ) {
        p += 4;
      }
      const sgScore = segAt(m, i + 1);
      const maxOffsScore = Math.max(1, sgScore.o || 1);
      let offRunScore = 0;
      for (let k = i; k >= 0; k--) {
        const cCode = r[k] || '';
        if (!cCode || isW(scale, cCode) || cCode === 'FE' || cCode === 'AF') break;
        offRunScore++;
      }
      let hasClosedNearbyScore = false;
      for (let k = i - offRunScore + 1; k <= i; k++) {
        const dayNum = k + 1;
        if (closed.has(dayNum) || closed.has(dayNum - 1) || closed.has(dayNum + 1)) {
          hasClosedNearbyScore = true;
          break;
        }
      }
      const isSeqViolation = !hasClosedNearbyScore && ((m.pairs === false && maxOffsScore === 1 && offRunScore >= 2) || offRunScore > maxOffsScore);

      if (
        isSeqViolation &&
        !isW(scale, c) &&
        c !== 'FE' &&
        c !== 'AF' &&
        i > 0 &&
        !isW(scale, r[i - 1]) &&
        r[i - 1] !== 'FE' &&
        r[i - 1] !== 'AF' &&
        !closed.has(i + 1) &&
        !closed.has(i)
      ) {
        p += 18;
      }
      const bc = baseRow?.[i];
      if (bc) {
        if (isW(scale, bc) !== isW(scale, c)) p += baseWorkDiffPenalty;
        else if (bc !== c) p += baseCodeDiffPenalty;
      }
    });
  });

  return { p: Math.round(p), fa };
}

export function generateCandidates(
  scale: Scale,
  ym: string,
  nopt = 5,
): Candidate[] {
  const m = getMonthData(scale, ym);
  const D = dim(ym);
  if (!scale.emps.length) return [];
  const L: Candidate[] = [];
  const seen: Record<string, number> = {};
  const hasBase = Boolean(m.base && Object.keys(m.base).length > 0);
  const regimeOverride = hasBase ? hasBaseRegimeOverride(scale, m, D) : false;

  let exactBaseCand: Candidate | null = null;
  if (hasBase || Object.keys(m.cells || {}).length > 0) {
    const baseRows = buildBaseCandidate(scale, m, ym, D);
    const baseKey = baseRows.map((r) => r.join(',')).join('|');
    seen[baseKey] = 1;
    exactBaseCand = { rows: baseRows, ...score(scale, m, ym, D, baseRows) };
  }

  const tries = exactBaseCand ? 420 : 600;
  for (let k = 0; k < tries; k++) {
    const strictBase = hasBase && !regimeOverride && k < 200;
    const rows = ffs(scale, m, attempt(scale, m, ym, D, strictBase));
    const key = rows.map((r) => r.join(',')).join('|');
    if (seen[key]) continue;
    seen[key] = 1;
    L.push({ rows, ...score(scale, m, ym, D, rows) });
  }

  L.sort((a, b) => {
    if (a.fa !== b.fa) return a.fa - b.fa;
    return a.p - b.p;
  });

  const limit = nopt || 5;
  const result: Candidate[] = [];
  if (exactBaseCand) {
    result.push(exactBaseCand);
  }
  const zeroConflictPool = L.filter((c) => c.fa === 0);
  const primaryPool = zeroConflictPool.length >= (limit - result.length) ? zeroConflictPool : L;

  for (const c of primaryPool) {
    if (result.length >= limit) break;
    const k = c.rows.map((r) => r.join(',')).join('|');
    if (!result.some((r) => r.rows.map((x) => x.join(',')).join('|') === k)) {
      result.push(c);
    }
  }
  if (result.length < limit) {
    for (const c of L) {
      if (result.length >= limit) break;
      const k = c.rows.map((r) => r.join(',')).join('|');
      if (!result.some((r) => r.rows.map((x) => x.join(',')).join('|') === k)) {
        result.push(c);
      }
    }
  }
  return result.slice(0, limit);
}

export const cxT = (scale: Scale, n: string | number) => {
  const x = +n;
  return rng(scale.cxs.rap).includes(x)
    ? 'R'
    : rng(scale.cxs.pref).includes(x)
      ? 'P'
      : 'N';
};

export function assignCx(scale: Scale, m: MonthData, D: number) {
  const X = scale.cxs;
  if (!X.on) return;
  m.cx = {};
  m.cxl = m.cxl || {};
  const fx = new Set(scale.emps.map((e) => +(e.cxf || 0)).filter(Boolean));
  const use: Record<number, Record<number, number>> = {};
  const ru: Record<number, number> = {};
  const rap = rng(X.rap);
  const pf = rng(X.pref);
  const L: Array<{ n: number; t: 'R' | 'P' | 'N' }> = [];

  const tot = Math.max(1, Math.round(Number(X.tot) || 0));
  for (let i = 1; i <= tot; i++) {
    L.push({ n: i, t: rap.includes(i) ? 'R' : pf.includes(i) ? 'P' : 'N' });
  }

  scale.emps.forEach((e) => {
    use[e.id] = {};
    ru[e.id] = 0;
    m.cx![e.id] = Array(D).fill('');
  });

  for (let d = 0; d < D; d++) {
    const taken = new Set<number>();
    const w: Employee[] = [];
    scale.emps.forEach((e) => {
      if (!isW(scale, (m.cells[e.id] || [])[d])) return;
      const lk = (m.cxl![e.id] || {})[d];
      if (lk) {
        m.cx![e.id][d] = lk;
        taken.add(+lk);
      } else if (e.cxf) {
        m.cx![e.id][d] = pad(e.cxf);
        taken.add(+e.cxf);
      } else if (e.cxo !== 'X') {
        w.push(e);
      }
    });

    let free = L.filter((c) => !taken.has(c.n) && !fx.has(c.n) && !(X.norap && c.t === 'R'));
    w.sort(() => Math.random() - 0.5);

    const ok = (e: Employee, c: { n: number; t: string }) =>
      !e.cxo || (e.cxo === 'R') === (c.t === 'R');
    const give = (e: Employee, c: { n: number; t: string }) => {
      m.cx![e.id][d] = pad(c.n);
      free = free.filter((x) => x !== c);
    };
    const pick = (e: Employee, t?: string) =>
      free
        .filter((c) => ok(e, c) && (!t || c.t === t))
        .sort(
          (a, b) =>
            (use[e.id][a.n] || 0) - (use[e.id][b.n] || 0) + (Math.random() - 0.5) * 0.9,
        )[0];

    let need = Math.max(
      0,
      (X.minr || 0) - [...taken].filter((n) => L[n - 1] && L[n - 1].t === 'R').length,
    );
    w.slice()
      .sort((a, b) => ru[a.id] - ru[b.id])
      .forEach((e) => {
        if (need <= 0) return;
        const c = pick(e, 'R');
        if (c) {
          give(e, c);
          need--;
        }
      });
    w.forEach((e) => {
      if (m.cx![e.id][d]) return;
      const c = pick(e);
      if (c) give(e, c);
    });
    scale.emps.forEach((e) => {
      const c = m.cx![e.id][d];
      if (c) {
        use[e.id][+c] = (use[e.id][+c] || 0) + 1;
        if (cxT(scale, c) === 'R') ru[e.id]++;
      }
    });
  }
}

export function applyCandidateToScale(scale: Scale, ym: string, cand: Candidate) {
  const m = getMonthData(scale, ym);
  scale.emps.forEach((e, j) => {
    m.cells[e.id] = cand.rows[j].slice();
  });
  assignCx(scale, m, dim(ym));
}

export function statRow(scale: Scale, m: MonthData, r: string[]) {
  let off = 0;
  let run = 0;
  let mx = 0;
  let bad = false;
  r.forEach((c, i) => {
    if (c && isW(scale, c)) {
      run++;
      mx = Math.max(mx, run);
      if (run > (m.maxc || Math.max(1, segAt(m, i + 1).w || 1))) bad = true;
    } else {
      run = 0;
      if (c) off++;
    }
  });
  return { off, mx, bad };
}

export function handleCellClick(
  scale: Scale,
  ym: string,
  empId: number,
  day: number,
  brush: string,
  cxv: string,
) {
  const m = getMonthData(scale, ym);
  const D = dim(ym);
  const r = (m.cells[empId] = m.cells[empId] || Array(D).fill(''));
  while (r.length < D) r.push('');

  if (brush === '_cx') {
    const v = cxv.trim();
    m.cxl = m.cxl || {};
    m.cxl[empId] = m.cxl[empId] || {};
    m.cx = m.cx || {};
    m.cx[empId] = m.cx[empId] || Array(D).fill('');
    while (m.cx[empId].length < D) m.cx[empId].push('');
    if (v) {
      m.cxl[empId][day - 1] = pad(v);
      m.cx[empId][day - 1] = pad(v);
    } else {
      delete m.cxl[empId][day - 1];
      m.cx[empId][day - 1] = '';
    }
    return;
  }

  if (brush === '_u') {
    if (m.locks[empId]) delete m.locks[empId][day - 1];
    return;
  }

  if (!scale.shifts.length) return;
  let c = brush;
  if (!c) {
    const idx = scale.shifts.findIndex((s) => s.c === r[day - 1]);
    c = scale.shifts[(idx + 1) % scale.shifts.length].c;
  }
  r[day - 1] = c;
  (m.locks[empId] = m.locks[empId] || {})[day - 1] = c;
}

export function importPastedSchedule(state: AppState, scale: Scale, txt: string): number {
  const ym = state.ym;
  const m = getMonthData(scale, ym);
  const D = dim(ym);
  const hs = scale.hors.map((x) => x.c);
  let n = 0;

  txt.split('\n').forEach((l) => {
    const t = l.trim().split(/\s+/);
    if (t.length < 2) return;
    let k = t.length;
    while (k > 1 && sh(scale, t[k - 1])) k--;
    const codes = t.slice(k);
    const nm = t.slice(0, k);
    let hor = '';
    if (nm.length > 1 && hs.includes(nm[nm.length - 1])) hor = nm.pop() || '';
    if (!codes.length && !hor) return;
    const name = nm.join(' ');
    let e = scale.emps.find((x) => x.name.toLowerCase() === name.toLowerCase());
    if (!e) {
      e = { id: state.nid++, name, fixed: -1 };
      scale.emps.push(e);
    }
    if (hor) e.hor = hor;
    const r = Array(D).fill('');
    codes.slice(0, D).forEach((c, i) => (r[i] = c));
    m.cells[e.id] = r;
    m.locks[e.id] = {};
    r.forEach((c, i) => {
      if (c) m.locks[e.id][i] = c;
    });
    n++;
  });

  return n;
}

export function buildCsv(scale: Scale, ym: string): string {
  const m = getMonthData(scale, ym);
  const D = dim(ym);
  const header = 'Nome;' + Array.from({ length: D }, (_, i) => i + 1).join(';');
  const rows = scale.emps.map(
    (x) =>
      x.name +
      ';' +
      Array.from({ length: D }, (_, i) => {
        const c = (m.cells[x.id] || [])[i] || '';
        return scale.cxs.on && isW(scale, c) ? ((m.cx || {})[x.id] || [])[i] || c : c;
      }).join(';'),
  );
  return header + '\n' + rows.join('\n');
}

export function sundaysOf(ym: string): number[] {
  const a: number[] = [];
  const D = dim(ym);
  for (let d = 1; d <= D; d++) {
    if (dowOf(ym, d) === 0) a.push(d);
  }
  return a;
}

export function curSun(state: AppState): number {
  const s = sundaysOf(state.ym);
  const sel = +(state.dom.sel || 0);
  return s.includes(sel) ? sel : s[0];
}

export const dkey = (ym: string, d: number) => `${ym}-${pad(d)}`;

export function nameOfKey(state: AppState, k: string): string {
  const [si, id] = k.split(':').map(Number);
  const sc = state.scales[si];
  const e = sc && sc.emps.find((x) => x.id === id);
  return e ? e.name : '?';
}

export interface SundayPerson {
  k: string;
  name: string;
  cxf: number;
  cxo: string;
  fo: string;
}

export function peopleForSunday(state: AppState, role: string, dd: number): SundayPerson[] {
  const a: SundayPerson[] = [];
  const ym = state.ym;
  const D = dim(ym);
  const monthNum = ymv(ym)[1];

  state.scales.forEach((sc, si) => {
    if (sc.role !== role) return;
    const mm = sc.months[ym];
    if (!mm) return;
    sc.emps.forEach((e) => {
      if (e.cxo === 'X') return;
      const cell = (k: number) => sc.shifts.find((x) => x.c === (mm.cells[e.id] || [])[k - 1]);
      const s = cell(dd);
      if (!s || !s.w) return;
      let fo = '***';
      for (let k = dd + 1; k <= Math.min(dd + 7, D); k++) {
        const q = cell(k);
        if (q && !q.w && q.c !== 'FE' && q.c !== 'AF') {
          fo = pad(k) + '/' + pad(monthNum);
          break;
        }
      }
      a.push({ k: `${si}:${e.id}`, name: e.name, cxf: +(e.cxf || 0) || 0, cxo: e.cxo || '', fo });
    });
  });

  return a;
}

export function domGen(state: AppState, dd: number): string | null {
  const D = state.dom;
  const dk = dkey(state.ym, dd);
  const OP = peopleForSunday(state, 'op', dd);
  const EM = peopleForSunday(state, 'em', dd);
  if (!OP.length && !EM.length) {
    return 'Em Setores, marque quais escalas são Operadoras e Embaladores.';
  }

  const tot =
    Math.max(
      0,
      ...state.scales
        .filter((s) => s.role === 'op')
        .map((s) => (s.cxs ? +s.cxs.tot : 0)),
    ) || 31;
  const H = rng(D.h730);
  const rapl = rng(D.rap);
  const cnt7: Record<string, number> = {};
  const cuse: Record<string, number> = {};
  const puse: Record<string, number> = {};

  Object.keys(D.b)
    .filter((k) => k < dk)
    .forEach((k) => {
      const b = D.b[k];
      b.rows.concat(b.ext || []).forEach((r) => {
        if (r.h === '7:30' && k.slice(0, 7) === dk.slice(0, 7)) {
          [r.o, r.e].forEach((x) => {
            if (x) cnt7[x] = (cnt7[x] || 0) + 1;
          });
        }
        if (r.o) {
          cuse[`${r.o}|${r.n}`] = (cuse[`${r.o}|${r.n}`] || 0) + 1;
          if (r.e) puse[`${r.o}|${r.e}`] = (puse[`${r.o}|${r.e}`] || 0) + 1;
        }
      });
    });

  const rows = Array.from({ length: tot }, (_, idx) => ({
    n: idx + 1,
    o: '',
    e: '',
    h: H.includes(idx + 1) ? '7:30' : '8:00',
  }));

  const placedFixed = new Set<SundayPerson>();
  OP.filter((p) => p.cxf && rows[p.cxf - 1]).forEach((p) => {
    if (!rows[p.cxf - 1].o) {
      rows[p.cxf - 1].o = p.k;
      placedFixed.add(p);
    }
  });

  const sc = (p: SundayPerson) =>
    (D.max && (cnt7[p.k] || 0) >= D.max ? 1000 : 0) +
    (D.mode === 'rod' ? (cnt7[p.k] || 0) * 10 : 0) +
    Math.random() * 5;
  const ok = (p: SundayPerson, n: number) => !p.cxo || (p.cxo === 'R') === rapl.includes(n);

  const fill = (rs: typeof rows, ps: SundayPerson[]) => {
    const pool = ps.slice();
    rs.slice()
      .sort(() => Math.random() - 0.5)
      .forEach((r) => {
        const c = pool.filter((p) => ok(p, r.n));
        const cs = c.length ? c : pool;
        if (!cs.length) return;
        cs.sort(
          (a, b) =>
            (cuse[`${a.k}|${r.n}`] || 0) -
            (cuse[`${b.k}|${r.n}`] || 0) +
            (Math.random() - 0.5) * 0.9,
        );
        const p = cs[0];
        r.o = p.k;
        pool.splice(pool.indexOf(p), 1);
      });
    return pool;
  };

  const rest = OP.filter((p) => !placedFixed.has(p)).sort((a, b) => sc(a) - sc(b));
  const r7 = rows.filter((r) => !r.o && r.h === '7:30');
  const r8 = rows.filter((r) => !r.o && r.h !== '7:30');
  const lo = fill(r7, rest.slice(0, r7.length)).concat(fill(r8, rest.slice(r7.length)));

  const filled = rows.filter((r) => r.o);
  const f7 = filled.filter((r) => r.h === '7:30').length;
  const ems = EM.slice().sort((a, b) => sc(a) - sc(b));
  const n7 = Math.round((ems.length * f7) / (filled.length || 1));

  const fe = (rs: typeof rows, ps: SundayPerson[]) => {
    const targets = rs
      .filter((r) => r.o)
      .sort(() => Math.random() - 0.5)
      .slice(0, ps.length);
    const pool = ps.slice();
    targets.forEach((r) => {
      pool.sort(
        (a, b) =>
          (puse[`${r.o}|${a.k}`] || 0) -
          (puse[`${r.o}|${b.k}`] || 0) +
          (Math.random() - 0.5) * 0.9,
      );
      const next = pool.shift();
      if (next) r.e = next.k;
    });
    return pool;
  };

  const le = fe(
    rows.filter((r) => r.h === '7:30'),
    ems.slice(0, n7),
  ).concat(
    fe(
      rows.filter((r) => r.h !== '7:30'),
      ems.slice(n7),
    ),
  );

  const ext = [];
  for (let i = 0; i < Math.max(lo.length, le.length); i++) {
    ext.push({
      n: '' as const,
      o: lo[i] ? lo[i].k : '',
      e: le[i] ? le[i].k : '',
      h: '8:00',
    });
  }

  D.b[dk] = { rows, ext };
  return null;
}

export const hsh = (s: string) => {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0;
  return h;
};

const UNLIMITED_EMAILS = new Set(['luizfurtado2020@gmail.com']);

export function isUnlimitedAccount(
  email?: string | null,
  displayName?: string | null,
): boolean {
  const e = (email || '').trim().toLowerCase();
  const n = normalizeNameKey(displayName || '');
  if (UNLIMITED_EMAILS.has(e)) return true;
  if (e && (e.includes('luizfurtado') || e.includes('hakikage') || e.includes('haki.kage'))) {
    return true;
  }
  if (n === 'haki kage' || n === 'luiz furtado') return true;
  return false;
}

export function peekQuota(state: AppState): QuotaState {
  const k = nowK();
  if (!state.q || state.q.k !== k) return { k, n: 0, t: 0 };
  return state.q;
}

export function quota(state: AppState): QuotaState {
  if (!state.q || state.q.k !== nowK()) state.q = { k: nowK(), n: 0, t: 0 };
  return state.q;
}

export function clearAutoRules(scale: Scale, ym: string): void {
  const m = getMonthData(scale, ym);
  m.locks = m.locks || {};
  (Array.isArray(m.alk) ? m.alk : []).forEach(([i, d]) => {
    if (m.locks[i]) delete m.locks[i][d];
  });
  m.alk = [];
  m.xr = undefined;
  m.rsum = [];
  delete m.rh;
}

export function normalizeNameKey(s: string): string {
  return s
    .trim()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[.,;:'"()\-/]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

const NAME_CONNECTORS = new Set(['da', 'de', 'do', 'das', 'dos', 'e']);

function editDistance1(a: string, b: string): boolean {
  if (a === b) return true;
  if (Math.abs(a.length - b.length) > 1) return false;
  let i = 0;
  let j = 0;
  let diffs = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) {
      i++;
      j++;
    } else {
      diffs++;
      if (diffs > 1) return false;
      if (a.length > b.length) i++;
      else if (b.length > a.length) j++;
      else {
        i++;
        j++;
      }
    }
  }
  if (i < a.length || j < b.length) diffs++;
  return diffs <= 1;
}

function findMatchingEmployee(
  list: Array<Employee | null>,
  rawName: string,
): Employee | null {
  const key = normalizeNameKey(rawName);
  if (!key) return null;
  const exact = list.find((e) => e && normalizeNameKey(e.name) === key);
  if (exact) return exact;

  const qTokens = key.split(' ').filter(Boolean);
  const qCore = qTokens.filter((t) => !NAME_CONNECTORS.has(t));
  if (qCore.length >= 2) {
    const prefixMatches = list.filter((e): e is Employee => {
      if (!e) return false;
      const ek = normalizeNameKey(e.name);
      if (ek.startsWith(key) || key.startsWith(ek)) return true;
      const eCore = ek.split(' ').filter((t) => t && !NAME_CONNECTORS.has(t));
      if (eCore.length < 2) return false;
      if (eCore[0] !== qCore[0]) return false;
      const [shorter, longer] = qCore.length <= eCore.length ? [qCore, eCore] : [eCore, qCore];
      return shorter.every((t, idx) =>
        longer.some(
          (lt) =>
            lt === t ||
            (t.length === 1 && lt.startsWith(t)) ||
            (lt.length === 1 && t.startsWith(lt)) ||
            (idx === shorter.length - 1 && t.length >= 3 && lt.startsWith(t)),
        ),
      );
    });
    if (prefixMatches.length === 1) return prefixMatches[0];

    const fuzzyMatches = list.filter((e): e is Employee => {
      if (!e) return false;
      const ek = normalizeNameKey(e.name);
      const eCore = ek.split(' ').filter((t) => t && !NAME_CONNECTORS.has(t));
      if (eCore.length < 2) return false;
      const firstOk =
        qCore[0] === eCore[0] ||
        (Math.min(qCore[0].length, eCore[0].length) >= 4 && editDistance1(qCore[0], eCore[0]));
      if (!firstOk) return false;
      const [shorter, longer] = qCore.length <= eCore.length ? [qCore, eCore] : [eCore, qCore];
      let matched = 0;
      for (const t of shorter) {
        const hit = longer.some(
          (lt) =>
            lt === t ||
            (t.length === 1 && lt.startsWith(t)) ||
            (lt.length === 1 && t.startsWith(lt)) ||
            (Math.min(t.length, lt.length) >= 4 && editDistance1(t, lt)),
        );
        if (hit) matched++;
      }
      return matched === shorter.length && matched >= 2;
    });
    if (fuzzyMatches.length === 1) return fuzzyMatches[0];
  }
  return null;
}

function addEmpsFromJson(
  state: AppState,
  scale: Scale,
  j: Record<string, unknown>,
  onlyNew: boolean,
): { EL: Array<Employee | null>; addedIds: Set<number> } {
  const E = scale.emps;
  const EL: Array<Employee | null> = E.slice();
  const addedIds = new Set<number>();
  const list = Array.isArray(j.emps) ? j.emps : [];
  list.slice(0, 80).forEach((raw) => {
    const x = raw as Record<string, unknown>;
    const n = String(x?.n || '').trim().replace(/\s+/g, ' ').slice(0, 60);
    if (!n) {
      EL.push(null);
      return;
    }
    const existing = findMatchingEmployee(E, n);
    if (existing) {
      if (!onlyNew) {
        const h = String(x.h || '').trim().slice(0, 8);
        if (h) {
          if (!scale.hors.some((z) => z.c === h)) scale.hors.push({ c: h, n: h, mn: 0 });
          existing.hor = h;
        }
        if (+(x.cx as number) > 0) existing.cxf = Math.round(+(x.cx as number));
        if (typeof x.r === 'string' && ['R', 'N', 'X'].includes(x.r)) existing.cxo = x.r;
      }
      EL.push(existing);
      return;
    }
    const created: Employee = { id: state.nid++, name: n, fixed: -1 };
    const h = String(x.h || '').trim().slice(0, 8);
    if (h) {
      if (!scale.hors.some((z) => z.c === h)) scale.hors.push({ c: h, n: h, mn: 0 });
      created.hor = h;
    }
    if (+(x.cx as number) > 0) created.cxf = Math.round(+(x.cx as number));
    if (typeof x.r === 'string' && ['R', 'N', 'X'].includes(x.r)) created.cxo = x.r;
    E.push(created);
    addedIds.add(created.id);
    EL.push(created);
  });
  return { EL, addedIds };
}

function ensureSpecialShift(
  scale: Scale,
  code: string,
  name: string,
  w: number,
  col: string,
  x = 0,
): string {
  if (!sh(scale, code)) {
    scale.shifts.push({ c: code, n: name, h: '', w, mn: 0, col, x });
  }
  return code;
}

function ensureSpecialOffShift(
  scale: Scale,
  code: string,
  name: string,
  col: string,
): string {
  return ensureSpecialShift(scale, code, name, 0, col, 0);
}

function mapBaseShiftCode(
  rawCode: unknown,
  scale: Scale,
): { code: string; cx?: string } | null {
  const s = String(rawCode ?? '').trim();
  if (!s) return null;
  const upper = s.toUpperCase();
  const norm = normalizeNameKey(s).replace(/\.+$/, '');

  const direct =
    sh(scale, s) ||
    scale.shifts.find((z) => z.c.toUpperCase() === upper) ||
    scale.shifts.find((z) => normalizeNameKey(z.n) === norm);
  if (direct) return { code: direct.c };

  if (/^\d{1,2}$/.test(s)) {
    return { code: Wc(scale), cx: pad(s) };
  }
  if (/^T[1-9]$/.test(upper)) {
    return {
      code: ensureSpecialShift(scale, upper, `Trab. ${upper.slice(1)}`, 1, '#dce8ff', 1),
    };
  }
  if (
    !norm.includes('feriado') &&
    (/^(ferias|feria|em ferias|de ferias|fer|fe)$/.test(norm) || /\bferias\b/.test(norm))
  ) {
    return { code: ensureSpecialOffShift(scale, 'FE', 'Férias', '#d4f1c8') };
  }
  if (/^(folga feriado|feriado|ff)$/.test(norm)) {
    return { code: ensureSpecialOffShift(scale, 'FF', 'Folga feriado', '#ffb3b3') };
  }
  if (/^(atestado|atest|at)$/.test(norm) || /\batestado\b/.test(norm)) {
    const existing = sh(scale, 'AT') || sh(scale, 'A');
    return { code: existing ? existing.c : ensureSpecialOffShift(scale, 'AT', 'Atestado', '#fff0b0') };
  }
  if (/^(afastad[oa]|afastamento|afast|af|inss|aux)/.test(norm) || /\bafastad[oa]\b/.test(norm)) {
    return { code: ensureSpecialOffShift(scale, 'AF', 'Afastado', '#e0e0e0') };
  }
  if (/^(licenca|lic|lm|lp|lc)$/.test(norm) || /\blicenca\b/.test(norm)) {
    return { code: ensureSpecialOffShift(scale, 'LC', 'Licença', '#e2d9f3') };
  }
  if (/^(banco de horas|bh)$/.test(norm) || /\bbanco de horas\b/.test(norm)) {
    return { code: ensureSpecialOffShift(scale, 'BH', 'Banco de horas', '#d9ccff') };
  }
  if (/^(compensado|comp|c)$/.test(norm)) {
    return { code: ensureSpecialOffShift(scale, 'C', 'Compensado', '#ffe0b3') };
  }
  if (/^(declaracao|decl|d)$/.test(norm)) {
    return { code: ensureSpecialOffShift(scale, 'D', 'Declaração', '#e8e8e8') };
  }
  if (/^(falta|ft)$/.test(norm)) {
    return { code: ensureSpecialOffShift(scale, 'FT', 'Falta', '#ffd6d6') };
  }
  if (/^(trabalha|trabalho|trab|tr|t)$/.test(norm)) {
    return { code: Wc(scale) };
  }
  if (/^(folga|fol|dsr|f)$/.test(norm)) {
    return { code: Oc(scale) };
  }
  return null;
}

function applyRulesJson(
  scale: Scale,
  ym: string,
  j: Record<string, unknown>,
  mg: boolean,
  EL?: Array<Employee | null>,
  allowedEmpIds?: Set<number>,
) {
  const m = getMonthData(scale, ym);
  const E = EL || scale.emps;
  const D = dim(ym);
  const canAffectId = (empId: number | null) =>
    Boolean(empId) && (!allowedEmpIds || allowedEmpIds.has(empId!));
  const resolveEmp = (ref: unknown): Employee | null => {
    if (typeof ref === 'number' || (typeof ref === 'string' && /^\d+$/.test(ref.trim()))) {
      const emp = E[Number(ref) - 1];
      return emp || null;
    }
    return findMatchingEmployee(E, String(ref || ''));
  };
  const id = (i: unknown) => {
    const emp = resolveEmp(i);
    return emp ? emp.id : null;
  };
  const nm = (i: unknown) => {
    const emp = resolveEmp(i);
    return emp ? emp.name.split(' ')[0] : '?';
  };
  const dy = (x: unknown) => Math.max(1, Math.min(D, Math.round(+(x as number)) || 1));
  const A = (a: unknown): unknown[] => (Array.isArray(a) ? a : []);
  const xr = mg && m.xr ? m.xr : { dow: {} as Record<number, number[]>, noSame: [] as number[][] };
  const sm = mg ? (m.rsum || []).slice() : [];

  m.locks = m.locks || {};
  if (!mg) {
    (A(m.alk) as Array<[number, number]>).forEach(([i, d]) => {
      if (m.locks[i]) delete m.locks[i][d];
    });
    m.alk = [];
  }
  m.alk = m.alk || [];

  const lock = (i: number | null, d: number, c: string) => {
    if (canAffectId(i)) {
      (m.locks[i!] = m.locks[i!] || {})[d - 1] = c;
      m.alk!.push([i!, d - 1]);
    }
  };

  (A(j.shifts) as Array<[unknown, unknown, unknown, unknown, unknown, unknown?]>).forEach(
    ([cRaw, n, h, w, mn, xm]) => {
      const c = String(cRaw || '').toUpperCase().slice(0, 3);
      if (c && !sh(scale, c)) {
        scale.shifts.push({
          c,
          n: String(n || c),
          h: String(h || ''),
          w: +Number(w) ? 1 : 0,
          mn: +Number(mn) || 0,
          col: +Number(w) ? '#cfe3ff' : '#ffd6d6',
          x: +Number(xm) ? 1 : 0,
        });
        sm.push('Novo turno ' + c);
      }
    },
  );

  (A(j.hors) as Array<[unknown, unknown, unknown]>).forEach(([cRaw, n, mn]) => {
    const c = String(cRaw || '').trim().slice(0, 8);
    if (c && !scale.hors.some((z) => z.c === c)) {
      scale.hors.push({ c, n: String(n || c), mn: Math.max(0, +Number(mn) || 0) });
      sm.push('Horário ' + c);
    }
  });

  if (!allowedEmpIds) {
    (A(j.minShift) as Array<[unknown, unknown]>).forEach(([c, n]) => {
      const codeStr = String(c || '').trim().toUpperCase();
      const s = sh(scale, String(c || '')) || scale.shifts.find((z) => z.c.toUpperCase() === codeStr);
      if (s) {
        s.mn = Math.max(0, Math.round(Number(n)) || 0);
        sm.push(`Mín. ${s.c}: ${s.mn}`);
      }
    });

    (A(j.minHor) as Array<[unknown, unknown]>).forEach(([c, n]) => {
      const codeStr = String(c || '').trim().toUpperCase();
      const x = scale.hors.find((z) => z.c === String(c || '') || z.c.toUpperCase() === codeStr);
      if (x) {
        x.mn = Math.max(0, Math.round(Number(n)) || 0);
        sm.push(`Mín. horário ${x.c}: ${x.mn}`);
      }
    });
  }

  (A(j.offDay) as Array<[unknown, number]>).forEach(([f, d]) => {
    const empId = id(f);
    if (canAffectId(empId)) {
      lock(empId, dy(d), Oc(scale));
      sm.push(`${nm(f)} folga dia ${dy(d)}`);
    }
  });

  (A(j.code) as Array<[unknown, number, number, string]>).forEach(([f, a, b, c]) => {
    const empId = id(f);
    const codeStr = String(c || '').trim().toUpperCase();
    const directMatched =
      sh(scale, String(c || '')) || scale.shifts.find((z) => z.c.toUpperCase() === codeStr);
    const resolvedCode = directMatched ? directMatched.c : mapBaseShiftCode(c, scale)?.code;
    if (canAffectId(empId) && resolvedCode) {
      const startDay = Math.min(dy(a), dy(b));
      const endDay = Math.max(dy(a), dy(b));
      for (let d = startDay; d <= endDay; d++) lock(empId, d, resolvedCode);
      sm.push(`${nm(f)}: ${resolvedCode} dias ${startDay}–${endDay}`);
    }
  });

  (A(j.work) as Array<[unknown, number]>).forEach(([f, d]) => {
    const empId = id(f);
    if (canAffectId(empId)) {
      lock(empId, dy(d), Wc(scale));
      sm.push(`${nm(f)} trabalha dia ${dy(d)}`);
    }
  });

  (A(j.offDow) as Array<[unknown, unknown]>).forEach(([f, w]) => {
    const i = id(f);
    const dw = typeof w === 'string' && w.trim() === '' ? NaN : w === null || w === undefined ? NaN : Number(w);
    if (canAffectId(i) && Number.isInteger(dw) && dw >= 0 && dw <= 6) {
      const list = (xr.dow[i!] = xr.dow[i!] || []);
      if (!list.includes(dw)) {
        list.push(dw);
        sm.push(`${nm(f)} folga fixa: ${DW[dw]}`);
      }
    }
  });

  if (!allowedEmpIds) {
    (A(j.noSame) as Array<unknown[]>).forEach((g) => {
      const a = A(g).map(id).filter((v): v is number => Boolean(v));
      if (a.length > 1) {
        xr.noSame.push(a);
        sm.push('Não folgam juntos: ' + g.map(nm).join(', '));
      }
    });

    const segArr = A(j.seg) as Array<[number, number, number, number]>;
    if (segArr.length) {
      const s = segArr
        .map((x) => ({
          a: dy(x[0]),
          b: dy(x[1]),
          w: Math.max(1, Math.round(+x[2]) || 6),
          o: Math.max(1, Math.round(+x[3]) || 1),
        }))
        .sort((p, q) => p.a - q.a);
      s[0].a = 1;
      s[s.length - 1].b = D;
      for (let k = 1; k < s.length; k++) s[k - 1].b = s[k].a - 1;
      const validSeg = s.filter((x) => x.b >= x.a);
      if (validSeg.length > 0) {
        m.seg = validSeg;
        sm.push('Regime: ' + m.seg.map((x) => `dias ${x.a}–${x.b} ${x.w}×${x.o}`).join(', '));
      }
    }

    const minArr = A(j.min) as number[];
    if (minArr.length === 7) {
      m.min = minArr.map((x) => Math.max(0, Math.round(+x) || 0));
      sm.push('Mínimo por dia: ' + m.min.join('/'));
    }

    if (j.maxc != null) {
      m.maxc = Math.max(0, Math.round(+(j.maxc as number)) || 0);
      sm.push('Máx. dias seguidos: ' + (m.maxc || 'do regime'));
    }
    if (j.maxdom != null) {
      m.maxdom = Math.max(0, Math.round(+(j.maxdom as number)) || 0);
      sm.push('Máx. domingos: ' + m.maxdom);
    }
    if (j.ff != null) {
      m.ff = Math.max(0, Math.round(+(j.ff as number)) || 0);
      sm.push('Folgas de feriado: ' + m.ff);
    }
    if (j.pairs != null) {
      m.pairs = Boolean(Number(j.pairs));
      sm.push(m.pairs ? 'Folgas seguidas' : 'Folgas não seguidas');
    }
    if (j.clearFixed) {
      xr.dow = {};
      scale.emps.forEach((e) => {
        e.fixed = -1;
      });
      sm.push('Sem folgas fixas');
    }
    if (Array.isArray(j.closedDays)) {
      m.closedDays = j.closedDays.map((x) => Math.max(1, Math.min(D, Math.round(Number(x))))).filter(Boolean);
      sm.push('Dias de loja fechada/feriado: ' + m.closedDays.join(', '));
    }

    const textRules = (m.rtxt || '').toLowerCase();
    const inferredClosedDays = new Set<number>(m.closedDays || []);
    const [, targetM] = ymv(ym);

    if (/natal|25\s*(?:de)?\s*(?:dezembro|dez)/i.test(textRules) && targetM === 12) {
      inferredClosedDays.add(25);
    }
    if (/ano\s*novo|reveillon|1º?\s*(?:de)?\s*(?:janeiro|jan)/i.test(textRules) && targetM === 1) {
      inferredClosedDays.add(1);
    }
    if (/31\s*(?:de)?\s*(?:dezembro|dez)/i.test(textRules) && targetM === 12) {
      inferredClosedDays.add(31);
    }

    const dayMatches = textRules.matchAll(/(?:dias?|datas?)\s*([\d,\se]+)|\b(\d{1,2})\s*\/\s*(\d{1,2})/gi);
    for (const match of dayMatches) {
      if (match[1]) {
        match[1].split(/[,&\s+]+/i).forEach(token => {
          const n = Number(token);
          if (n >= 1 && n <= D) inferredClosedDays.add(n);
        });
      }
      if (match[2]) {
        const dNum = Number(match[2]);
        const mNum = Number(match[3]);
        if (dNum >= 1 && dNum <= D && (!mNum || mNum === targetM)) {
          inferredClosedDays.add(dNum);
        }
      }
    }

    if (inferredClosedDays.size > 0) {
      m.closedDays = Array.from(inferredClosedDays).sort((a, b) => a - b);
    }

    if (j.cx && typeof j.cx === 'object') {
      const X = scale.cxs;
      const c = j.cx as Record<string, unknown>;
      X.on = c.on ? 1 : 0;
      if (+(c.tot as number) > 0) X.tot = Math.min(99, Math.round(+(c.tot as number)));
      if (typeof c.rap === 'string') X.rap = c.rap.slice(0, 60);
      if (typeof c.pref === 'string') X.pref = c.pref.slice(0, 60);
      if (c.minr != null) X.minr = Math.max(0, Math.round(+(c.minr as number)) || 0);
      X.norap = c.norap ? 1 : 0;
      if (X.on) sm.push(`Caixas: ${X.tot}, rápidos ${X.rap || '—'}`);
    }

    const cellsList = A(j.cells) as Array<Record<string, unknown> | [unknown, unknown]>;
    if (cellsList.length > 0) {
      const baseMap: Record<number, string[]> = {};
      let baseAppliedCount = 0;
      const regularWork = Wc(scale);
      const regularOff = Oc(scale);

      cellsList.forEach((entry) => {
        const ref = Array.isArray(entry)
          ? entry[0]
          : (entry?.f ?? entry?.emp ?? entry?.n ?? entry?.nome);
        const rawDays = Array.isArray(entry)
          ? entry[1]
          : (entry?.d ?? entry?.days ?? entry?.dias);
        const empId = id(ref);
        if (!empId) return;
        const hasComma = typeof rawDays === 'string' && /[,;]/.test(rawDays);
        const wholeMapped =
          typeof rawDays === 'string' && !hasComma ? mapBaseShiftCode(rawDays.trim(), scale) : null;
        const isWholeAbsencePhrase = Boolean(
          wholeMapped && ['FE', 'AF', 'AT', 'LC', 'A', 'BH'].includes(wholeMapped.code),
        );
        const preserveEmptySlots = Array.isArray(rawDays) || hasComma;
        const dayTokens = Array.isArray(rawDays)
          ? rawDays
          : typeof rawDays === 'string'
            ? isWholeAbsencePhrase
              ? [rawDays.trim()]
              : rawDays.trim().split(preserveEmptySlots ? /[,;]/ : /\s+/)
            : [];
        if (!dayTokens.length) return;

        const expandedTokens: string[] = [];
        dayTokens.forEach((rawTok) => {
          const s = String(rawTok ?? '').trim();
          if (!s) {
            if (preserveEmptySlots) expandedTokens.push('');
            return;
          }
          const rep = s.match(/^(.+?)\*(\d{1,2})$/);
          if (rep) {
            const codeTok = rep[1].trim();
            const count = Math.min(D, Math.max(1, Number(rep[2])));
            const isBlank = !codeTok || /^[-_.]$/.test(codeTok);
            for (let k = 0; k < count; k++) {
              if (!isBlank) expandedTokens.push(codeTok);
              else if (preserveEmptySlots) expandedTokens.push('');
            }
          } else if (preserveEmptySlots && /^[-_.]$/.test(s)) {
            expandedTokens.push('');
          } else {
            expandedTokens.push(s);
          }
        });

        const baseRow = Array<string>(D).fill('');
        if (expandedTokens.length === 1 && expandedTokens[0] && !/^\d{1,2}:/.test(expandedTokens[0])) {
          const singleMapped = mapBaseShiftCode(expandedTokens[0], scale);
          if (singleMapped && ['FE', 'AF', 'AT', 'LC', 'A'].includes(singleMapped.code)) {
            for (let k = 0; k < D; k++) {
              baseRow[k] = singleMapped.code;
              lock(empId, k + 1, singleMapped.code);
            }
          }
        }
        if (!baseRow.some(Boolean)) {
          expandedTokens.forEach((tokStr, idx) => {
            if (!tokStr) return;
            let targetIdx = idx;
            let token = tokStr;
            const dayPref = token.match(/^(\d{1,2}):(.+)$/);
            if (dayPref) {
              targetIdx = Number(dayPref[1]) - 1;
              token = dayPref[2].trim();
            }
            if (!token || targetIdx < 0 || targetIdx >= D) return;
            const mapped = mapBaseShiftCode(token, scale);
            if (!mapped) return;
            baseRow[targetIdx] = mapped.code;
            if (mapped.cx && scale.cxs.on) {
              m.cxl = m.cxl || {};
              m.cxl[empId] = m.cxl[empId] || {};
              m.cxl[empId][targetIdx] = mapped.cx;
            }
            const shiftInfo = sh(scale, mapped.code);
            const isSpecialFixed =
              (shiftInfo && !shiftInfo.w && mapped.code !== regularOff) ||
              (shiftInfo && shiftInfo.w && shiftInfo.x === 1 && mapped.code !== regularWork);
            if (isSpecialFixed) {
              lock(empId, targetIdx + 1, mapped.code);
            }
          });
        }

        if (baseRow.some(Boolean)) {
          baseMap[empId] = baseRow;
          baseAppliedCount++;
        }
      });

      if (baseAppliedCount > 0) {
        m.base = mg && m.base ? { ...m.base, ...baseMap } : baseMap;
        Object.keys(m.locks).forEach((idKey) => {
          const empIdNum = Number(idKey);
          const empLocks = m.locks[empIdNum];
          if (!empLocks) return;
          const bRow = m.base![empIdNum];
          if (!bRow) return;
          Object.keys(empLocks).forEach((dKey) => {
            const dIdx = Number(dKey);
            const lkCode = empLocks[dIdx];
            if (lkCode && dIdx >= 0 && dIdx < D && lkCode !== regularWork && lkCode !== regularOff) {
              bRow[dIdx] = lkCode;
            }
          });
        });
      }
    }
  }

  m.xr = xr;
  m.rsum = sm.slice(0, 16);
}

function resolveTargetYm(currentYm: string, j: Record<string, unknown>): string {
  const [curYear, curMonth] = ymv(currentYm);
  if (typeof j.ym === 'string' && /^\d{4}-\d{2}$/.test(j.ym.trim())) {
    const [fy, fm] = ymv(j.ym.trim());
    if (fm >= 1 && fm <= 12) {
      if (fm === curMonth) return currentYm;
      return `${fy || curYear}-${pad(fm)}`;
    }
  }
  const mNum = Number(j.month);
  if (Number.isInteger(mNum) && mNum >= 1 && mNum <= 12 && mNum !== curMonth) {
    return `${curYear}-${pad(mNum)}`;
  }
  return currentYm;
}

export async function callAiRules(params: {
  state: AppState;
  scale: Scale;
  text: string;
  files: File[];
  kind: 'rules' | 'team';
  accessToken: string;
  userEmail?: string | null;
  userName?: string | null;
}): Promise<true | string> {
  const { state, scale, text, files, kind, accessToken, userEmail, userName } = params;
  if (!accessToken) return 'entre na sua conta para interpretar regras.';
  const unlimited = isUnlimitedAccount(userEmail, userName);

  const E = scale.emps;
  const ym = state.ym;
  const onlyNewTeam = kind === 'team' && files.length > 0;

  let prepared: PreparedAttachments = {
    extractedText: '',
    images: [],
    documents: [],
  };

  if (files.length > 0) {
    const reader = await import('./fileReader');
    prepared = await reader.prepareUploadedFiles(files);
    if (prepared.extractedText.includes('[ERRO AO LER PDF') && prepared.images.length === 0) {
      const match = prepared.extractedText.match(/\[ERRO AO LER PDF [^:]+: ([^\]]+)\]/);
      return `não foi possível processar o PDF no navegador: ${match?.[1] || 'falha na extração ou renderização'}.`;
    }
  }

  let targetYm = ym;
  const key = files.length
    ? 0
    : hsh(
        kind +
          text +
          '|' +
          E.map((e) => e.name).join() +
          '|' +
          dim(targetYm) +
          '|' +
          dowOf(targetYm, 1) +
          '|' +
          scale.shifts.map((s) => s.c).join() +
          '|' +
          scale.hors.map((h) => h.c).join(),
      );

  state.aiC = state.aiC || {};
  let j = (key ? state.aiC[String(key)] : null) as Record<string, unknown> | null;

  if (!j) {
    const q = quota(state);
    const fKey = kind === 'team' ? 't' : 'n';
    const lim = kind === 'team' ? 10 : 5;
    q.t = q.t || 0;
    if (!unlimited && (q[fKey] || 0) >= lim) {
      return kind === 'team'
        ? 'seus 10 cadastros automáticos deste mês acabaram.'
        : 'suas 5 interpretações de regras deste mês acabaram.';
    }

    const body = text.slice(0, 3000) + prepared.extractedText;
    const imageDataUrls = prepared.images;
    const documentDataUrls = prepared.documents;

    if (!body.trim() && !imageDataUrls.length && !documentDataUrls.length) {
      return 'não consegui ler o arquivo enviado.';
    }

    const teamInstruction = onlyNewTeam
      ? `ATENÇÃO: Cadastro de equipe por arquivo. Leia os arquivos/imagens anexados diretamente, extraia os funcionários (com horário, função/caixa fixo ou restrição quando informados) e inclua em 'emps' EXCLUSIVAMENTE funcionários que AINDA NÃO estão na lista acima (ignore e NÃO retorne funcionários já cadastrados; se houver horários ou turnos novos na legenda do arquivo, inclua em 'hors' / 'shifts'; não gere 'cells', 'offDay', 'work', 'code', 'seg', 'min').`
      : `emps:[{n:"Nome",h:"horário",cx:caixaFixo,r:"R|N|X"}] só funcionários NOVOS ainda não cadastrados, numerados ${E.length + 1}, ${E.length + 2}… na ordem (r: R só caixas rápidos, N sem rápidos, X sem caixa; h, cx e r só se informados);`;

    const rulesBaseInstruction =
      kind === 'rules' && files.length > 0
        ? `ym:"YYYY-MM" (ou month:1..12) se o arquivo informar o mês/ano da escala; Se o anexo contiver uma grade de escala (de qualquer formato ou setor), defina em 'shifts' eventuais turnos/legendas diferentes que o arquivo usar (ex. T1, M, N, FE, AF, AT, FF, BH, DSR) e em 'hors' os horários; e retorne cells:[{f:numeroOuNome, d:"..."}] com TODOS os funcionários da escala, na ordem exata dos dias 1..${dim(targetYm)}, usando repetições compactas quando houver sequência (ex.: "T*6,F,T*5,F,FE*18" ou "AF*31"), mantendo vírgulas vazias para células sem marcação (ex.: "T,,F") ou dia:código (ex.: "16:T"). MUITO IMPORTANTE SOBRE FÉRIAS / AFASTAMENTOS / CÉLULAS MESCLADAS: no PDF ou imagem, palavras como FÉRIAS, EM FÉRIAS, AFASTADO, ATESTADO ou LICENÇA costumam aparecer apenas UMA VEZ centralizadas em um bloco vazio, colorido ou na linha próxima ao funcionário. Confira cada linha e cada funcionário com atenção: identifique do primeiro ao último dia desse bloco/intervalo vazio e preencha TODOS os dias correspondentes em 'cells' (ex.: "T*9,FE*15,T*7" ou "FE*31"), e também liste cada período em 'code':[[func,diaIni,diaFim,"FE"]] (ou "AF"/"AT"). Nunca omita férias de nenhum funcionário e nunca coloque apenas 1 dia quando o bloco cobrir vários dias; `
        : '';

    const prompt = `Leia diretamente o texto e os arquivos/imagens/PDFs anexados de uma escala de trabalho (de qualquer formato ou setor), interprete os funcionários, horários, legendas e regras, combinando com as regras escritas pelo usuário, e devolva SOMENTE um JSON válido, sem texto extra.
Funcionários já cadastrados (use o número ou o nome exato): ${E.map((e, i) => i + 1 + '=' + e.name).join(';')}
Turnos atuais: ${scale.shifts.map((s) => s.c + (s.w ? '(trabalha)' : '(folga/ausência)')).join(',')}; horários atuais: ${scale.hors.map((h) => h.c).join(',')}
Mês selecionado: ${targetYm} (${dim(targetYm)} dias, dia 1 = dow ${dowOf(targetYm, 1)}, 0=dom..6=sáb).
Chaves opcionais:
${teamInstruction}
${rulesBaseInstruction}closedDays:[dias 1..31 em que a loja está fechada ou feriado, ex. 25/12]; seg:[[ini,fim,trabalha,folga]] regime por faixa de dias; min:[7 numbers dom..sáb] mínimo trabalhando; maxc:máx dias seguidos; maxdom:máx domingos; ff:folgas de feriado por pessoa; pairs:0 ou 1; clearFixed:1;
offDow:[[func,dow]]; offDay:[[func,dia]]; code:[[func,ini,fim,"COD"]]; work:[[func,dia]]; noSame:[[f1,f2,..]]; minHor:[["HOR",n]]; minShift:[["COD",n]]; shifts:[["COD","Nome","07:00-15:00",1,min,soManual]]; hors:[["COD","Nome",mín]]; cx:{on:1,tot:N,rap:"1-6,27-30",pref:"",minr:N,norap:0}.
Conteúdo e regras do usuário:
${body}`;

    const controller = new AbortController();
    const abortTimer = window.setTimeout(() => controller.abort(), 90000);
    let aiFailureMsg: string | null = null;
    try {
      const res = await fetch('/api/ai-rules', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${accessToken}`,
        },
        body: JSON.stringify({
          prompt,
          images: imageDataUrls,
          documents: documentDataUrls,
          hasFiles: files.length > 0,
        }),
        signal: controller.signal,
      });

      const rawText = await res.text().catch(() => '');
      let payload: { data?: Record<string, unknown>; error?: string; model?: string } = {};
      if (rawText) {
        try {
          payload = JSON.parse(rawText) as {
            data?: Record<string, unknown>;
            error?: string;
            model?: string;
          };
        } catch {
          console.error(`[Escala] /api/ai-rules retornou não-JSON (HTTP ${res.status}):`, rawText.slice(0, 200));
        }
      }

      if (!res.ok || !payload.data) {
        if (payload.error) {
          aiFailureMsg = payload.error;
        } else if (res.status === 404) {
          aiFailureMsg = 'rota /api/ai-rules não encontrada no servidor (HTTP 404).';
        } else if (res.status === 413) {
          aiFailureMsg = 'arquivo enviado é muito grande para o servidor (HTTP 413).';
        } else if (res.status === 504) {
          aiFailureMsg = 'tempo limite do servidor esgotado (HTTP 504). Tente novamente.';
        } else if (!res.ok) {
          aiFailureMsg = `erro no servidor ao interpretar regras (HTTP ${res.status}).`;
        } else {
          aiFailureMsg = 'não consegui interpretar agora, tente de novo.';
        }
      } else {
        if (payload.model) {
          console.log(`[Escala] Regras interpretadas pelo modelo: ${payload.model}`);
        }
        j = payload.data;
      }
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') {
        aiFailureMsg = 'a leitura demorou demais para responder, tente novamente.';
      } else {
        aiFailureMsg = 'falha de conexão ao interpretar as regras, tente de novo.';
      }
    } finally {
      window.clearTimeout(abortTimer);
    }

    if (aiFailureMsg) {
      return aiFailureMsg;
    }

    if (!j || typeof j !== 'object' || Array.isArray(j)) {
      return 'não entendi as regras.';
    }

    if (!unlimited) {
      q[fKey] = (q[fKey] || 0) + 1;
    }
    if (key) {
      state.aiC[String(key)] = j;
      const ks = Object.keys(state.aiC);
      if (ks.length > 6) delete state.aiC[ks[0]];
    }
  }

  if (kind === 'rules' && files.length > 0) {
    targetYm = resolveTargetYm(targetYm, j);
    if (targetYm !== state.ym) {
      state.ym = targetYm;
    }
  }

  try {
    const { EL, addedIds } = addEmpsFromJson(state, scale, j, onlyNewTeam);
    if (kind === 'rules' && files.length > 0 && (!Array.isArray(j.cells) || j.cells.length === 0)) {
      const mBase = getMonthData(scale, targetYm);
      delete mBase.base;
      delete mBase.baseLabel;
    }
    if (!onlyNewTeam || addedIds.size > 0 || j.hors || j.shifts) {
      applyRulesJson(
        scale,
        targetYm,
        j,
        kind === 'team',
        EL,
        onlyNewTeam ? addedIds : undefined,
      );
    }
  } catch {
    return 'não entendi o conteúdo.';
  }

  if (kind === 'rules') {
    const mTarget = getMonthData(scale, targetYm);
    if (text.trim()) {
      mTarget.rh = hsh(text);
      if (!mTarget.rtxt || !mTarget.rtxt.trim()) mTarget.rtxt = text;
    } else {
      delete mTarget.rh;
    }
  }

  return true;
}

export interface ScheduleIssueFact {
  type:
    | 'min_total'
    | 'min_hor'
    | 'min_shift'
    | 'no_same'
    | 'max_streak'
    | 'seq_off'
    | 'max_dom'
    | 'fixed_dow';
  day?: number;
  dow?: string;
  actual?: number;
  expected?: number;
  hor?: string;
  shift?: string;
  emp?: string;
  members?: string[];
  days?: number[];
  detail?: string;
  severity?: 'conflict' | 'warning';
}

export interface ScheduleIssueFinding {
  title: string;
  detail: string;
  suggestion?: string;
}

export interface ScheduleIssuesAnalysis {
  summary: string;
  items: ScheduleIssueFinding[];
  fromAi: boolean;
}

export interface ScheduleIssuesReport {
  hasCells: boolean;
  items: ScheduleIssueFact[];
  signature: string;
}

export function collectScheduleIssues(scale: Scale, ym: string): ScheduleIssuesReport {
  const m = getMonthData(scale, ym);
  const D = dim(ym);
  const hasCells = scale.emps.some((e) => (m.cells[e.id] || []).some(Boolean));
  if (!hasCells || !scale.emps.length) {
    return { hasCells: false, items: [], signature: '' };
  }

  const [curY, curM] = ymv(nowK());
  const [targetY, targetM] = ymv(ym);
  const isCurrentMonth = targetY === curY && targetM === curM;
  const currentDay = isCurrentMonth ? new Date().getDate() : 1;

  const items: ScheduleIssueFact[] = [];
  const wk = scale.shifts.filter((s) => s.w && !s.x && (s.mn || 0) > 0);

  for (let d = 1; d <= D; d++) {
    const isPast = isCurrentMonth && d < currentDay;
    const isClosed = (m.closedDays || []).includes(d);
    const dw = dowOf(ym, d);
    const dowLabel = DW[dw];

    const workingCount = scale.emps.filter((e) => isW(scale, (m.cells[e.id] || [])[d - 1])).length;
    if (!isClosed && workingCount < m.min[dw]) {
      items.push({
        type: 'min_total',
        day: d,
        dow: dowLabel,
        actual: workingCount,
        expected: m.min[dw],
        severity: isPast ? 'warning' : 'conflict',
      });
    }

    if (!isClosed) {
      wk.forEach((s) => {
        const k = scale.emps.filter((e) => (m.cells[e.id] || [])[d - 1] === s.c).length;
        if (k < (s.mn || 0)) {
          items.push({
            type: 'min_shift',
            day: d,
            dow: dowLabel,
            shift: `${s.c} (${s.n})`,
            actual: k,
            expected: s.mn || 0,
            severity: isPast ? 'warning' : 'conflict',
          });
        }
      });
    }

    scale.hors.forEach((h) => {
      if ((h.mn || 0) > 0) {
        const k = scale.emps.filter(
          (e) => e.hor === h.c && isW(scale, (m.cells[e.id] || [])[d - 1]),
        ).length;
        if (!isClosed && k < h.mn) {
          items.push({
            type: 'min_hor',
            day: d,
            dow: dowLabel,
            hor: h.c,
            actual: k,
            expected: h.mn,
            severity: isPast ? 'warning' : 'conflict',
          });
        }
      }
    });

    ((m.xr && m.xr.noSame) || []).forEach((g) => {
      const offMembers: string[] = [];
      g.forEach((empId) => {
        const emp = scale.emps.find((e) => e.id === empId);
        if (!emp) return;
        const code = (m.cells[emp.id] || [])[d - 1] || '';
        if (code && !isW(scale, code)) {
          offMembers.push(`${emp.name} (${code})`);
        }
      });
      if (offMembers.length > 1) {
        items.push({
          type: 'no_same',
          day: d,
          dow: dowLabel,
          members: offMembers,
          severity: isPast ? 'warning' : 'conflict',
        });
      }
    });
  }

  scale.emps.forEach((emp) => {
    const r = m.cells[emp.id] || [];
    let run = 0;
    let streakStart = 1;
    let maxOverEnd = 0;
    let maxOverRun = 0;
    let maxOverLimit = 0;
    const seqDays: number[] = [];
    const domWorkDays: number[] = [];
    const fixedWorkDays: number[] = [];
    const fixedDows = new Set<number>();
    if (emp.fixed >= 0) fixedDows.add(emp.fixed);
    ((m.xr && m.xr.dow[emp.id]) || []).forEach((w) => fixedDows.add(w));

    for (let d = 1; d <= D; d++) {
      const isPast = isCurrentMonth && d < currentDay;
      const idx = d - 1;
      const code = r[idx] || '';
      const dw = dowOf(ym, d);
      const working = Boolean(code && isW(scale, code));

      if (isPast) continue;

      if (working) {
        if (run === 0) streakStart = d;
        run++;
        const lim = m.maxc || Math.max(1, segAt(m, d).w || 1);
        if (run > lim && run > maxOverRun) {
          maxOverRun = run;
          maxOverEnd = d;
          maxOverLimit = lim;
        }
        if (dw === 0) domWorkDays.push(d);
        if (fixedDows.has(dw)) fixedWorkDays.push(d);
      } else {
        run = 0;
        const isClosed = (m.closedDays || []).includes(d);
        const prevClosed = (m.closedDays || []).includes(d - 1);
        const sg = segAt(m, d);
        const maxOffs = Math.max(1, sg.o || 1);
        let offRun = 0;
        for (let k = idx; k >= 0; k--) {
          const cCode = r[k] || '';
          if (!cCode || isW(scale, cCode) || cCode === 'FE' || cCode === 'AF') break;
          offRun++;
        }
        const closed = new Set(m.closedDays || []);
        if (ym.endsWith('-12') && /natal|25\/12|dia\s*25|25 de dezembro/i.test(m.rtxt || '')) {
          closed.add(25);
        }
        if (ym.endsWith('-01') && /ano\s*novo|1º?\s*(?:de)?\s*janeiro/i.test(m.rtxt || '')) {
          closed.add(1);
        }
        let hasClosedNearby = false;
        for (let k = idx - offRun + 1; k <= idx; k++) {
          const dayNum = k + 1;
          if (closed.has(dayNum) || closed.has(dayNum - 1) || closed.has(dayNum + 1)) {
            hasClosedNearby = true;
            break;
          }
        }
        const isSeqViolation = !hasClosedNearby && ((m.pairs === false && maxOffs === 1 && offRun >= 2) || offRun > maxOffs);

        if (
          !isClosed &&
          !prevClosed &&
          isSeqViolation &&
          code &&
          code !== 'FE' &&
          code !== 'AF' &&
          r[idx - 1] &&
          !isW(scale, r[idx - 1]) &&
          r[idx - 1] !== 'FE' &&
          r[idx - 1] !== 'AF'
        ) {
          seqDays.push(d);
        }
      }
    }

    if (maxOverRun > 0) {
      items.push({
        type: 'max_streak',
        emp: emp.name,
        actual: maxOverRun,
        expected: maxOverLimit,
        days: [Math.max(1, maxOverEnd - maxOverRun + 1), maxOverEnd],
        detail: `${streakStart}`,
      });
    }
    if (seqDays.length > 0) {
      items.push({
        type: 'seq_off',
        emp: emp.name,
        days: seqDays,
      });
    }
    if (m.maxdom > 0 && domWorkDays.length > m.maxdom) {
      items.push({
        type: 'max_dom',
        emp: emp.name,
        actual: domWorkDays.length,
        expected: m.maxdom,
        days: domWorkDays,
      });
    }
    if (fixedWorkDays.length > 0) {
      items.push({
        type: 'fixed_dow',
        emp: emp.name,
        days: fixedWorkDays,
        detail: Array.from(fixedDows)
          .map((w) => DW[w])
          .join('/'),
      });
    }
  });

  const signature =
    items.length > 0 ? `${hsh(JSON.stringify(items))}:${items.length}` : 'clean';
  return { hasCells: true, items, signature };
}

export function buildFallbackScheduleIssuesAnalysis(
  report: ScheduleIssuesReport,
): ScheduleIssuesAnalysis {
  const items: ScheduleIssueFinding[] = report.items.map((it) => {
    switch (it.type) {
      case 'min_total':
        return {
          title: `Dia ${it.day} (${it.dow}) · Abaixo do mínimo em serviço`,
          detail: `${it.actual} em serviço para um mínimo de ${it.expected}.`,
        };
      case 'min_hor':
        return {
          title: `Dia ${it.day} (${it.dow}) · Horário ${it.hor} abaixo do mínimo`,
          detail: `${it.actual} trabalhando no horário ${it.hor} (mínimo ${it.expected}).`,
        };
      case 'min_shift':
        return {
          title: `Dia ${it.day} (${it.dow}) · Turno ${it.shift} abaixo do mínimo`,
          detail: `${it.actual} no turno (mínimo ${it.expected}).`,
        };
      case 'no_same':
        return {
          title: `Dia ${it.day} (${it.dow}) · Mesma seção ausente no mesmo dia`,
          detail: (it.members || []).join(', ') + ' não podem folgar juntos.',
        };
      case 'max_streak':
        return {
          title: `${it.emp} · ${it.actual} dias seguidos trabalhados`,
          detail: `Supera o limite de ${it.expected} dias (dias ${it.days?.[0]} a ${it.days?.[1]}).`,
        };
      case 'seq_off':
        return {
          title: `${it.emp} · Folgas em sequência`,
          detail: `Folgas seguidas no(s) dia(s): ${(it.days || []).join(', ')}.`,
        };
      case 'max_dom':
        return {
          title: `${it.emp} · Excesso de domingos trabalhados`,
          detail: `${it.actual} domingos trabalhados (máximo ${it.expected}): dias ${(it.days || []).join(', ')}.`,
        };
      case 'fixed_dow':
        return {
          title: `${it.emp} · Trabalhando na folga fixa (${it.detail})`,
          detail: `Dia(s): ${(it.days || []).join(', ')}.`,
        };
    }
  });

  return {
    summary: `Foram encontrado(s) ${report.items.length} apontamento(s) na escala atual.`,
    items,
    fromAi: false,
  };
}

export async function analyzeScheduleIssuesWithAi(params: {
  scale: Scale;
  ym: string;
  report: ScheduleIssuesReport;
  accessToken: string;
  signal?: AbortSignal;
}): Promise<ScheduleIssuesAnalysis> {
  const { scale, ym, report, accessToken, signal } = params;
  const fallback = buildFallbackScheduleIssuesAnalysis(report);
  if (!report.items.length || !accessToken) return fallback;

  const m = getMonthData(scale, ym);
  try {
    const res = await fetch('/api/ai-issues', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${accessToken}`,
      },
      body: JSON.stringify({
        scaleName: scale.name,
        ym,
        rulesText: m.rtxt || '',
        issues: report.items.slice(0, 60),
      }),
      signal,
    });
    if (!res.ok) return fallback;
    const payload = (await res.json().catch(() => ({}))) as {
      data?: { summary?: unknown; items?: unknown };
    };
    const raw = payload.data;
    if (!raw || typeof raw !== 'object') return fallback;
    const rawItems = Array.isArray(raw.items) ? raw.items : [];
    const parsedItems: ScheduleIssueFinding[] = rawItems
      .map((x): ScheduleIssueFinding | null => {
        const rec = x as Record<string, unknown>;
        const title = String(rec?.title || '').trim();
        const detail = String(rec?.detail || '').trim();
        const suggestion = String(rec?.suggestion || '').trim();
        if (!title && !detail) return null;
        return {
          title: title || 'Apontamento na escala',
          detail,
          suggestion: suggestion || undefined,
        };
      })
      .filter((x): x is ScheduleIssueFinding => Boolean(x));

    if (!parsedItems.length) return fallback;
    return {
      summary: String(raw.summary || fallback.summary).trim(),
      items: parsedItems,
      fromAi: true,
    };
  } catch {
    return fallback;
  }
}