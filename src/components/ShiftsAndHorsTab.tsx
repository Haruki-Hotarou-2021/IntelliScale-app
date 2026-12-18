import { useState } from 'react';
import type { Scale } from '../types/schedule';
import { sh } from '../lib/engine';

interface ShiftsAndHorsTabProps {
  scale: Scale;
  onMutate: () => void;
  onToast: (msg: string) => void;
}

export function ShiftsAndHorsTab({ scale, onMutate, onToast }: ShiftsAndHorsTabProps) {
  const [sc, setSc] = useState('');
  const [sn, setSn] = useState('');
  const [hc, setHc] = useState('');
  const [hn, setHn] = useState('');

  const safeInt = (v: string, min = 0) => {
    const n = parseInt(v, 10);
    return Number.isFinite(n) ? Math.max(min, n) : min;
  };

  return (
    <>
      <div className="card">
        <h3>Tipos de turno e folga</h3>
        <p className="mu">
          Marque “Trabalha” nos que contam como dia trabalhado. Cada tipo que trabalha pode ter
          horário e mínimo de pessoas por dia (ex.: Caixa, Caixa rápido, Embalador, Manhã, Tarde).
          O gerador distribui a equipe entre eles.
        </p>

        {scale.shifts.map((s, i) => (
          <div key={s.c} className="row">
            <b style={{ width: 34 }}>{s.c}</b>
            <input
              value={s.n}
              style={{ width: 130 }}
              onChange={(e) => {
                s.n = e.target.value;
                onMutate();
              }}
            />
            <input
              value={s.h || ''}
              placeholder="07:00-15:20"
              style={{ width: 110 }}
              onChange={(e) => {
                s.h = e.target.value;
                onMutate();
              }}
            />
            <label className="mu" style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
              mín/dia{' '}
              <input
                type="number"
                min={0}
                value={s.mn || 0}
                onChange={(e) => {
                  s.mn = safeInt(e.target.value, 0);
                  onMutate();
                }}
              />
            </label>
            <input
              type="color"
              value={s.col}
              onChange={(e) => {
                s.col = e.target.value;
                onMutate();
              }}
            />
            <label style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
              <input
                type="checkbox"
                checked={Boolean(s.w)}
                onChange={(e) => {
                  s.w = e.target.checked ? 1 : 0;
                  onMutate();
                }}
              />{' '}
              Trabalha
            </label>
            <label
              className="mu"
              title="Só marcação manual: o gerador não usa"
              style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}
            >
              <input
                type="checkbox"
                checked={Boolean(s.x)}
                onChange={(e) => {
                  s.x = e.target.checked ? 1 : 0;
                  onMutate();
                }}
              />{' '}
              manual
            </label>
            <button
              type="button"
              onClick={() => {
                if (scale.shifts.length <= 2) {
                  onToast('É necessário manter pelo menos 2 turnos.');
                  return;
                }
                const remaining = scale.shifts.filter((_, idx) => idx !== i);
                if (!remaining.some((x) => x.w) || !remaining.some((x) => !x.w)) {
                  onToast('É necessário manter ao menos 1 turno de trabalho e 1 de folga.');
                  return;
                }
                scale.shifts.splice(i, 1);
                onMutate();
              }}
            >
              🗑
            </button>
          </div>
        ))}

        <div className="row">
          <input
            placeholder="Sigla (ex.: FF)"
            style={{ width: 110 }}
            value={sc}
            onChange={(e) => setSc(e.target.value)}
          />
          <input
            placeholder="Nome"
            style={{ width: 140 }}
            value={sn}
            onChange={(e) => setSn(e.target.value)}
          />
          <button
            type="button"
            className="p"
            onClick={() => {
              const code = sc.trim().toUpperCase();
              const name = sn.trim();
              if (code && !sh(scale, code)) {
                scale.shifts.push({ c: code, n: name || code, col: '#e5ddff', w: 0 });
                setSc('');
                setSn('');
                onMutate();
              }
            }}
          >
            Adicionar
          </button>
        </div>
      </div>

      <div className="card">
        <h3>Horários fixos por pessoa</h3>
        <p className="mu">
          Ex.: AB (abertura), FC (fechamento). Cada funcionário recebe um horário na aba Equipe; o
          mínimo é de pessoas trabalhando por dia nesse horário.
        </p>

        {scale.hors.map((x, i) => (
          <div key={x.c} className="row">
            <b style={{ width: 34 }}>{x.c}</b>
            <input
              value={x.n}
              style={{ width: 140 }}
              onChange={(e) => {
                x.n = e.target.value;
                onMutate();
              }}
            />
            <label className="mu" style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
              mín/dia{' '}
              <input
                type="number"
                min={0}
                value={x.mn || 0}
                onChange={(e) => {
                  x.mn = safeInt(e.target.value, 0);
                  onMutate();
                }}
              />
            </label>
            <button
              type="button"
              onClick={() => {
                const removed = scale.hors.splice(i, 1)[0];
                if (removed) {
                  scale.emps.forEach((emp) => {
                    if (emp.hor === removed.c) emp.hor = '';
                  });
                }
                onMutate();
              }}
            >
              🗑
            </button>
          </div>
        ))}

        <div className="row">
          <input
            placeholder="Sigla"
            style={{ width: 80 }}
            value={hc}
            onChange={(e) => setHc(e.target.value)}
          />
          <input
            placeholder="Nome"
            style={{ width: 140 }}
            value={hn}
            onChange={(e) => setHn(e.target.value)}
          />
          <button
            type="button"
            className="p"
            onClick={() => {
              const code = hc.trim().toUpperCase();
              if (code && !scale.hors.find((x) => x.c === code)) {
                scale.hors.push({ c: code, n: hn.trim() || code, mn: 0 });
                setHc('');
                setHn('');
                onMutate();
              }
            }}
          >
            Adicionar
          </button>
        </div>
      </div>
    </>
  );
}
