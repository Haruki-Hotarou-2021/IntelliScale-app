import { useState } from 'react';
import type { AppState, Scale } from '../types/schedule';
import { getMonthData, peekQuota } from '../lib/engine';
import { DW } from '../lib/presets';
import { AttachmentBar } from './AttachmentBar';

interface TeamTabProps {
  state: AppState;
  scale: Scale;
  aiConfigured: boolean;
  unlimitedQuota?: boolean;
  teamFiles: File[];
  onAddTeamFiles: (files: File[]) => void;
  onRemoveTeamFile: (idx: number) => void;
  onAiRegisterTeam: () => Promise<void>;
  onMutate: () => void;
  onToast?: (msg: string) => void;
}

export function TeamTab({
  state,
  scale,
  aiConfigured,
  unlimitedQuota,
  teamFiles,
  onAddTeamFiles,
  onRemoveTeamFile,
  onAiRegisterTeam,
  onMutate,
  onToast,
}: TeamTabProps) {
  const [newEmpName, setNewEmpName] = useState('');
  const [busyAi, setBusyAi] = useState(false);

  const m = getMonthData(scale, state.ym);
  const wk = scale.shifts.filter((s) => s.w && !s.x);
  const q = peekQuota(state);

  const handleRegister = async () => {
    setBusyAi(true);
    try {
      await onAiRegisterTeam();
    } finally {
      setBusyAi(false);
    }
  };

  return (
    <>
      <div className="card">
        <h3>Cadastrar com texto ou arquivo</h3>
        <p className="mu">
          Digite os nomes do seu jeito, com horários e folgas. Ex.: “Ana, Bruno e Carla entram às
          07:00; Ana folga aos domingos; Diego e Eva não folgam no mesmo dia”.
        </p>
        <textarea
          rows={4}
          placeholder="Digite aqui os funcionários e o que mais precisar…"
          style={{ width: '100%' }}
          value={state.ttxt || ''}
          onChange={(e) => {
            state.ttxt = e.target.value;
            onMutate();
          }}
          onPaste={(e) => {
            const pastedFiles = Array.from(e.clipboardData?.files || []);
            if (pastedFiles.length > 0) {
              e.preventDefault();
              onAddTeamFiles(pastedFiles);
            }
          }}
        />
        <AttachmentBar
          files={teamFiles}
          onAddFiles={onAddTeamFiles}
          onRemoveFile={onRemoveTeamFile}
          onToast={onToast}
        />
        <div className="row" style={{ marginTop: 8 }}>
          <button type="button" className="p" onClick={handleRegister} disabled={busyAi}>
            {busyAi ? 'Lendo…' : 'Cadastrar'}
          </button>
        </div>
        <p className="mu" style={{ marginBottom: 0 }}>
          {!aiConfigured
            ? 'Cadastro automático por texto ou arquivo indisponível no momento.'
            : unlimitedQuota
              ? 'Cadastros automáticos ilimitados nesta conta.'
              : `${Math.max(0, 10 - (q.t || 0))} de 10 cadastros automáticos restantes neste mês.`}
        </p>
      </div>

      <details open>
        <summary className="mu" style={{ cursor: 'pointer', marginBottom: 8 }}>
          Lista de funcionários ({scale.emps.length})
        </summary>

        <div className="card">
          <h3>Funcionários</h3>
          {scale.emps.map((emp, i) => (
            <div key={emp.id} style={{ marginBottom: 8 }}>
              <div className="row">
                <input
                  value={emp.name}
                  onChange={(e) => {
                    emp.name = e.target.value;
                    onMutate();
                  }}
                />
                <select
                  value={emp.fixed}
                  onChange={(e) => {
                    emp.fixed = +e.target.value;
                    onMutate();
                  }}
                >
                  <option value={-1}>Sem folga fixa</option>
                  {DW.map((d, j) => (
                    <option key={j} value={j}>
                      Folga fixa: {d}
                    </option>
                  ))}
                </select>
                {scale.hors.length > 0 && (
                  <select
                    value={emp.hor || ''}
                    onChange={(e) => {
                      emp.hor = e.target.value;
                      onMutate();
                    }}
                  >
                    <option value="">Sem horário</option>
                    {scale.hors.map((x) => (
                      <option key={x.c} value={x.c}>
                        {x.c} · {x.n}
                      </option>
                    ))}
                  </select>
                )}
                {scale.cxs.on ? (
                  <>
                    <input
                      type="number"
                      min={1}
                      value={emp.cxf || ''}
                      placeholder="Caixa fixo"
                      style={{ width: 96 }}
                      onChange={(e) => {
                        const n = parseInt(e.target.value, 10);
                        emp.cxf = Number.isFinite(n) && n > 0 ? n : '';
                        onMutate();
                      }}
                    />
                    <select
                      value={emp.cxo || ''}
                      onChange={(e) => {
                        emp.cxo = e.target.value;
                        onMutate();
                      }}
                    >
                      <option value="">Todos os caixas</option>
                      <option value="R">Só rápidos</option>
                      <option value="N">Sem rápidos</option>
                      <option value="X">Sem caixa</option>
                    </select>
                  </>
                ) : null}
                <button
                  type="button"
                  onClick={() => {
                    const removed = scale.emps.splice(i, 1)[0];
                    if (removed) {
                      delete m.cells[removed.id];
                      delete m.locks[removed.id];
                      if (m.cx) delete m.cx[removed.id];
                      if (m.cxl) delete m.cxl[removed.id];
                      if (m.xr?.dow) delete m.xr.dow[removed.id];
                    }
                    onMutate();
                  }}
                >
                  🗑
                </button>
              </div>

              {wk.length > 1 && (
                <div className="row mu">
                  Funções:{' '}
                  {wk.map((s) => {
                    const checked = (emp.cods || []).includes(s.c);
                    return (
                      <label key={s.c} style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={(e) => {
                            emp.cods = emp.cods || [];
                            if (e.target.checked) {
                              if (!emp.cods.includes(s.c)) emp.cods.push(s.c);
                            } else {
                              emp.cods = emp.cods.filter((x) => x !== s.c);
                            }
                            onMutate();
                          }}
                        />
                        {s.c}
                      </label>
                    );
                  })}{' '}
                  <span>(nenhuma = todas)</span>
                </div>
              )}
            </div>
          ))}

          <div className="row">
            <input
              placeholder="Novo funcionário"
              value={newEmpName}
              onChange={(e) => setNewEmpName(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  const v = newEmpName.trim();
                  if (v) {
                    scale.emps.push({ id: state.nid++, name: v, fixed: -1 });
                    setNewEmpName('');
                    onMutate();
                  }
                }
              }}
            />
            <button
              type="button"
              className="p"
              onClick={() => {
                const v = newEmpName.trim();
                if (v) {
                  scale.emps.push({ id: state.nid++, name: v, fixed: -1 });
                  setNewEmpName('');
                  onMutate();
                }
              }}
            >
              Adicionar
            </button>
          </div>
        </div>
      </details>
    </>
  );
}
