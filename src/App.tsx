import { Component, useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import type { AppState, Candidate, TabId } from './types/schedule';
import {
  applyCandidateToScale,
  callAiRules,
  clearAutoRules,
  createInitialState,
  generateCandidates,
  getMonthData,
  hsh,
  isUnlimitedAccount,
  normalizeScale,
} from './lib/engine';
import {
  auth,
  clearUserCache,
  loadUserCloudState,
  saveUserCloudState,
  signOutFirebase,
} from './lib/firebase';
import { AuthScreen } from './components/AuthScreen';
import { ScheduleTab } from './components/ScheduleTab';
import { TeamTab } from './components/TeamTab';
import { RulesTab } from './components/RulesTab';
import { ShiftsAndHorsTab } from './components/ShiftsAndHorsTab';
import { ScalesTab } from './components/ScalesTab';
import { SundayTab } from './components/SundayTab';

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

class ErrorBoundary extends Component<{ children: ReactNode }, ErrorBoundaryState> {
  state: ErrorBoundaryState = { hasError: false, message: '' };

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { hasError: true, message: error.message || 'Erro inesperado' };
  }

  render() {
    if (this.state.hasError) {
      return (
        <main>
          <div className="card" style={{ maxWidth: 480, margin: '10vh auto' }}>
            <h3>Ocorreu um erro</h3>
            <p className="bad">{this.state.message}</p>
            <button
              type="button"
              className="p"
              onClick={() => window.location.reload()}
            >
              Recarregar aplicativo
            </button>
          </div>
        </main>
      );
    }
    return this.props.children;
  }
}

const TAB_SESSION_KEY = 'escala_active_tab';
const TEAM_FILES_SESSION_KEY = 'escala_pending_team_files';
const RULE_FILES_SESSION_KEY = 'escala_pending_rule_files';

function readStoredTab(): TabId {
  try {
    const v = sessionStorage.getItem(TAB_SESSION_KEY);
    if (v && ['e', 'f', 'r', 't', 'x', 'd'].includes(v)) return v as TabId;
  } catch {
    // ignore storage errors
  }
  return 'e';
}

async function persistFilesToSession(key: string, files: File[]) {
  try {
    if (!files.length) {
      sessionStorage.removeItem(key);
      return;
    }
    const totalBytes = files.reduce((acc, f) => acc + f.size, 0);
    if (totalBytes > 3.5 * 1024 * 1024) return;
    const encoded = await Promise.all(
      files.map(
        (f) =>
          new Promise<{ name: string; type: string; dataUrl: string }>((resolve, reject) => {
            const r = new FileReader();
            r.onload = () => resolve({ name: f.name, type: f.type, dataUrl: String(r.result) });
            r.onerror = reject;
            r.readAsDataURL(f);
          }),
      ),
    );
    sessionStorage.setItem(key, JSON.stringify(encoded));
  } catch {
    // ignore sessionStorage quota errors
  }
}

async function restoreFilesFromSession(key: string): Promise<File[]> {
  try {
    const raw = sessionStorage.getItem(key);
    if (!raw) return [];
    const items = JSON.parse(raw) as Array<{ name: string; type: string; dataUrl: string }>;
    if (!Array.isArray(items)) return [];
    const out: File[] = [];
    for (const item of items) {
      if (!item?.name || !item?.dataUrl) continue;
      const res = await fetch(item.dataUrl);
      const blob = await res.blob();
      out.push(new File([blob], item.name, { type: item.type || blob.type }));
    }
    return out;
  } catch {
    return [];
  }
}

function ScheduleApp() {
  const [authReady, setAuthReady] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [aiConfigured, setAiConfigured] = useState(false);
  const [loadingCloud, setLoadingCloud] = useState(false);
  const [loadError, setLoadError] = useState('');

  const stateRef = useRef<AppState | null>(null);
  const [, setVersion] = useState(0);

  const [tab, setTab] = useState<TabId>(readStoredTab);
  const [cands, setCands] = useState<Candidate[]>([]);
  const [sel, setSel] = useState(-1);
  const [brush, setBrush] = useState('');
  const [cxv, setCxv] = useState('');
  const [toast, setToast] = useState('');
  const [saveStatus, setSaveStatus] = useState('salvo ✓');
  const [teamFiles, setTeamFiles] = useState<File[]>([]);
  const [ruleFiles, setRuleFiles] = useState<File[]>([]);

  const saveTimerRef = useRef<number | null>(null);
  const toastTimerRef = useRef<number | null>(null);
  const userRef = useRef<User | null>(null);
  const loadedUidRef = useRef<string | null>(null);
  const filesRestoredRef = useRef(false);

  userRef.current = user;

  const say = useCallback((msg: string) => {
    setToast(msg);
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToast(''), 2200);
  }, []);

  const scheduleCloudSave = useCallback((nextState: AppState) => {
    const currentUser = userRef.current;
    if (!currentUser?.uid || !currentUser.emailVerified) return;

    if (saveTimerRef.current) window.clearTimeout(saveTimerRef.current);
    saveTimerRef.current = window.setTimeout(async () => {
      saveTimerRef.current = null;
      setSaveStatus('salvando…');
      try {
        await saveUserCloudState(currentUser.uid, nextState);
        setSaveStatus('salvo ✓');
      } catch {
        setSaveStatus('erro ao salvar');
      }
    }, 1000);
  }, []);

  const handleSignOut = useCallback(async () => {
    if (saveTimerRef.current) {
      window.clearTimeout(saveTimerRef.current);
      saveTimerRef.current = null;
      const currentUser = userRef.current;
      if (currentUser?.uid && currentUser.emailVerified && stateRef.current) {
        try {
          await saveUserCloudState(currentUser.uid, stateRef.current);
        } catch {
          // ignore flush failure on sign out
        }
      }
    }
    await signOutFirebase();
  }, []);

  const mutate = useCallback(() => {
    if (!stateRef.current) return;
    setVersion((v) => v + 1);
    scheduleCloudSave(stateRef.current);
  }, [scheduleCloudSave]);

  const fetchUserCloudData = useCallback(async (currentUser: User) => {
    loadedUidRef.current = currentUser.uid;
    setLoadingCloud(true);
    setLoadError('');
    try {
      const loaded = await loadUserCloudState(currentUser.uid);
      if (loaded && Array.isArray(loaded.scales) && loaded.scales.length > 0) {
        loaded.scales.forEach(normalizeScale);
        loaded.cur = Math.max(0, Math.min(loaded.cur || 0, loaded.scales.length - 1));
        stateRef.current = loaded;
        setVersion((v) => v + 1);
      } else {
        const fresh = createInitialState();
        stateRef.current = fresh;
        setVersion((v) => v + 1);
        await saveUserCloudState(currentUser.uid, fresh);
      }
    } catch (err) {
      loadedUidRef.current = null;
      setLoadError(err instanceof Error ? err.message : 'Erro ao carregar dados do Firestore.');
    } finally {
      setLoadingCloud(false);
    }
  }, []);

  useEffect(() => {
    try {
      sessionStorage.setItem(TAB_SESSION_KEY, tab);
    } catch {
      // ignore storage errors
    }
  }, [tab]);

  useEffect(() => {
    if (!filesRestoredRef.current) return;
    void persistFilesToSession(TEAM_FILES_SESSION_KEY, teamFiles);
  }, [teamFiles]);

  useEffect(() => {
    if (!filesRestoredRef.current) return;
    void persistFilesToSession(RULE_FILES_SESSION_KEY, ruleFiles);
  }, [ruleFiles]);

  useEffect(() => {
    void Promise.all([
      restoreFilesFromSession(TEAM_FILES_SESSION_KEY),
      restoreFilesFromSession(RULE_FILES_SESSION_KEY),
    ])
      .then(([restoredTeam, restoredRule]) => {
        if (restoredTeam.length) setTeamFiles((prev) => (prev.length ? prev : restoredTeam));
        if (restoredRule.length) setRuleFiles((prev) => (prev.length ? prev : restoredRule));
      })
      .finally(() => {
        filesRestoredRef.current = true;
      });

    fetch('/api/config')
      .then(async (r) => {
        if (!r.ok) {
          console.warn(`[Escala] /api/config respondeu HTTP ${r.status}`);
          return null;
        }
        const ct = r.headers.get('content-type') || '';
        if (!ct.includes('application/json')) {
          console.warn(`[Escala] /api/config retornou conteúdo inesperado (${ct || 'sem content-type'})`);
          return null;
        }
        return (await r.json()) as {
          aiConfigured?: boolean;
          provider?: string;
          models?: string[];
        };
      })
      .then((cfg) => {
        if (!cfg) return;
        setAiConfigured(Boolean(cfg.aiConfigured));
        console.log(
          `[Escala] IA configurada: ${cfg.aiConfigured ? 'sim' : 'não'} | Provedor: ${cfg.provider || '—'} | Modelos: ${(cfg.models || []).join(', ') || '—'}`,
        );
      })
      .catch((err) => {
        console.warn('[Escala] Falha ao consultar /api/config:', err);
      });

    const unsubscribe = onAuthStateChanged(auth, (nextUser) => {
      setUser(nextUser);
      setAuthReady(true);
      if (nextUser && nextUser.emailVerified) {
        if (loadedUidRef.current !== nextUser.uid || !stateRef.current) {
          fetchUserCloudData(nextUser);
        }
      } else {
        if (saveTimerRef.current) {
          window.clearTimeout(saveTimerRef.current);
          saveTimerRef.current = null;
        }
        loadedUidRef.current = null;
        stateRef.current = null;
        clearUserCache();
        setCands([]);
        setSel(-1);
        setVersion((v) => v + 1);
      }
    });

    return () => {
      unsubscribe();
      if (saveTimerRef.current) {
        window.clearTimeout(saveTimerRef.current);
        saveTimerRef.current = null;
      }
      if (toastTimerRef.current) {
        window.clearTimeout(toastTimerRef.current);
        toastTimerRef.current = null;
      }
    };
  }, [fetchUserCloudData]);

  const S = stateRef.current;

  if (!authReady || !user || !user.emailVerified) {
    return (
      <main>
        <AuthScreen
          authReady={authReady}
          unverifiedUser={user && !user.emailVerified ? user : null}
          onUserVerified={() => {
            if (auth.currentUser) {
              setUser(auth.currentUser);
              setVersion((v) => v + 1);
              if (loadedUidRef.current !== auth.currentUser.uid) {
                fetchUserCloudData(auth.currentUser);
              }
            }
          }}
        />
      </main>
    );
  }

  if (loadingCloud) {
    return (
      <main>
        <h1>📅 Escala de Funcionários</h1>
        <p className="mu" style={{ textAlign: 'center', marginTop: '16vh' }}>
          Carregando seus dados…
        </p>
      </main>
    );
  }

  if (loadError || !S) {
    return (
      <main>
        <h1>📅 Escala de Funcionários</h1>
        <div className="card">
          <p className="bad">Não foi possível carregar seus dados. {loadError}</p>
          <div className="row">
            <button type="button" className="p" onClick={() => fetchUserCloudData(user)}>
              Tentar novamente
            </button>
            <button type="button" onClick={() => handleSignOut()}>
              Sair
            </button>
          </div>
        </div>
      </main>
    );
  }

  const safeCur = Math.max(0, Math.min(S.cur || 0, S.scales.length - 1));
  if (S.cur !== safeCur) S.cur = safeCur;
  const scale = normalizeScale(S.scales[safeCur] || S.scales[0]);
  const userLabel = user.displayName || user.email || 'Minha conta';

  const userUnlimited = isUnlimitedAccount(user.email, user.displayName);

  const runGenerate = () => {
    if (!scale.emps.length) {
      say('Adicione funcionários na aba Equipe primeiro.');
      return;
    }
    const list = generateCandidates(scale, S.ym, S.nopt || 5);
    setCands(list);
    if (list[0]) {
      applyCandidateToScale(scale, S.ym, list[0]);
      setSel(0);
    } else {
      setSel(-1);
    }
    mutate();
  };

  const handleGenerateFromRules = async () => {
    try {
      const m = getMonthData(scale, S.ym);
      const t = (m.rtxt || '').trim();
      if (!t && ruleFiles.length === 0 && m.rh !== undefined) {
        clearAutoRules(scale, S.ym);
      } else if ((t && hsh(t) !== m.rh) || ruleFiles.length > 0) {
        say('Interpretando suas regras…');
        const token = await user.getIdToken();
        const r = await callAiRules({
          state: S,
          scale,
          text: t,
          files: ruleFiles,
          kind: 'rules',
          accessToken: token,
          userEmail: user.email,
          userName: user.displayName,
        });
        if (r === true) {
          setRuleFiles([]);
        } else {
          say('Não foi possível ler as regras: ' + r);
          return;
        }
      }
      if (!scale.emps.length) {
        setCands([]);
        setSel(-1);
        mutate();
        say('Adicione funcionários na aba Equipe primeiro.');
        return;
      }
      const list = generateCandidates(scale, S.ym, S.nopt || 5);
      setCands(list);
      if (list[0]) {
        applyCandidateToScale(scale, S.ym, list[0]);
        setSel(0);
      } else {
        setSel(-1);
      }
      setTab('e');
      mutate();
      say(`Pronto! ${list.length} opções geradas.`);
    } catch (err) {
      say(err instanceof Error ? err.message : 'Erro ao gerar escala.');
    }
  };

  const handleAiRegisterTeam = async () => {
    try {
      const t = (S.ttxt || '').trim();
      if (!t && teamFiles.length === 0) {
        say('Digite algo ou anexe um arquivo.');
        return;
      }
      say('Lendo as informações…');
      const hadFiles = teamFiles.length > 0;
      const beforeCount = scale.emps.length;
      const token = await user.getIdToken();
      const r = await callAiRules({
        state: S,
        scale,
        text: t,
        files: teamFiles,
        kind: 'team',
        accessToken: token,
        userEmail: user.email,
        userName: user.displayName,
      });
      if (r === true) {
        const addedCount = scale.emps.length - beforeCount;
        S.ttxt = '';
        setTeamFiles([]);
        mutate();
        if (hadFiles) {
          say(
            addedCount > 0
              ? `${addedCount} novo(s) funcionário(s) cadastrado(s).`
              : 'Nenhum funcionário novo encontrado no arquivo.',
          );
        } else {
          say('Equipe e regras cadastradas.');
        }
      } else {
        say('Não foi possível: ' + r);
      }
    } catch (err) {
      say(err instanceof Error ? err.message : 'Erro ao cadastrar equipe.');
    }
  };

  const mainTabs: Array<[TabId, string]> = [
    ['e', 'Escala'],
    ['f', 'Equipe'],
    ['r', 'Regras'],
  ];

  return (
    <main>
      <h1>📅 Escala de Funcionários</h1>

      <div className="row" style={{ justifyContent: 'space-between' }}>
        <select
          value={S.cur}
          onChange={(e) => {
            S.cur = +e.target.value;
            setCands([]);
            setSel(-1);
            mutate();
          }}
        >
          {S.scales.map((c, i) => (
            <option key={c.id} value={i}>
              {c.name}
            </option>
          ))}
        </select>

        <div className="row" style={{ marginBottom: 0 }}>
          <span className="mu">
            <b>{userLabel}</b> · <span>{saveStatus}</span>
          </span>
          <button type="button" onClick={() => handleSignOut()}>
            Sair
          </button>
        </div>
      </div>

      {!S.seen && (
        <div className="card" style={{ borderColor: 'var(--ac)' }}>
          <h3>Bem-vindo! São 3 passos</h3>
          <p className="mu">
            <b>1. Equipe</b>: confira nomes e horários.
            <br />
            <b>2. Regras</b>: escreva o que precisa, do seu jeito (opcional).
            <br />
            <b>3. Escala</b>: toque em “Gerar escala”, escolha uma opção e ajuste tocando nas
            células.
          </p>
          <button
            type="button"
            className="p"
            onClick={() => {
              S.seen = 1;
              mutate();
            }}
          >
            Entendi
          </button>
        </div>
      )}

      <div className="tabs">
        {mainTabs.map(([id, label]) => {
          const isActive = tab === id || (id === 'r' && 'txd'.includes(tab));
          return (
            <button
              key={id}
              type="button"
              className={isActive ? 'on' : ''}
              onClick={() => setTab(id)}
            >
              {label}
            </button>
          );
        })}
      </div>

      {tab === 'e' && (
        <ScheduleTab
          state={S}
          scale={scale}
          cands={cands}
          sel={sel}
          brush={brush}
          cxv={cxv}
          aiConfigured={aiConfigured}
          onGetToken={() => user.getIdToken()}
          onBrushChange={setBrush}
          onCxvChange={setCxv}
          onMonthChange={(ym) => {
            S.ym = ym;
            getMonthData(scale, ym);
            setCands([]);
            setSel(-1);
            mutate();
          }}
          onGenerate={runGenerate}
          onPickCandidate={(idx) => {
            const c = cands[idx];
            if (!c) return;
            applyCandidateToScale(scale, S.ym, c);
            setSel(idx);
            mutate();
          }}
          onMutate={mutate}
          onToast={say}
        />
      )}

      {tab === 'f' && (
        <TeamTab
          state={S}
          scale={scale}
          aiConfigured={aiConfigured}
          unlimitedQuota={userUnlimited}
          teamFiles={teamFiles}
          onAddTeamFiles={(files) =>
            setTeamFiles((prev) => prev.concat(files).slice(0, 4))
          }
          onRemoveTeamFile={(idx) =>
            setTeamFiles((prev) => prev.filter((_, i) => i !== idx))
          }
          onAiRegisterTeam={handleAiRegisterTeam}
          onMutate={mutate}
          onToast={say}
        />
      )}

      {tab === 'r' && (
        <RulesTab
          state={S}
          scale={scale}
          aiConfigured={aiConfigured}
          unlimitedQuota={userUnlimited}
          ruleFiles={ruleFiles}
          onAddRuleFiles={(files) =>
            setRuleFiles((prev) => prev.concat(files).slice(0, 4))
          }
          onRemoveRuleFile={(idx) =>
            setRuleFiles((prev) => prev.filter((_, i) => i !== idx))
          }
          onGenerateWithRules={handleGenerateFromRules}
          onSwitchTab={setTab}
          onHelp={() => {
            S.seen = 0;
            setTab('e');
            mutate();
          }}
          onMutate={mutate}
          onToast={say}
        />
      )}

      {tab === 't' && <ShiftsAndHorsTab scale={scale} onMutate={mutate} onToast={say} />}

      {tab === 'x' && (
        <ScalesTab
          state={S}
          scale={scale}
          onSwitchScale={(idx) => {
            S.cur = idx;
            setCands([]);
            setSel(-1);
            mutate();
          }}
          onSwitchTab={setTab}
          onClearCands={() => {
            setCands([]);
            setSel(-1);
          }}
          onMutate={mutate}
          onToast={say}
        />
      )}

      {tab === 'd' && <SundayTab state={S} onMutate={mutate} onToast={say} />}

      {toast && <div className="toast">{toast}</div>}
    </main>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <ScheduleApp />
    </ErrorBoundary>
  );
}
