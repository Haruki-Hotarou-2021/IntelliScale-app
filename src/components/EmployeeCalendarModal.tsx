import { useEffect } from 'react';
import type { Employee, MonthData, Scale } from '../types/schedule';
import { dim, dowOf, pad, sh, ymv } from '../lib/engine';
import { DW } from '../lib/presets';

const MONTHS_PT = [
  'Janeiro',
  'Fevereiro',
  'Março',
  'Abril',
  'Maio',
  'Junho',
  'Julho',
  'Agosto',
  'Setembro',
  'Outubro',
  'Novembro',
  'Dezembro',
];

interface EmployeeCalendarModalProps {
  emp: Employee;
  scale: Scale;
  monthData: MonthData;
  ym: string;
  onClose: () => void;
}

interface CellStyle {
  label: string;
  sublabel?: string;
  bg: string;
  fg: string;
  catKey: string;
  catLabel: string;
}

function formatDayRanges(days: number[]): string {
  if (!days.length) return '';
  const sorted = days.slice().sort((a, b) => a - b);
  const ranges: string[] = [];
  let start = sorted[0];
  let end = sorted[0];
  for (let i = 1; i < sorted.length; i++) {
    if (sorted[i] === end + 1) {
      end = sorted[i];
    } else {
      ranges.push(start === end ? pad(start) : `${pad(start)} a ${pad(end)}`);
      start = sorted[i];
      end = sorted[i];
    }
  }
  ranges.push(start === end ? pad(start) : `${pad(start)} a ${pad(end)}`);
  return ranges.join(', ');
}

function getCellStyle(
  code: string,
  cxCode: string,
  scale: Scale,
): CellStyle | null {
  if (!code) return null;
  const shift = sh(scale, code);
  const upperCode = code.toUpperCase();

  if (upperCode === 'FE') {
    return {
      label: 'FÉRIAS',
      bg: '#e6f0fa',
      fg: '#1d65a6',
      catKey: 'FE',
      catLabel: 'Férias',
    };
  }

  if (upperCode === 'FF') {
    return {
      label: 'FOLGA FERIADO',
      bg: '#fef3d1',
      fg: '#b57f14',
      catKey: 'FF',
      catLabel: 'Folga de feriado (FF)',
    };
  }

  if (shift?.w) {
    const genericWork =
      upperCode === 'T' ||
      /^trab/i.test(shift.n || '');
    return {
      label: genericWork ? 'TRABALHA' : (shift.n || upperCode).toUpperCase(),
      sublabel: cxCode ? `CX ${cxCode}` : undefined,
      bg: '#ebf7ec',
      fg: '#1e7e34',
      catKey: 'WORK',
      catLabel: 'Trabalha',
    };
  }

  if (upperCode === 'F') {
    return {
      label: 'FOLGA',
      bg: '#fdecec',
      fg: '#d93025',
      catKey: 'F',
      catLabel: 'Folga',
    };
  }

  if (upperCode === 'AT' || upperCode === 'A') {
    return {
      label: (shift?.n || 'ATESTADO').toUpperCase(),
      bg: '#fff6d6',
      fg: '#9a6700',
      catKey: 'AT',
      catLabel: shift?.n || 'Atestado',
    };
  }

  if (shift) {
    return {
      label: (shift.n || upperCode).toUpperCase(),
      bg: '#f2edfe',
      fg: '#5b21b6',
      catKey: `OFF_${upperCode}`,
      catLabel: shift.n || upperCode,
    };
  }

  return {
    label: upperCode,
    bg: '#f3f4f6',
    fg: '#374151',
    catKey: `UNK_${upperCode}`,
    catLabel: upperCode,
  };
}

export function EmployeeCalendarModal({
  emp,
  scale,
  monthData,
  ym,
  onClose,
}: EmployeeCalendarModalProps) {
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  const [year, monthNum] = ymv(ym);
  const monthName = MONTHS_PT[(monthNum - 1 + 12) % 12] || '';
  const totalDays = dim(ym);
  const firstDow = dowOf(ym, 1);
  const trailingBlanks = (7 - ((firstDow + totalDays) % 7)) % 7;

  const row = monthData.cells[emp.id] || [];
  const cxRow = monthData.cx?.[emp.id] || [];

  const horObj = emp.hor ? scale.hors.find((h) => h.c === emp.hor) : undefined;
  const horLabel = emp.hor
    ? horObj && horObj.n && horObj.n !== horObj.c
      ? `Turno: ${horObj.c} (${horObj.n})`
      : `Turno: ${emp.hor}`
    : '';
  const subtitleParts = [emp.name.toUpperCase(), horLabel, scale.name].filter(Boolean);

  const legendMap = new Map<
    string,
    { label: string; bg: string; days: number[]; order: number }
  >();

  const orderOf = (catKey: string) => {
    if (catKey === 'FE') return 1;
    if (catKey === 'WORK') return 2;
    if (catKey === 'F') return 3;
    if (catKey === 'FF') return 4;
    if (catKey === 'AT') return 5;
    return 6;
  };

  const dayCells: Array<{
    day: number | null;
    style: CellStyle | null;
  }> = [];

  for (let i = 0; i < firstDow; i++) {
    dayCells.push({ day: null, style: null });
  }

  for (let d = 1; d <= totalDays; d++) {
    const code = row[d - 1] || '';
    const s = sh(scale, code);
    const cxCode = scale.cxs.on && s?.w ? cxRow[d - 1] || '' : '';
    const cellStyle = getCellStyle(code, cxCode, scale);
    if (cellStyle) {
      const existing = legendMap.get(cellStyle.catKey);
      if (existing) {
        existing.days.push(d);
      } else {
        legendMap.set(cellStyle.catKey, {
          label: cellStyle.catLabel,
          bg: cellStyle.bg,
          days: [d],
          order: orderOf(cellStyle.catKey),
        });
      }
    }
    dayCells.push({ day: d, style: cellStyle });
  }

  for (let i = 0; i < trailingBlanks; i++) {
    dayCells.push({ day: null, style: null });
  }

  const weeks: Array<typeof dayCells> = [];
  for (let i = 0; i < dayCells.length; i += 7) {
    weeks.push(dayCells.slice(i, i + 7));
  }

  const legendItems = Array.from(legendMap.entries())
    .sort((a, b) => a[1].order - b[1].order)
    .map(([key, item]) => {
      const count = item.days.length;
      const unit = count === 1 ? 'dia' : 'dias';
      const showRange = (key === 'FE' || key === 'OFF_AF') && count > 1;
      const rangeSuffix = showRange ? ` (${formatDayRanges(item.days)})` : '';
      return {
        key,
        bg: item.bg,
        text: `${item.label}: ${count} ${unit}${rangeSuffix}`,
      };
    });

  return (
    <div
      className="emp-cal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label={`Escala individual de ${emp.name}`}
      onClick={onClose}
    >
      <div className="emp-cal-sheet" onClick={(e) => e.stopPropagation()}>
        <button
          type="button"
          className="emp-cal-close"
          onClick={onClose}
          aria-label="Fechar calendário"
        >
          ✕
        </button>

        <h2 className="emp-cal-title">
          Escala - {monthName}/{year}
        </h2>
        <p className="emp-cal-subtitle">{subtitleParts.join('  |  ')}</p>

        <div className="emp-cal-scroll">
          <table className="emp-cal-table">
            <thead>
              <tr>
                {DW.map((d) => (
                  <th key={d}>{d}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {weeks.map((week, wi) => (
                <tr key={wi}>
                  {week.map((cell, ci) => {
                    if (cell.day === null) {
                      return <td key={`b-${wi}-${ci}`} className="emp-cal-empty" />;
                    }
                    const st = cell.style;
                    return (
                      <td
                        key={cell.day}
                        className="emp-cal-day"
                        style={{ backgroundColor: st ? st.bg : '#ffffff' }}
                      >
                        <span className="emp-cal-num">{cell.day}</span>
                        {st && (
                          <div className="emp-cal-status" style={{ color: st.fg }}>
                            <span>{st.label}</span>
                            {st.sublabel && (
                              <span className="emp-cal-sub">{st.sublabel}</span>
                            )}
                          </div>
                        )}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="emp-cal-legend">
          {legendItems.length > 0 ? (
            legendItems.map((item) => (
              <div key={item.key} className="emp-cal-legend-item">
                <span
                  className="emp-cal-swatch"
                  style={{ backgroundColor: item.bg }}
                />
                <span>{item.text}</span>
              </div>
            ))
          ) : (
            <span className="emp-cal-empty-msg">
              Nenhum dia preenchido para este funcionário neste mês.
            </span>
          )}
        </div>
      </div>
    </div>
  );
}
