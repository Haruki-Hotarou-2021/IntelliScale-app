import type { Scale } from '../types/schedule';

export const DW = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'] as const;

export type ShiftTuple = [string, string, string, number, number, string, number?];
export type HorTuple = [string, string, number];

export interface PresetDef {
  label: string;
  workShifts: ShiftTuple[];
  offShifts: ShiftTuple[] | null;
  hors: HorTuple[];
  cxs: {
    on: number;
    tot: number;
    rap: string;
    pref: string;
    minr: number;
    norap?: number;
  } | null;
  reg?: { w: number; o: number };
}

export const OFF: ShiftTuple[] = [
  ['F', 'Folga', '', 0, 0, '#ffd6d6'],
  ['FE', 'Férias', '', 0, 0, '#d4f1c8'],
  ['AT', 'Atestado', '', 0, 0, '#fff0b0'],
];

export const PRE: Record<string, PresetDef> = {
  chk: {
    label: 'Checkout (operadoras)',
    workShifts: [
      ['CX', 'Caixa manhã', '06:00-14:20', 1, 2, '#cfe3ff'],
      ['CT', 'Caixa tarde', '13:40-22:00', 1, 2, '#d9ccff'],
      ['CR', 'Caixa rápido', '08:00-16:20', 1, 1, '#ffe0b3'],
    ],
    offShifts: null,
    hors: [],
    cxs: null,
  },
  emb: {
    label: 'Checkout (embaladores)',
    workShifts: [
      ['EM', 'Embalador manhã', '07:00-15:20', 1, 2, '#cfe3ff'],
      ['ET', 'Embalador tarde', '14:40-23:00', 1, 2, '#d9ccff'],
    ],
    offShifts: null,
    hors: [],
    cxs: null,
  },
  rep: {
    label: 'Reposição',
    workShifts: [
      ['RM', 'Repositor manhã', '06:00-14:20', 1, 2, '#cfe3ff'],
      ['RT', 'Repositor tarde', '13:00-21:20', 1, 2, '#d9ccff'],
    ],
    offShifts: null,
    hors: [],
    cxs: null,
  },
  basic: {
    label: 'Básica (trabalha/folga)',
    workShifts: [['T', 'Trabalho', '', 1, 0, '#cfe3ff']],
    offShifts: null,
    hors: [],
    cxs: null,
    reg: { w: 6, o: 1 },
  },
  p52: {
    label: 'Fixa 5×2 (2 folgas por ciclo)',
    workShifts: [['T', 'Trabalho', '', 1, 0, '#cfe3ff']],
    offShifts: null,
    hors: [],
    cxs: null,
    reg: { w: 5, o: 2 },
  },
  d12: {
    label: '12×36 (dia e noite)',
    workShifts: [
      ['D', 'Dia 12h', '07:00-19:00', 1, 1, '#fff0b0'],
      ['N', 'Noite 12h', '19:00-07:00', 1, 1, '#d9ccff'],
    ],
    offShifts: null,
    hors: [],
    cxs: null,
    reg: { w: 1, o: 1 },
  },
  rot: {
    label: 'Turnos rotativos (manhã/tarde/noite)',
    workShifts: [
      ['M', 'Manhã', '06:00-14:00', 1, 1, '#cfe3ff'],
      ['TA', 'Tarde', '14:00-22:00', 1, 1, '#ffe0b3'],
      ['NO', 'Noite', '22:00-06:00', 1, 1, '#d9ccff'],
    ],
    offShifts: null,
    hors: [],
    cxs: null,
    reg: { w: 5, o: 2 },
  },
  embe: {
    label: 'Checkout – embaladores (modelo Econômico)',
    workShifts: [
      ['T', 'Trabalha', '', 1, 0, '#cfe3ff'],
      ['T1', 'Trabalha 1', '', 1, 0, '#d9ccff', 1],
      ['T2', 'Trabalha 2', '', 1, 0, '#d9ccff', 1],
    ],
    offShifts: [
      ['F', 'Folga', '', 0, 0, '#ffd6d6'],
      ['FF', 'Folga feriado', '', 0, 0, '#ffb3b3'],
      ['FE', 'Férias', '', 0, 0, '#d4f1c8'],
      ['AT', 'Atestado', '', 0, 0, '#fff0b0'],
      ['AF', 'Afastado', '', 0, 0, '#e0e0e0'],
    ],
    hors: [
      ['07:00', 'Entrada 07:00', 0],
      ['08:30', 'Entrada 08:30', 0],
      ['08:00', 'Aprendiz manhã 08:00', 0],
      ['11:00', 'Entrada 11:00', 0],
      ['11:30', 'Entrada 11:30', 0],
      ['14:00', 'Aprendiz tarde 14:00', 0],
    ],
    cxs: { on: 1, tot: 31, rap: '1-6,27-30', pref: '', minr: 0, norap: 1 },
  },
  opf: {
    label: 'Checkout – operadoras fechamento (modelo Econômico)',
    workShifts: [['T', 'Trabalha', '', 1, 0, '#cfe3ff']],
    offShifts: [
      ['F', 'Folga', '', 0, 0, '#ffd6d6'],
      ['FF', 'Folga feriado', '', 0, 0, '#ffb3b3'],
      ['FE', 'Férias', '', 0, 0, '#d4f1c8'],
      ['AT', 'Atestado', '', 0, 0, '#fff0b0'],
    ],
    hors: [
      ['11:00', 'Entrada 11:00', 0],
      ['11:30', 'Entrada 11:30', 0],
      ['07:00', 'Entrada 07:00', 0],
      ['LM', 'LM', 0],
    ],
    cxs: { on: 1, tot: 31, rap: '1-6,27-30', pref: '', minr: 4 },
  },
  ope: {
    label: 'Checkout – operadoras abertura (modelo Econômico)',
    workShifts: [['T', 'Trabalha', '', 1, 0, '#cfe3ff']],
    offShifts: [
      ['F', 'Folga', '', 0, 0, '#ffd6d6'],
      ['FF', 'Folga feriado', '', 0, 0, '#ffb3b3'],
      ['FE', 'Férias', '', 0, 0, '#d4f1c8'],
      ['AT', 'Atestado', '', 0, 0, '#fff0b0'],
    ],
    hors: [
      ['06:55', 'Entrada 06:55', 0],
      ['08:30', 'Entrada 08:30', 0],
      ['07:00', 'Entrada 07:00', 0],
      ['LM', 'LM', 0],
    ],
    cxs: { on: 1, tot: 31, rap: '1-6,27-30', pref: '', minr: 4 },
  },
  econ: {
    label: 'Reposição (modelo Econômico)',
    workShifts: [
      ['T', 'Trabalho', '', 1, 0, '#ffffff'],
      ['T1', 'Trab. domingo 1', '', 1, 0, '#cfe3ff', 1],
      ['T2', 'Trab. domingo 2', '', 1, 0, '#cfe3ff', 1],
      ['T3', 'Trab. domingo 3', '', 1, 0, '#cfe3ff', 1],
    ],
    offShifts: [
      ['F', 'Folga', '', 0, 0, '#ffd6d6'],
      ['FF', 'Folga feriado', '', 0, 0, '#ffb3b3'],
      ['C', 'Compensado', '', 0, 0, '#ffe0b3'],
      ['A', 'Atestado', '', 0, 0, '#fff0b0'],
      ['D', 'Declaração', '', 0, 0, '#e8e8e8'],
      ['BH', 'Banco de horas', '', 0, 0, '#d9ccff'],
      ['FE', 'Férias', '', 0, 0, '#d4f1c8'],
      ['AF', 'Afastado', '', 0, 0, '#e0e0e0'],
    ],
    hors: [
      ['AB', 'Abertura', 2],
      ['FC', 'Fechamento', 2],
      ['I1', 'Intermediário 1', 0],
      ['I2', 'Intermediário 2', 0],
    ],
    cxs: null,
  },
  blank: {
    label: 'Em branco',
    workShifts: [['T', 'Trabalho', '', 1, 0, '#cfe3ff']],
    offShifts: null,
    hors: [],
    cxs: null,
  },
};

export const SEED: Array<[string, string, string, string]> = [
  [
    'Repositores (Loja)',
    'econ',
    '',
    `ADILSON GARCIA DA SILVA|AB
AMADEU DO SOCORRO LIMA E SILVA|AB
AUGUSTO DOS SANTOS CASTRO|FC
DIEGO PANTOJA MORAES|AB
EDUARDO HENRIQUE DA SILVA DE AZEVEDO|FC
ELIEZER FREITAS DOS SANTOS|AB
ELISON MATEUS DA CRUZ|FC
ERICK HENRIQUE F DOS SANTOS|AB
EULALIA ANA CARMO DOS SANTOS|AB
EZEQUIEL CORDEIRO DA SILVA|AB
FAGNER ALMEIDA PINHEIRO|FC
FELIPE TAYAN DOS SANTOS SOUSA|AB
FRANCISCO FELIPE DO AMARAL ROSA|AB
GABRIEL RAMOS MARINHO|AB
GILMAR PEREIRA DOS ANJOS|FC
GIVANILDO SENA DOS SANTOS|AB
GUIBSON WILLIAN G DOS SANTOS|FC
HERSON DONER ANDRADE DA SILVA|I1
HUMBERTO ROBSON DA S FERREIRA|FC
ISAIAS DA COSTA BELEM JUNIOR|AB
JOHNNEY LEVY DA SILVA PEREIRA|FC
JHONATAM FELIX FERREIRA DOS SANTOS|FC
JONAS MARTIRES DOS SANTOS|AB
KAUAN ANTONIO NOBRE TAVARES|AB
LUIZ FERNANDO MACHADO FURTADO|FC
LUIS FERNANDO MELO DOS SANTOS|FC
LEONARDO JUNIOR M RIBEIRO|AB
LILIANI BALIEIRO SILVA|FC
LUIZ ALBERTO LOPES C JUNIOR|FC
MADSON FERNANDO DA LUZ MOURA|FC
MARCELO PAES FERREIRA|AB
MARCOS VINICIUS MARTINS DANTAS|AB
MAURICIO DE VASCONCELOS LEAO|FC
MAYCON PONTES DA SILVA|AB
NELSON GOMES DA CRUZ|FC
NILSON SANTOS DOS SANTOS|AB
OTAVIO JUNIOR CORREA DE LIMA|FC
RAFAEL DE JESUS OLIVEIRA NEVES|FC
RAILSON BARBOSA LIMA|AB
RODRIGO FERNANDES FALCAO TEIXEIRA|FC
ROMULO TRINDADE DE ALMEIDA|AB
RAFAEL BRITO|FC
TARCISO CARLOS DE MORAES REIS|
TATIANA DE NAZARE FEIO MAIA|AB
TIAGO BARBOSA DE PAULA|FC
VANESSA VIEIRA MACEDO|AB
VANDERLEY HENRIQUE DOS SANTOS|AB
WENDEL CARLOS S DOS SANTOS|AB`,
  ],
  [
    'Operadoras – Abertura',
    'ope',
    'op',
    `DAYANE LEAL|06:55
ELIS DE OLIVEIRA|06:55
LEIA CORREA|06:55
LIENE SOARES|06:55
NAZIA M ALMEIDA|06:55
ARTEMIZA SOARES|06:55
JOSILENE FREITAS P|06:55
IZELIANE BARBOSA|06:55
ALBA LUCIA|06:55
WALDILENE LOBET|06:55
VALDINEIA MOTA|06:55
LUCILENE C DA SILVA|06:55
RAQUEL ALMEIDA S|06:55
DAYANNE CRISTINA|06:55
ELAINE CRISTINA|06:55
MAIARA CRISTINA|06:55
JOSENIRA DE PAULA|06:55
LEIDE HELENA|07:00
JHOYCE MENDES|08:30
Mª. SORAIA|08:30
TATIANE MOIA|08:30
ROSIANE VIEIRA|08:30
AMANDA SILVA|08:30
EDUARDA CAROLINA|08:30
EWELLEN ESPINDOLA|08:30
RIKELME MORAES|08:30
BIANCA ELEXANDRA|08:30
PAMELA PATRICIA|08:30
ANA ROSA|08:30`,
  ],
  [
    'Operadoras – Fechamento',
    'opf',
    'op',
    `RAFAELA CAPELA|11:00
JORGIANA M|11:00
RAISSA ESP STO|11:00
JAQUELINE B|11:00
ANA LÚCIA|11:00
ESTEFFANY MARTINS|11:00
CAMILA SOUZA|11:00
AGATHA JAMILLY|11:00
ANA BEATRIZ|11:00
LUCIANE R TEIXEIRA|11:00
CLEIDE M.|11:00
JULIANA SANTOS|11:00
RENATA DANIELE|11:00
ZENILA PANTOJA|11:00
RAYSSA BRAGA|11:00
BEATRIZ AMARAL|11:00
RAFAELA PANTOJA|11:00
LUZIA LEÃO|11:30
LAENE PANTOJA|11:30
DENISE MATIAS|11:30
ROSIANE SANTOS|11:30
THAYSSA PEREIRA|11:30
BEATRIZ RODRIGUES|11:30
MAYARA SOARES|11:30
LIDIANA SILVA|11:30
GABRIELLA MORAES|11:30
LILIANE OLIVEIRA|11:30
ADRIELLE CAROLINE|11:30
ARIELI SANTANA|11:30
ANA GABRIELLY PASCOAL|11:30
JUZENE PINHEIRO|11:30
FABINE CASTILHO|11:30
MARNUZA TIANI|11:30
RAFAELA ALMEIDA|07:00|31
SHIRLENE OLIVEIRA|11:00|31`,
  ],
  [
    'Embaladores',
    'embe',
    'em',
    `ALAN CONC|07:00
HAILTON PONTES|07:00
JOSE ARTUR|07:00
LUCIANO RODRIGO|07:00
RICARDO DO NASCIM.|07:00
RAFAEL DA SILVA B|07:00
AURELIO P DA SILVA|07:00
ALDO TAVARES|07:00
ROGERIO CARDOSO|07:00
ARLISON RODRIGUES|07:00
RHUAN ALESSANDRO|07:00
JOEL DOS ANJOS C|07:00
EWERSON KAYKY|08:30
BRUNO HENRIQUE|08:30
ILPABLO ALBINO|08:30
ANDREY ROCHA G|08:30
HAMILTON COELHO|08:30
HELBER DA SILVA|08:30
SAMUEL SALES|08:30
JOSE EDUARDO|08:30
LUCAS SANTOS|08:00
NAZARENO DE JESUS|08:00
DOUGLAS S.SILVA|11:00
JUAN CARLOS|11:00
LEANDRO VELOSO|11:00
TALLES|11:00
FABIANO FIGUEIRA|11:00
FABRIZIO LOBATO|11:00
ANTONIO CARLOS|11:00
UESLEI COSTA|11:00
LUIZ COSTA|11:00
ERISON SILVA|11:00
SAMUEL PANTOJA|11:00
KLEBERSON CARVALHO|11:30
FERNANDO DA SILVA|11:30
ALEXANDRER MARINHO|11:30
HEMERSON YRLAN|11:30
VICTOR CRISTIANO|11:30
LUAN COELHO|11:30
VINICIUS LOBATO|11:30
LUCAS ANDRE|11:30
LUIZ HENRIQUE|11:30
THIAGO COELHO|11:30
FERNANDO EXPEDITO|11:30
LUCAS GABRIEL|11:30
RONILDO FURTADO|11:30
HIAGO COSTA|11:30
CLEYSON VIANA|08:00||X
PAULO SERGIO|08:00||X
CAUAN|08:00||X
EDIDAVYSON ALMEIDA|08:00||X
THIAGO RANGEU|08:00||X
CALEBE AUGUSTO|14:00||X
CAYKE VERON|14:00||X
DAVID OLIVEIRA|14:00||X
PEDRO ADRIEL|14:00||X
ANDREY COSTA|14:00||X
ROGER SANTANA|14:00||X
JOSE ARTUR (aprendiz)|14:00||X
MATEUS NEVES|14:00||X`,
  ],
];

let nextScaleId = Date.now() * 100;

export function allocateScaleId(): number {
  return nextScaleId++;
}

export function mkScale(key: string, name: string, role: string, txt: string, state: { nid: number }): Scale {
  const p = PRE[key];
  const shiftTuples = p.workShifts.concat(p.offShifts || OFF);
  return {
    id: allocateScaleId(),
    name,
    role,
    reg: p.reg ? { ...p.reg } : undefined,
    cxs: p.cxs ? { ...p.cxs } : { on: 0, tot: 31, rap: '', pref: '', minr: 0 },
    months: {},
    hors: (p.hors || []).map((a) => ({ c: a[0], n: a[1], mn: a[2] })),
    shifts: shiftTuples.map((a) => ({
      c: a[0],
      n: a[1],
      h: a[2],
      w: a[3],
      mn: a[4],
      col: a[5],
      x: a[6] || 0,
    })),
    emps: txt
      .trim()
      .split('\n')
      .map((l) => {
        const [n, h, f, o] = l.split('|');
        return {
          id: state.nid++,
          name: n.trim().replace(/\s+/g, ' '),
          fixed: -1,
          hor: h || '',
          cxf: f ? +f : '',
          cxo: o || '',
        };
      }),
  };
}
