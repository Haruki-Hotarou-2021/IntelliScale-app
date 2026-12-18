import { useEffect, useState } from 'react';
import type { AppState, Candidate, Scale } from '../types/schedule';
import {
  analyzeScheduleIssuesWithAi,
  assignCx,
  buildCsv,
  buildFallbackScheduleIssuesAnalysis,
  collectScheduleIssues,
  cxT,
  dim,
  dowOf,
  getMonthData,
  handleCellClick,
  isW,
  sh,
  statRow,
  type ScheduleIssuesAnalysis,
} from '../lib/engine';
import { DW } from '../lib/presets';
import { EmployeeCalendarModal } from './EmployeeCalendarModal';

const issuesAnalysisCache = new Map<string, ScheduleIssuesAnalysis>();

interface ScheduleTabProps {
  state: AppState;
  scale: Scale;
  cands: Candidate[];
  sel: number;
  brush: string;
  cxv: string;
  aiConfigured: boolean;
  onGetToken: () => Promise<string>;
  onBrushChange: (v: string) => void;
  onCxvChange: (v: string) => void;
  onMonthChange: (ym: string) => void;
  onGenerate: () => void;
  onPickCandidate: (idx: number) => void;
  onMutate: () => void;
  onToast: (msg: string) => void;
}

export function ScheduleTab({
  state,
  scale,
  cands,
  sel,
  brush,
  cxv,
  aiConfigured,
  onGetToken,
  onBrushChange,
  onCxvChange,
  onMonthChange,
  onGenerate,
  onPickCandidate,
  onMutate,
  onToast,
}: ScheduleTabProps) {
  const [calendarEmpId, setCalendarEmpId] = useState<number | null>(null);
  const [analysisState, setAnalysisState] = useState<{
    key: string;
    data: ScheduleIssuesAnalysis;
  } | null>(null);
  const [loadingIssuesKey, setLoadingIssuesKey] = useState('');
  const [refreshNonce, setRefreshNonce] = useState(0);

  const m = getMonthData(scale, state.ym);
  const D = dim(state.ym);
  const wk = scale.shifts.filter((s) => s.w && !s.x);
  const hasHors = scale.hors.length > 0;
  const calendarEmp =
    calendarEmpId !== null ? scale.emps.find((e) => e.id === calendarEmpId) || null : null;

  const issuesReport = collectScheduleIssues(scale, state.ym);
  const cacheKey = issuesReport.items.length
    ? `${scale.id}:${state.ym}:${issuesReport.signature}`
    : '';

  useEffect(() => {
    if (!cacheKey || !issuesReport.items.length || !aiConfigured) return;
    const cached = issuesAnalysisCache.get(cacheKey);
    if (cached) {
      setAnalysisState({ key: cacheKey, data: cached });
      return;
    }

    let cancelled = false;
    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      if (cancelled) return;
      setLoadingIssuesKey(cacheKey);
      try {
        const token = await onGetToken();
        if (cancelled) return;
        const result = await analyzeScheduleIssuesWithAi({
          scale,
          ym: state.ym,
          report: issuesReport,
          accessToken: token,
          signal: controller.signal,
        });
        if (cancelled) return;
        issuesAnalysisCache.set(cacheKey, result);
        if (issuesAnalysisCache.size > 20) {
          const firstKey = issuesAnalysisCache.keys().next().value;
          if (firstKey) issuesAnalysisCache.delete(firstKey);
        }
        setAnalysisState({ key: cacheKey, data: result });
      } finally {
        if (!cancelled) setLoadingIssuesKey('');
      }
    }, 350);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
      controller.abort();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cacheKey, aiConfigured, refreshNonce]);

  const activeAnalysis: ScheduleIssuesAnalysis | null = issuesReport.items.length
    ? analysisState?.key === cacheKey
      ? analysisState.data
      : issuesAnalysisCache.get(cacheKey) || buildFallbackScheduleIssuesAnalysis(issuesReport)
    : null;
  const analyzingNow = Boolean(cacheKey) && loadingIssuesKey === cacheKey;

  const copyCsv = () => {
    const s = buildCsv(scale, state.ym);
    const ok = () => onToast('CSV copiado');
    const fb = (text: string) => {
      const a = document.createElement('textarea');
      a.value = text;
      document.body.appendChild(a);
      a.select();
      try {
        document.execCommand('copy');
        ok();
      } catch {
        onToast('Não foi possível copiar');
      }
      a.remove();
    };
    try {
      navigator.clipboard.writeText(s).then(ok, () => fb(s));
    } catch {
      fb(s);
    }
  };

  return (
    <>
      <div className="card">
        <div className="row">
          <input
            type="month"
            value={state.ym}
            onChange={(e) => {
              if (e.target.value) onMonthChange(e.target.value);
            }}
          />
          <button type="button" className="p" onClick={onGenerate}>
            ⚙️ Gerar escala
          </button>
        </div>

        <details>
          <summary className="mu" style={{ cursor: 'pointer' }}>
            Ferramentas de edição
          </summary>
          <div className="row" style={{ marginTop: 8 }}>
            <button type="button" onClick={copyCsv}>
              Copiar CSV
            </button>
            <button
              type="button"
              onClick={() => {
                m.locks = {};
                onMutate();
              }}
            >
              Limpar travas
            </button>
          </div>
          <div className="row">
            <span className="mu">Pincel:</span>
            <select value={brush} onChange={(e) => onBrushChange(e.target.value)}>
              <option value="">Alternar ao tocar</option>
              {scale.shifts.map((s) => (
                <option key={s.c} value={s.c}>
                  {s.c} · {s.n}
                </option>
              ))}
              <option value="_u">Destravar célula</option>
              {scale.cxs.on ? <option value="_cx">Definir caixa nº →</option> : null}
            </select>
            {scale.cxs.on ? (
              <>
                <input
                  value={cxv}
                  onChange={(e) => onCxvChange(e.target.value)}
                  placeholder="Caixa"
                  style={{ width: 70 }}
                />
                <button
                  type="button"
                  onClick={() => {
                    assignCx(scale, m, D);
                    onMutate();
                  }}
                >
                  Redistribuir caixas
                </button>
              </>
            ) : null}
          </div>
        </details>

        {cands.length > 0 && (
          <>
            <div className="mu" style={{ marginTop: 8 }}>
              Escalas sugeridas: a 1ª é a melhor
            </div>
            <div className="chips" style={{ marginTop: 6 }}>
              {cands.map((c, i) => (
                <button
                  key={i}
                  type="button"
                  onClick={() => onPickCandidate(i)}
                  className={i === sel ? 'on' : ''}
                >
                  Opção {i + 1}
                  {c.fa ? ` ⚠ ${c.fa} falta(s)` : ' ✓'}
                </button>
              ))}
            </div>
          </>
        )}

        <p className="mu" style={{ marginTop: 8, marginBottom: 0 }}>
          Células editadas manualmente ficam travadas (•) e são mantidas ao gerar de novo.
        </p>
      </div>

      <div className="wrap">
        <table className="escala-table">
          <thead>
            <tr>
              <th className="n">Nome</th>
              {hasHors && <th>HOR</th>}
              {Array.from({ length: D }, (_, idx) => {
                const d = idx + 1;
                const w = dowOf(state.ym, d);
                const isSg = m.seg.some((s) => s.a === d && d > 1);
                return (
                  <th key={d} className={`${w ? '' : 'dom'} ${isSg ? 'sg' : ''}`}>
                    {d}
                    <br />
                    <small>{DW[w][0]}</small>
                  </th>
                );
              })}
              <th>Folgas</th>
              <th>Seq.</th>
            </tr>
          </thead>
          <tbody>
            {scale.emps.map((emp) => {
              const r = m.cells[emp.id] || Array(D).fill('');
              const st = statRow(scale, m, r);
              return (
                <tr key={emp.id}>
                  <td className="n">
                    <button
                      type="button"
                      className="emp-name-btn"
                      title="Ver calendário do funcionário"
                      onClick={() => setCalendarEmpId(emp.id)}
                    >
                      {emp.name}
                    </button>
                  </td>
                  {hasHors && (
                    <td>
                      <b>{emp.hor || ''}</b>
                    </td>
                  )}
                  {Array.from({ length: D }, (_, idx) => {
                    const d = idx + 1;
                    const c = r[d - 1] || '';
                    const s = sh(scale, c);
                    const lk = (m.locks[emp.id] || {})[d - 1];
                    const cx =
                      scale.cxs.on && s && s.w ? ((m.cx || {})[emp.id] || [])[d - 1] || '' : '';
                    const rp = cx && cxT(scale, cx) === 'R';
                    const isSg = m.seg.some((g) => g.a === d && d > 1);
                    return (
                      <td
                        key={d}
                        className={`c ${isSg ? 'sg' : ''}`}
                        style={{
                          background: rp ? '#ffd699' : s ? s.col : 'transparent',
                          color: rp || s ? '#222' : 'var(--fg)',
                        }}
                        onClick={() => {
                          handleCellClick(scale, state.ym, emp.id, d, brush, cxv);
                          onMutate();
                        }}
                      >
                        {cx || c}
                        {lk ? <i /> : null}
                      </td>
                    );
                  })}
                  <td>{st.off}</td>
                  <td className={st.bad ? 'bad' : ''}>{st.mx}</td>
                </tr>
              );
            })}

            <tr>
              <td className="n">Em serviço</td>
              {hasHors && <td />}
              {Array.from({ length: D }, (_, idx) => {
                const d = idx + 1;
                const w = dowOf(state.ym, d);
                const c = scale.emps.filter((e) =>
                  isW(scale, (m.cells[e.id] || [])[d - 1]),
                ).length;
                const b = c < m.min[w];
                return (
                  <td key={d} className={b ? 'bad' : ''}>
                    {c}
                  </td>
                );
              })}
              <td />
              <td />
            </tr>

            {wk.length > 1 &&
              wk.map((s) => (
                <tr key={s.c}>
                  <td className="n" title={s.n}>
                    {s.c}
                  </td>
                  {hasHors && <td />}
                  {Array.from({ length: D }, (_, idx) => {
                    const d = idx + 1;
                    const k = scale.emps.filter(
                      (e) => (m.cells[e.id] || [])[d - 1] === s.c,
                    ).length;
                    const b = k < (s.mn || 0);
                    return (
                      <td key={d} className={b ? 'bad' : ''}>
                        {k}
                      </td>
                    );
                  })}
                  <td />
                  <td />
                </tr>
              ))}

            {scale.hors.map((x) => (
              <tr key={x.c}>
                <td className="n">{x.c}</td>
                <td />
                {Array.from({ length: D }, (_, idx) => {
                  const d = idx + 1;
                  const k = scale.emps.filter(
                    (e) => e.hor === x.c && isW(scale, (m.cells[e.id] || [])[d - 1]),
                  ).length;
                  const b = k < (x.mn || 0);
                  return (
                    <td key={d} className={b ? 'bad' : ''}>
                      {k}
                    </td>
                  );
                })}
                <td />
                <td />
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {issuesReport.hasCells && (
        <>
          {(() => {
            const conflictItems = issuesReport.items.filter((it) => it.severity !== 'warning');
            const warningItems = issuesReport.items.filter((it) => it.severity === 'warning');

            return (
              <>
                {conflictItems.length > 0 && (
                  <div
                    className="card"
                    style={{
                      marginTop: 10,
                      borderLeft: '3px solid var(--bad)',
                    }}
                  >
                    <div className="row" style={{ justifyContent: 'space-between', marginBottom: 6 }}>
                      <span className="bad">
                        ⚠️ Faltas e conflitos na escala ({conflictItems.length})
                      </span>
                      {aiConfigured && (
                        <button
                          type="button"
                          disabled={analyzingNow}
                          style={{ minHeight: 28, padding: '3px 9px', fontSize: 12 }}
                          onClick={() => {
                            if (cacheKey) issuesAnalysisCache.delete(cacheKey);
                            setRefreshNonce((n) => n + 1);
                          }}
                        >
                          {analyzingNow ? 'Analisando…' : 'Atualizar apontamentos'}
                        </button>
                      )}
                    </div>
                    <p className="mu" style={{ margin: '0 0 8px' }}>
                      {analyzingNow && (!activeAnalysis || !activeAnalysis.fromAi)
                        ? 'Analisando faltas e possíveis ajustes…'
                        : activeAnalysis?.summary || 'Apontamentos de conflitos encontrados.'}
                    </p>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                      {conflictItems.map((item, idx) => {
                        const finding = activeAnalysis?.items[idx];
                        return (
                          <div
                            key={idx}
                            style={{
                              borderTop: idx > 0 ? '1px solid var(--bd)' : undefined,
                              paddingTop: idx > 0 ? 6 : 0,
                              fontSize: 13,
                            }}
                          >
                            <div style={{ fontWeight: 600 }}>{finding?.title || `Dia ${item.day || ''} · ${item.type}`}</div>
                            <div className="mu" style={{ marginTop: 2 }}>
                              {finding?.detail || `Apontamento tipo ${item.type}`}
                            </div>
                            {finding?.suggestion && (
                              <div style={{ color: 'var(--ac)', fontSize: 12, marginTop: 2 }}>
                                Sugestão: {finding.suggestion}
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}

                {warningItems.length > 0 && (
                  <div
                    className="card"
                    style={{
                      marginTop: 10,
                      borderLeft: '3px solid #3b82f6',
                    }}
                  >
                    <div className="row" style={{ justifyContent: 'space-between', marginBottom: 6 }}>
                      <span style={{ color: '#3b82f6', fontWeight: 600 }}>
                        ℹ️ Avisos de dias anteriores ({warningItems.length})
                      </span>
                    </div>
                    <p className="mu" style={{ margin: '0 0 8px' }}>
                      Dias anteriores ao atual mantidos da escala original (registrados como aviso, sem contar como falta).
                    </p>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                      {warningItems.map((item, idx) => (
                        <div
                          key={idx}
                          style={{
                            borderTop: idx > 0 ? '1px solid var(--bd)' : undefined,
                            paddingTop: idx > 0 ? 6 : 0,
                            fontSize: 13,
                          }}
                        >
                          <div style={{ fontWeight: 600 }}>Dia {item.day} ({item.dow}) · Aviso</div>
                          <div className="mu" style={{ marginTop: 2 }}>
                            {item.detail || `Registro anterior ao dia atual.`}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {conflictItems.length === 0 && warningItems.length === 0 && (
                  <p className="mu" style={{ marginTop: 8 }}>
                    ✓ Cobertura mínima e regras respeitadas em todos os dias.
                  </p>
                )}
              </>
            );
          })()}
        </>
      )}
      <p className="mu">
        Regimes do mês: {m.seg.map((s) => `dias ${s.a}–${s.b}: ${s.w}×${s.o}`).join(' · ')}
      </p>
      <p className="mu">
        Legenda:{' '}
        {scale.shifts.map((s, idx) => (
          <span key={s.c}>
            {idx > 0 ? ' · ' : ''}
            <b>{s.c}</b> {s.n}
            {s.h ? ` (${s.h})` : ''}
          </span>
        ))}
      </p>

      {calendarEmp && (
        <EmployeeCalendarModal
          emp={calendarEmp}
          scale={scale}
          monthData={m}
          ym={state.ym}
          onClose={() => setCalendarEmpId(null)}
        />
      )}
    </>
  );
}
