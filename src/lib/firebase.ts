import { initializeApp } from 'firebase/app';
import {
  createUserWithEmailAndPassword,
  getAuth,
  GoogleAuthProvider,
  sendEmailVerification,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  updateProfile,
} from 'firebase/auth';
import {
  collection,
  deleteDoc,
  deleteField,
  doc,
  getDoc,
  getDocs,
  getFirestore,
  limit,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';
import type { AppState, Scale } from '../types/schedule';

const app = initializeApp(firebaseConfig);
export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
export const auth = getAuth(app);
const googleProvider = new GoogleAuthProvider();

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null,
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

export async function signInWithGooglePopup() {
  return signInWithPopup(auth, googleProvider);
}

export async function signInWithEmail(email: string, password: string) {
  return signInWithEmailAndPassword(auth, email, password);
}

export async function signUpWithEmail(email: string, password: string, displayName?: string) {
  const cred = await createUserWithEmailAndPassword(auth, email, password);
  if (displayName && displayName.trim()) {
    await updateProfile(cred.user, { displayName: displayName.trim().slice(0, 80) });
  }
  await sendEmailVerification(cred.user);
  return cred;
}

export async function resendVerificationEmail() {
  if (auth.currentUser) {
    await sendEmailVerification(auth.currentUser);
  }
}

export async function signOutFirebase() {
  return signOut(auth);
}

function encodeForFirestore(value: unknown, insideArray = false): unknown {
  if (typeof value === 'number') {
    return Number.isFinite(value) ? value : 0;
  }
  if (Array.isArray(value)) {
    const mapped = value.map((v) => encodeForFirestore(v, true));
    return insideArray ? { __fsArr: mapped } : mapped;
  }
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (v !== undefined) {
        out[k] = encodeForFirestore(v, false);
      }
    }
    return out;
  }
  return value;
}

function decodeFromFirestore(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map((v) => decodeFromFirestore(v));
  }
  if (value && typeof value === 'object') {
    const obj = value as Record<string, unknown>;
    const keys = Object.keys(obj);
    if (keys.length === 1 && keys[0] === '__fsArr' && Array.isArray(obj.__fsArr)) {
      return obj.__fsArr.map((v) => decodeFromFirestore(v));
    }
    const out: Record<string, unknown> = {};
    for (const k of keys) {
      out[k] = decodeFromFirestore(obj[k]);
    }
    return out;
  }
  return value;
}

function scaleDocId(scale: Scale): string {
  const cleaned = String(scale.id).replace(/[^a-zA-Z0-9_-]/g, '');
  return `sc_${cleaned || '0'}`.slice(0, 128);
}

function sanitizeScalePayload(scale: Scale, ownerId: string) {
  const numericId = Number(scale.id);
  const base: Record<string, unknown> = {
    ownerId,
    id: Number.isFinite(numericId) ? numericId : Date.now(),
    name: String(scale.name || 'Escala').trim().slice(0, 120) || 'Escala',
    role: String(scale.role || '').slice(0, 16),
    cxs: encodeForFirestore(scale.cxs || { on: 0, tot: 31, rap: '', pref: '', minr: 0 }),
    months: encodeForFirestore(scale.months || {}),
    hors: encodeForFirestore((scale.hors || []).slice(0, 100)),
    emps: encodeForFirestore((scale.emps || []).slice(0, 300)),
    shifts: encodeForFirestore((scale.shifts || []).slice(0, 100)),
  };
  if (scale.reg) {
    base.reg = encodeForFirestore(scale.reg);
  }
  return base;
}

function defaultDomConfig() {
  return {
    sel: '',
    h730: '2,4,5,7,11,15,20,25,28,30,31',
    rap: '1-6,27-30',
    max: 1,
    mode: 'rod',
    b: {},
  };
}

function sanitizeMetaPayload(state: AppState, ownerId: string, order: string[]) {
  const ym = /^\d{4}-\d{2}$/.test(state.ym) ? state.ym : new Date().toISOString().slice(0, 7);
  const curNum = Number(state.cur);
  const nidNum = Number(state.nid);
  const meta: Record<string, unknown> = {
    ownerId,
    order: order.slice(0, 50),
    cur: Number.isFinite(curNum) ? Math.max(0, Math.round(curNum)) : 0,
    ym,
    nid: Number.isFinite(nidNum) ? Math.max(1, Math.round(nidNum)) : 1,
    seen: Number(state.seen) ? 1 : 0,
    dom: encodeForFirestore(state.dom || defaultDomConfig()),
  };
  if (typeof state.nopt === 'number' && Number.isFinite(state.nopt)) {
    meta.nopt = Math.min(20, Math.max(1, Math.round(state.nopt)));
  }
  if (typeof state.ttxt === 'string') {
    meta.ttxt = state.ttxt.slice(0, 10000);
  }
  if (state.q) {
    meta.q = encodeForFirestore(state.q);
  }
  if (state.aiC) {
    meta.aiC = encodeForFirestore(state.aiC);
  }
  return meta;
}

interface CloudCache {
  metaExists: boolean;
  metaJson: string;
  scaleJsons: Record<string, string>;
}

const cacheByUser = new Map<string, CloudCache>();

function getCache(uid: string): CloudCache {
  let c = cacheByUser.get(uid);
  if (!c) {
    c = { metaExists: false, metaJson: '', scaleJsons: {} };
    cacheByUser.set(uid, c);
  }
  return c;
}

export function clearUserCache(uid?: string) {
  if (uid) cacheByUser.delete(uid);
  else cacheByUser.clear();
}

export async function loadUserCloudState(uid: string): Promise<AppState | null> {
  const metaPath = `users/${uid}/meta/state`;
  const scalesPath = `users/${uid}/scales`;
  const cache = getCache(uid);

  let metaSnap;
  try {
    metaSnap = await getDoc(doc(db, 'users', uid, 'meta', 'state'));
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, metaPath);
  }

  if (!metaSnap.exists()) {
    cache.metaExists = false;
    cache.metaJson = '';
    cache.scaleJsons = {};
    return null;
  }

  let scalesSnap;
  try {
    const q = query(
      collection(db, 'users', uid, 'scales'),
      where('ownerId', '==', uid),
      limit(50),
    );
    scalesSnap = await getDocs(q);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, scalesPath);
  }

  cache.metaExists = true;
  const metaData = decodeFromFirestore(metaSnap.data()) as Record<string, unknown>;
  const scaleMap: Record<string, Scale> = {};
  cache.scaleJsons = {};

  scalesSnap.forEach((d) => {
    const raw = decodeFromFirestore(d.data()) as Record<string, unknown>;
    const rawId = Number(raw.id);
    const sc: Scale = {
      id: Number.isFinite(rawId) ? rawId : Date.now(),
      name: String(raw.name || 'Escala'),
      role: typeof raw.role === 'string' ? raw.role : '',
      reg: raw.reg as Scale['reg'],
      cxs: raw.cxs as Scale['cxs'],
      months: (raw.months as Scale['months']) || {},
      hors: (raw.hors as Scale['hors']) || [],
      emps: (raw.emps as Scale['emps']) || [],
      shifts: (raw.shifts as Scale['shifts']) || [],
    };
    scaleMap[d.id] = sc;
    cache.scaleJsons[d.id] = JSON.stringify(sanitizeScalePayload(sc, uid));
  });

  const order = Array.isArray(metaData.order) ? (metaData.order as string[]) : [];
  const orderedScales = order.map((k) => scaleMap[k]).filter(Boolean);
  if (orderedScales.length === 0) {
    Object.values(scaleMap).forEach((s) => orderedScales.push(s));
  }

  if (orderedScales.length === 0) {
    cache.metaJson = '';
    return null;
  }

  const domRaw = metaData.dom as AppState['dom'] | undefined;
  const loadedState: AppState = {
    nid: Number(metaData.nid) || 1,
    ym: typeof metaData.ym === 'string' ? metaData.ym : new Date().toISOString().slice(0, 7),
    cur: Math.max(0, Math.min(Number(metaData.cur) || 0, orderedScales.length - 1)),
    nopt: typeof metaData.nopt === 'number' ? metaData.nopt : undefined,
    seen: Number(metaData.seen) || 0,
    ttxt: typeof metaData.ttxt === 'string' ? metaData.ttxt : undefined,
    dom: domRaw && typeof domRaw === 'object' ? { ...defaultDomConfig(), ...domRaw, b: domRaw.b || {} } : defaultDomConfig(),
    q: metaData.q as AppState['q'],
    aiC: metaData.aiC as AppState['aiC'],
    scales: orderedScales,
    seed1: 1,
  };

  cache.metaJson = JSON.stringify(sanitizeMetaPayload(loadedState, uid, order));

  return loadedState;
}

export async function saveUserCloudState(uid: string, state: AppState): Promise<void> {
  const cache = getCache(uid);
  const scalesToSave = state.scales.slice(0, 50);
  const order = scalesToSave.map(scaleDocId);

  for (let i = 0; i < scalesToSave.length; i++) {
    const sc = scalesToSave[i];
    const docId = order[i];
    const payload = sanitizeScalePayload(sc, uid);
    const json = JSON.stringify(payload);
    if (cache.scaleJsons[docId] === json) continue;

    const scaleRef = doc(db, 'users', uid, 'scales', docId);
    const scalePath = `users/${uid}/scales/${docId}`;
    const existed = Boolean(cache.scaleJsons[docId]);

    try {
      if (existed) {
        const updatePayload: Record<string, unknown> = {
          id: payload.id,
          name: payload.name,
          role: payload.role,
          cxs: payload.cxs,
          months: payload.months,
          hors: payload.hors,
          emps: payload.emps,
          shifts: payload.shifts,
          reg: payload.reg !== undefined ? payload.reg : deleteField(),
          updatedAt: serverTimestamp(),
        };
        await updateDoc(scaleRef, updatePayload);
      } else {
        await setDoc(scaleRef, {
          ...payload,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
      cache.scaleJsons[docId] = json;
    } catch (error) {
      handleFirestoreError(error, existed ? OperationType.UPDATE : OperationType.CREATE, scalePath);
    }
  }

  for (const existingId of Object.keys(cache.scaleJsons)) {
    if (!order.includes(existingId)) {
      const delPath = `users/${uid}/scales/${existingId}`;
      try {
        await deleteDoc(doc(db, 'users', uid, 'scales', existingId));
        delete cache.scaleJsons[existingId];
      } catch (error) {
        handleFirestoreError(error, OperationType.DELETE, delPath);
      }
    }
  }

  const metaPayload = sanitizeMetaPayload(state, uid, order);
  const metaJson = JSON.stringify(metaPayload);
  if (cache.metaJson !== metaJson) {
    const metaRef = doc(db, 'users', uid, 'meta', 'state');
    const metaPath = `users/${uid}/meta/state`;
    try {
      if (cache.metaExists) {
        const updateMeta: Record<string, unknown> = {
          order: metaPayload.order,
          cur: metaPayload.cur,
          ym: metaPayload.ym,
          nid: metaPayload.nid,
          seen: metaPayload.seen,
          dom: metaPayload.dom,
          nopt: metaPayload.nopt !== undefined ? metaPayload.nopt : deleteField(),
          ttxt: metaPayload.ttxt !== undefined ? metaPayload.ttxt : deleteField(),
          q: metaPayload.q !== undefined ? metaPayload.q : deleteField(),
          aiC: metaPayload.aiC !== undefined ? metaPayload.aiC : deleteField(),
          updatedAt: serverTimestamp(),
        };
        await updateDoc(metaRef, updateMeta);
      } else {
        await setDoc(metaRef, {
          ...metaPayload,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        cache.metaExists = true;
      }
      cache.metaJson = metaJson;
    } catch (error) {
      handleFirestoreError(
        error,
        cache.metaExists ? OperationType.UPDATE : OperationType.CREATE,
        metaPath,
      );
    }
  }
}
