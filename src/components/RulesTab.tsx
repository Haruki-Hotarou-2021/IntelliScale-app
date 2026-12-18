import { useState } from 'react';
import type { AppState, Scale, TabId } from '../types/schedule';
import { dim, getMonthData, peekQuota } from '../lib/engine';
import { DW } from '../lib/presets';
import { AttachmentBar } from './AttachmentBar';

interface RulesTabProps {
  state: AppState;
  scale: Scale;
  aiConfigured: boolean;
  unlimitedQuota?: boolean;
  ruleFiles: File[];
  onAddRuleFiles: (files: File[]) => void;
  onRemoveRuleFile: (idx: number) => void;
  onGenerateWithRules: () => Promise<void>;
  onSwitchTab: (tab: TabId) => void;
  onHelp: () => void;
  onMutate: () => void;
  onToast?: (msg: string) => void;
}

export function RulesTab({
  state,
  scale,
  aiConfigured,
  unlimitedQuota,
  ruleFiles,
  onAddRuleFiles,
  onRemoveRuleFile,
  onGenerateWithRules,
  onSwitchTab,
  onHelp,
  onMutate,
  onToast,
}: RulesTabProps) {
  const [nsd, setNsd] = useState(14);
  const [nsw, setNsw] = useState(5);
  const [nso, setNso] = useState(2);
  const [busyGen, setBusyGen] = useState(false);

  const safeInt = (v: string, min = 0) => {
    const n = parseInt(v, 10);
    return Number.isFinite(n) ? Math.max(min, n) : min;
  };

  const m = getMonthData(scale, state.ym);
  const X = scale.cxs;
  const q = peekQuota(state);
  const D = dim(state.ym);

  const handleGenerate = async () => {
    setBusyGen(true);
    try {
      await onGenerateWithRules();
    } finally {
      setBusyGen(false);
    }
  };

  return (
    <>
      <div className="card">
        <h3>Regras da escala</h3>
        <p className="mu">
          Escreva do seu jeito, uma por linha. Ex.: “Ana e Bruno não podem folgar no mesmo dia”,
          “Carla folga sempre aos domingos”, “do dia 14 em diante é 5x2”, “Diego de férias do dia
          10 ao 20”.
        </p>
        <textarea
          rows={5}
          placeholder="Digite suas regras aqui…"
          style={{ width: '100%' }}
          value={m.rtxt || ''}
          onChange={(e) => {
            m.rtxt = e.target.value;
            onMutate();
          }}
          onPaste={(e) => {
            const pastedFiles = Array.from(e.clipboardData?.files || []);
            if (pastedFiles.length > 0) {
              e.preventDefault();
              onAddRuleFiles(pastedFiles);
            }
          }}
        />
        <AttachmentBar
          files={ruleFiles}
          onAddFiles={onAddRuleFiles}
          onRemoveFile={onRemoveRuleFile}
          onToast={onToast}
        />
        <div className="row" style={{ marginTop: 8 }}>
          <label className="mu" style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
            Opções por geração{' '}
            <select
              value={state.nopt || 5}
              onChange={(e) => {
                state.nopt = +e.target.value;
                onMutate();
              }}
            >
              {[5, 6, 7, 8, 9, 10].map((n) => (
                <option key={n} value={n}>
                  {n}
                </option>
              ))}
            </select>
          </label>
          <button type="button" className="p" onClick={handleGenerate} disabled={busyGen}>
            {busyGen ? 'Gerando…' : '✨ Gerar escala'}
          </button>
        </div>

        <p className="mu">
          {!aiConfigured
            ? 'Leitura automática de regras escritas indisponível no momento.'
            : unlimitedQuota
              ? 'Interpretações de regras ilimitadas nesta conta.'
              : `${Math.max(0, 5 - (q.n || 0))} de 5 interpretações de regras restantes neste mês. Só usa uma quando as regras escritas mudam.`}
        </p>

        {((m.rsum && m.rsum.length > 0) || m.baseLabel) && (
          <>
            <p className="mu">Regras aplicadas:</p>
            <div className="chips">
              {m.baseLabel && (
                <span
                  className="mu"
                  style={{
                    border: '1px solid var(--ac)',
                    borderRadius: 14,
                    padding: '3px 9px',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 6,
                  }}
                >
                  Base: {m.baseLabel}
                  <button
                    type="button"
                    aria-label="Remover escala base"
                    onClick={() => {
                      delete m.base;
                      delete m.baseLabel;
                      onMutate();
                    }}
                    style={{
                      border: 'none',
                      background: 'transparent',
                      padding: 0,
                      minHeight: 0,
                      fontSize: 12,
                      lineHeight: 1,
                    }}
                  >
                    ✕
                  </button>
                </span>
              )}
              {(m.rsum || [])
                .filter((x) => !x.startsWith('Base: '))
                .map((x, idx) => (
                  <span
                    key={idx}
                    className="mu"
                    style={{
                      border: '1px solid var(--bd)',
                      borderRadius: 14,
                      padding: '3px 9px',
                    }}
                  >
                    {x}
                  </span>
                ))}
            </div>
          </>
        )}
      </div>

      <details>
        <summary className="mu" style={{ cursor: 'pointer', marginBottom: 8 }}>
          Ajustes e ferramentas (avançado)
        </summary>
        <div className="row" style={{ marginTop: 8 }}>
          <button type="button" onClick={() => onSwitchTab('t')}>
            Turnos e horários
          </button>
          <button type="button" onClick={() => onSwitchTab('x')}>
            Setores e escalas
          </button>
          <button type="button" onClick={() => onSwitchTab('d')}>
            Escala de domingo
          </button>
          <button type="button" onClick={onHelp}>
            Ver tutorial
          </button>
        </div>

        <div className="card">
          <h3>Regimes do mês</h3>
          <p className="mu">
            Cada faixa de dias tem seu regime: trabalha X dias e folga Y (ex.: 6×1, 5×2).
          </p>
          {m.seg.map((s, i) => (
            <div key={i} className="row">
              Dias{' '}
              <input
                type="number"
                min={1}
                max={D}
                value={s.a}
                onChange={(e) => {
                  s.a = safeInt(e.target.value, 1);
                  onMutate();
                }}
              />{' '}
              a{' '}
              <input
                type="number"
                min={1}
                max={D}
                value={s.b}
                onChange={(e) => {
                  s.b = safeInt(e.target.value, 1);
                  onMutate();
                }}
              />{' '}
              · trabalha{' '}
              <input
                type="number"
                min={1}
                value={s.w}
                onChange={(e) => {
                  s.w = safeInt(e.target.value, 1);
                  onMutate();
                }}
              />{' '}
              folga{' '}
              <input
                type="number"
                min={1}
                value={s.o}
                onChange={(e) => {
                  s.o = safeInt(e.target.value, 1);
                  onMutate();
                }}
              />
              <button
                type="button"
                onClick={() => {
                  if (m.seg.length > 1) {
                    if (i > 0) m.seg[i - 1].b = m.seg[i].b;
                    else m.seg[1].a = 1;
                    m.seg.splice(i, 1);
                    onMutate();
                  }
                }}
              >
                🗑
              </button>
            </div>
          ))}
          <div className="row">
            <span className="mu">Mudar regime a partir do dia</span>
            <input
              type="number"
              min={2}
              max={D}
              value={nsd}
              onChange={(e) => setNsd(safeInt(e.target.value, 1))}
            />
            <input
              type="number"
              min={1}
              value={nsw}
              onChange={(e) => setNsw(safeInt(e.target.value, 1))}
            />
            <b>×</b>
            <input
              type="number"
              min={1}
              value={nso}
              onChange={(e) => setNso(safeInt(e.target.value, 1))}
            />
            <button
              type="button"
              className="p"
              onClick={() => {
                if (nsd > 1 && nsd <= D && nsw > 0 && nso > 0) {
                  const s = m.seg.find((g) => nsd > g.a && nsd <= g.b);
                  if (s) {
                    const nb = s.b;
                    s.b = nsd - 1;
                    m.seg.splice(m.seg.indexOf(s) + 1, 0, { a: nsd, b: nb, w: nsw, o: nso });
                    onMutate();
                  }
                }
              }}
            >
              Aplicar
            </button>
          </div>
        </div>

        <div className="card">
          <h3>Mínimo de pessoas trabalhando por dia</h3>
          <div className="row">
            {DW.map((d, i) => (
              <label key={d} className="mu">
                {d}
                <br />
                <input
                  type="number"
                  min={0}
                  value={m.min[i]}
                  onChange={(e) => {
                    m.min[i] = safeInt(e.target.value, 0);
                    onMutate();
                  }}
                />
              </label>
            ))}
          </div>
        </div>

        <div className="card">
          <h3>Regras extras</h3>
          <div className="row">
            <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
              Máx. dias seguidos (0 = usar o regime){' '}
              <input
                type="number"
                min={0}
                value={m.maxc}
                onChange={(e) => {
                  m.maxc = safeInt(e.target.value, 0);
                  onMutate();
                }}
              />
            </label>
          </div>
          <div className="row">
            <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
              Máx. domingos trabalhados por pessoa (0 = sem limite){' '}
              <input
                type="number"
                min={0}
                value={m.maxdom}
                onChange={(e) => {
                  m.maxdom = safeInt(e.target.value, 0);
                  onMutate();
                }}
              />
            </label>
          </div>
          <div className="row">
            <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
              <input
                type="checkbox"
                checked={m.pairs}
                onChange={(e) => {
                  m.pairs = e.target.checked;
                  onMutate();
                }}
              />
              Preferir folgas seguidas (em regimes com 2+ folgas)
            </label>
          </div>
          <div className="row">
            <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
              <input
                type="checkbox"
                checked={m.rot !== false}
                onChange={(e) => {
                  m.rot = e.target.checked;
                  onMutate();
                }}
              />
              Rodízio de funções (alterna Caixa, Caixa rápido, Embalador… entre as pessoas)
            </label>
          </div>
          <div className="row">
            <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
              Folgas de feriado (FF) por pessoa{' '}
              <input
                type="number"
                min={0}
                value={m.ff || 0}
                onChange={(e) => {
                  m.ff = safeInt(e.target.value, 0);
                  onMutate();
                }}
              />
            </label>
            <span className="mu">(precisa de um turno com sigla FF)</span>
          </div>
          <p className="mu" style={{ marginBottom: 0 }}>
            Folga fixa por dia da semana: aba Equipe. Férias, atestados e pedidos: pinte direto na
            escala (ficam travados). A geração busca 600 combinações e mostra as 5 melhores.
          </p>
        </div>

        <div className="card">
          <h3>Caixas (checkout)</h3>
          <div className="row">
            <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
              <input
                type="checkbox"
                checked={Boolean(X.on)}
                onChange={(e) => {
                  X.on = e.target.checked ? 1 : 0;
                  onMutate();
                }}
              />
              Distribuir as operadoras por número de caixa
            </label>
          </div>
          <div className="row">
            <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
              Total de caixas{' '}
              <input
                type="number"
                min={1}
                value={X.tot}
                onChange={(e) => {
                  X.tot = safeInt(e.target.value, 1);
                  onMutate();
                }}
              />
            </label>
            <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
              Rápidos{' '}
              <input
                value={X.rap}
                placeholder="1-6,27-30"
                style={{ width: 130 }}
                onChange={(e) => {
                  X.rap = e.target.value;
                  onMutate();
                }}
              />
            </label>
            <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
              Preferencial{' '}
              <input
                value={X.pref}
                style={{ width: 100 }}
                onChange={(e) => {
                  X.pref = e.target.value;
                  onMutate();
                }}
              />
            </label>
            <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
              Mín. rápidos abertos{' '}
              <input
                type="number"
                min={0}
                value={X.minr || 0}
                onChange={(e) => {
                  X.minr = safeInt(e.target.value, 0);
                  onMutate();
                }}
              />
            </label>
          </div>
          <div className="row">
            <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
              <input
                type="checkbox"
                checked={Boolean(X.norap)}
                onChange={(e) => {
                  X.norap = e.target.checked ? 1 : 0;
                  onMutate();
                }}
              />
              Não usar caixas rápidos (ex.: embaladores)
            </label>
          </div>
          <p className="mu" style={{ marginBottom: 0 }}>
            Em Equipe, defina o “Caixa fixo” de quem não muda de caixa (ex.: 31, lanchonete).
            Caixas fixos ficam fora do rodízio. Quem não tem caixa fixo roda entre os caixas
            livres, e quem teve menos rodadas em um caixa tem preferência nele.
          </p>
        </div>
      </details>
    </>
  );
}
