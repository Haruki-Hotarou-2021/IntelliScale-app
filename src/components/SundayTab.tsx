import type { AppState } from '../types/schedule';
import {
  curSun,
  dkey,
  domGen,
  nameOfKey,
  pad,
  peopleForSunday,
  sundaysOf,
  ymv,
} from '../lib/engine';

interface SundayTabProps {
  state: AppState;
  onMutate: () => void;
  onToast: (msg: string) => void;
}

export function SundayTab({ state, onMutate, onToast }: SundayTabProps) {
  const D = state.dom;
  const sd = curSun(state);
  const b = sd ? D.b[dkey(state.ym, sd)] : undefined;
  const OP = sd ? peopleForSunday(state, 'op', sd) : [];
  const EM = sd ? peopleForSunday(state, 'em', sd) : [];
  const mo = pad(ymv(state.ym)[1]);
  const suns = sundaysOf(state.ym);

  const c7: Record<string, number> = {};
  Object.keys(D.b)
    .filter((k) => k.slice(0, 7) === state.ym)
    .forEach((k) => {
      D.b[k].rows.concat(D.b[k].ext || []).forEach((r) => {
        if (r.h === '7:30') {
          [r.o, r.e].forEach((x) => {
            if (x) c7[x] = (c7[x] || 0) + 1;
          });
        }
      });
    });
  const countLabels = Object.keys(c7).map((k) => `${nameOfKey(state, k)} ×${c7[k]}`);

  const allPeople = OP.concat(EM);
  const foOf = (k: string) => allPeople.find((x) => x.k === k)?.fo || '';

  return (
    <>
      <div className="card">
        <div className="row">
          <select
            value={sd || ''}
            onChange={(e) => {
              D.sel = e.target.value;
              onMutate();
            }}
          >
            {suns.map((d) => (
              <option key={d} value={d}>
                Domingo {pad(d)}/{mo}
              </option>
            ))}
          </select>
          <button
            type="button"
            className="p"
            onClick={() => {
              if (!sd) return;
              const err = domGen(state, sd);
              if (err) onToast(err);
              onMutate();
            }}
          >
            Gerar este domingo
          </button>
          <button
            type="button"
            onClick={() => {
              for (const x of suns) {
                const err = domGen(state, x);
                if (err) {
                  onToast(err);
                  break;
                }
              }
              onMutate();
            }}
          >
            Gerar todos os domingos
          </button>
        </div>

        <p className="mu">
          Neste domingo: {OP.length} operadoras e {EM.length} embaladores escalados para
          trabalhar. Eles vêm das escalas marcadas como Operadoras e Embaladores na aba Setores.
        </p>

        <div className="row">
          <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
            Caixas que abrem 7:30{' '}
            <input
              value={D.h730}
              style={{ width: 200 }}
              onChange={(e) => {
                D.h730 = e.target.value;
                onMutate();
              }}
            />
          </label>
          <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
            Caixas rápidos{' '}
            <input
              value={D.rap}
              style={{ width: 120 }}
              onChange={(e) => {
                D.rap = e.target.value;
                onMutate();
              }}
            />
          </label>
        </div>

        <div className="row">
          <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
            Máx. de vezes às 7:30 por pessoa no mês{' '}
            <input
              type="number"
              min={0}
              value={D.max}
              onChange={(e) => {
                const n = parseInt(e.target.value, 10);
                D.max = Number.isFinite(n) ? Math.max(0, n) : 0;
                onMutate();
              }}
            />
          </label>
          <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
            Modo{' '}
            <select
              value={D.mode}
              onChange={(e) => {
                D.mode = e.target.value;
                onMutate();
              }}
            >
              <option value="rod">Rodízio: quem teve menos 7:30 vai primeiro</option>
              <option value="ale">Aleatório</option>
            </select>
          </label>
        </div>

        <p className="mu" style={{ marginBottom: 0 }}>
          Com limite 1, ninguém repete 7:30 no mês enquanto houver quem ainda não foi. 0 = sem
          limite. Quem tem Caixa fixo (ex.: 31, padaria) fica nele, e o horário segue a lista acima.
        </p>
      </div>

      {!b ? (
        <p className="mu">Ainda não há escala gerada para este domingo.</p>
      ) : (
        <>
          <div className="wrap">
            <table className="escala-table">
              <thead>
                <tr>
                  <th>Cx</th>
                  <th>Operadora</th>
                  <th>Folga</th>
                  <th>Embalador</th>
                  <th>Folga</th>
                  <th>Hora</th>
                </tr>
              </thead>
              <tbody>
                {b.rows.concat(b.ext || []).map((r, i) => (
                  <tr
                    key={r.n ? `c-${r.n}` : `e-${i}`}
                    style={r.h === '7:30' ? { background: '#dff0a0', color: '#222' } : undefined}
                  >
                    <td>
                      <b>{r.n ? pad(r.n) : '—'}</b>
                    </td>
                    <td>
                      <select
                        style={{ minWidth: 150 }}
                        value={r.o}
                        onChange={(e) => {
                          r.o = e.target.value;
                          onMutate();
                        }}
                      >
                        <option value="">—</option>
                        {OP.map((p) => (
                          <option key={p.k} value={p.k}>
                            {p.name}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td>{foOf(r.o)}</td>
                    <td>
                      <select
                        style={{ minWidth: 150 }}
                        value={r.e}
                        onChange={(e) => {
                          r.e = e.target.value;
                          onMutate();
                        }}
                      >
                        <option value="">—</option>
                        {EM.map((p) => (
                          <option key={p.k} value={p.k}>
                            {p.name}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td>{foOf(r.e)}</td>
                    <td>
                      <select
                        value={r.h}
                        onChange={(e) => {
                          r.h = e.target.value;
                          onMutate();
                        }}
                      >
                        <option value="7:30">7:30</option>
                        <option value="8:00">8:00</option>
                      </select>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="mu" style={{ marginTop: 8 }}>
            Vezes às 7:30 no mês (domingos gerados):{' '}
            {countLabels.length ? countLabels.join(', ') : 'nenhuma'}
          </p>
        </>
      )}
    </>
  );
}
