import { useState } from 'react';
import type { AppState, Scale, TabId } from '../types/schedule';
import {
  applyCandidateToScale,
  generateCandidates,
  importPastedSchedule,
  normalizeScale,
  seedAdd,
} from '../lib/engine';
import { allocateScaleId, OFF, PRE } from '../lib/presets';

interface ScalesTabProps {
  state: AppState;
  scale: Scale;
  onSwitchScale: (idx: number) => void;
  onSwitchTab: (tab: TabId) => void;
  onClearCands: () => void;
  onMutate: () => void;
  onToast: (msg: string) => void;
}

export function ScalesTab({
  state,
  scale,
  onSwitchScale,
  onSwitchTab,
  onClearCands,
  onMutate,
  onToast,
}: ScalesTabProps) {
  const [newName, setNewName] = useState('');
  const [presetKey, setPresetKey] = useState(Object.keys(PRE)[0]);
  const [pasteTxt, setPasteTxt] = useState('');

  const handleGenAll = () => {
    state.scales.forEach((sc) => {
      normalizeScale(sc);
      if (sc.emps.length) {
        const list = generateCandidates(sc, state.ym, state.nopt || 5);
        if (list[0]) applyCandidateToScale(sc, state.ym, list[0]);
      }
    });
    onClearCands();
    onMutate();
    onToast('Escalas geradas para ' + state.ym);
  };

  return (
    <>
      <div className="card">
        <h3>Escalas / setores</h3>
        {state.scales.map((c, i) => (
          <div key={c.id} className="row">
            <input
              value={c.name}
              onChange={(e) => {
                c.name = e.target.value;
                onMutate();
              }}
            />
            <select
              value={c.role || ''}
              onChange={(e) => {
                c.role = e.target.value;
                onMutate();
              }}
            >
              <option value="">Domingo: ignorar</option>
              <option value="op">Operadoras</option>
              <option value="em">Embaladores</option>
            </select>
            <button
              type="button"
              onClick={() => {
                if (state.scales.length > 1) {
                  state.scales.splice(i, 1);
                  const nextCur =
                    state.cur === i
                      ? Math.max(0, i - 1)
                      : state.cur > i
                        ? state.cur - 1
                        : state.cur;
                  onSwitchScale(Math.min(nextCur, state.scales.length - 1));
                }
              }}
            >
              🗑
            </button>
          </div>
        ))}
        <div className="row">
          <button type="button" className="p" onClick={handleGenAll}>
            ⚙️ Gerar todas as escalas do mês
          </button>
          <button
            type="button"
            onClick={() => {
              seedAdd(state);
              onMutate();
              onToast('Equipes carregadas');
            }}
          >
            Carregar equipes do Econômico
          </button>
        </div>
      </div>

      <div className="card">
        <h3>Nova escala</h3>
        <div className="row">
          <input
            placeholder="Nome (ex.: Caixas manhã)"
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
          />
          <select value={presetKey} onChange={(e) => setPresetKey(e.target.value)}>
            {Object.keys(PRE).map((k) => (
              <option key={k} value={k}>
                {PRE[k].label}
              </option>
            ))}
          </select>
          <button
            type="button"
            className="p"
            onClick={() => {
              const p = PRE[presetKey];
              const nm = newName.trim() || p.label;
              const tuples = p.workShifts.concat(p.offShifts || OFF);
              state.scales.push({
                id: allocateScaleId(),
                name: nm,
                emps: Array.from({ length: 6 }, (_, idx) => ({
                  id: state.nid++,
                  name: 'Func ' + (idx + 1),
                  fixed: -1,
                })),
                months: {},
                reg: p.reg ? { ...p.reg } : undefined,
                cxs: p.cxs
                  ? { ...p.cxs }
                  : { on: 0, tot: 31, rap: '', pref: '', minr: 0 },
                hors: (p.hors || []).map((a) => ({ c: a[0], n: a[1], mn: a[2] })),
                shifts: tuples.map((a) => ({
                  c: a[0],
                  n: a[1],
                  h: a[2],
                  w: a[3],
                  mn: a[4],
                  col: a[5],
                  x: a[6] || 0,
                })),
              });
              setNewName('');
              onSwitchScale(state.scales.length - 1);
              onSwitchTab('e');
            }}
          >
            Criar
          </button>
        </div>
        <p className="mu" style={{ marginBottom: 0 }}>
          Cada escala tem sua própria equipe, turnos, horários e regras. O modelo já traz as
          funções e horários típicos; depois ajuste tudo nas abas Turnos e Equipe. Para a mesma
          equipe alternar entre Caixa, Caixa rápido e Embalador, ponha todas as funções na mesma
          escala.
        </p>
      </div>

      <div className="card">
        <h3>Importar escala colada</h3>
        <p className="mu">
          Cole uma pessoa por linha, como na planilha: NOME HORÁRIO T T F T… Vale para o mês
          selecionado, na escala atual. Pessoas novas são criadas; as células importadas ficam
          travadas.
        </p>
        <textarea
          rows={6}
          style={{ width: '100%', font: '12px monospace' }}
          value={pasteTxt}
          onChange={(e) => setPasteTxt(e.target.value)}
        />
        <div className="row" style={{ marginTop: 8 }}>
          <button
            type="button"
            className="p"
            onClick={() => {
              if (!pasteTxt.trim()) {
                onToast('Cole os dados da escala para importar.');
                return;
              }
              const n = importPastedSchedule(state, scale, pasteTxt);
              setPasteTxt('');
              onClearCands();
              onSwitchTab('e');
              onMutate();
              onToast(`${n} funcionário(s) importado(s)`);
            }}
          >
            Importar
          </button>
        </div>
      </div>
    </>
  );
}
