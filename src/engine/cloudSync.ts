import type { User } from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  enableNetwork,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  type Unsubscribe,
} from 'firebase/firestore';
import {
  auth,
  beginCloudOp,
  db,
  endCloudOp,
  ensureFirestoreNetworkEnabled,
  ensureFreshAuthToken,
  FirestoreOfflineError,
  handleFirestoreError,
  isFirestoreOfflineError,
  OperationType,
} from '../firebase';
import {
  DEFAULT_QUOTE_SETTINGS,
  type FurniturePart,
  type FurnitureProject,
  type MaterialsCatalogConfig,
  type QuoteSettings,
} from '../types/furniture';
import { sanitizeImportedProject } from './storage';

// Validation constants synchronized verbatim with firebase-blueprint.json & firestore.rules
const VALID_ID_REGEX = /^[a-zA-Z0-9_-]+$/;
const MAX_ID_LENGTH = 80;
const MAX_NAME_LENGTH = 80;
const MAX_PARTS = 400;
const MAX_FASTENERS = 2000;
const MAX_CUSTOM_MATERIALS = 100;
const MAX_BUILTIN_OVERRIDES = 60;

/** Ensures any project/doc ID strictly satisfies ^[a-zA-Z0-9_\-]+$ and max length 80 */
export function sanitizeFirestoreId(rawId: string, fallbackPrefix = 'proj'): string {
  const cleaned = rawId.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, MAX_ID_LENGTH);
  if (cleaned.length > 0 && VALID_ID_REGEX.test(cleaned)) {
    return cleaned;
  }
  return `${fallbackPrefix}_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
}

/** Recursively strips undefined keys so Firestore never rejects optional TS fields */
function stripUndefined<T>(value: T): T {
  if (Array.isArray(value)) {
    return value.map((item) => stripUndefined(item)) as unknown as T;
  }
  if (value !== null && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (v !== undefined) {
        out[k] = stripUndefined(v);
      }
    }
    return out as T;
  }
  return value;
}

/**
 * Firestore forbids nested arrays (e.g. customPolygon: [number, number][],
 * customHoles: [number, number][][]).
 * Encode outer polygon & interior hole rings into native Firestore lists of maps.
 */
function encodePartForFirestore(part: FurniturePart): Record<string, unknown> {
  const { customPolygon, customHoles, ...rest } = part;
  const encoded: Record<string, unknown> = stripUndefined({ ...rest });
  if (Array.isArray(customPolygon) && customPolygon.length >= 3) {
    encoded.customPolygonPoints = customPolygon.slice(0, 256).map(([x, y]) => ({
      x: Number.isFinite(x) ? Math.round(x * 10) / 10 : 0,
      y: Number.isFinite(y) ? Math.round(y * 10) / 10 : 0,
    }));
  }
  if (Array.isArray(customHoles) && customHoles.length > 0) {
    const encodedHoles = customHoles
      .slice(0, 16)
      .filter((ring) => Array.isArray(ring) && ring.length >= 3)
      .map((ring) => ({
        points: ring.slice(0, 128).map(([x, y]) => ({
          x: Number.isFinite(x) ? Math.round(x * 10) / 10 : 0,
          y: Number.isFinite(y) ? Math.round(y * 10) / 10 : 0,
        })),
      }));
    if (encodedHoles.length > 0) {
      encoded.customHolesData = encodedHoles;
    }
  }
  return encoded;
}

function decodePointList(rawList: unknown): [number, number][] | null {
  if (!Array.isArray(rawList) || rawList.length < 3) return null;
  const pts: [number, number][] = [];
  for (const pt of rawList) {
    if (pt && typeof pt === 'object') {
      const p = pt as Record<string, unknown>;
      const x = Number(p.x);
      const y = Number(p.y);
      if (Number.isFinite(x) && Number.isFinite(y)) {
        pts.push([x, y]);
      }
    }
  }
  return pts.length >= 3 ? pts : null;
}

function decodePartFromFirestore(raw: unknown): unknown {
  if (!raw || typeof raw !== 'object') return raw;
  const obj = raw as Record<string, unknown>;
  let nextObj: Record<string, unknown> | null = null;

  const polyPts = decodePointList(obj.customPolygonPoints);
  if (polyPts) {
    nextObj = { ...obj, customPolygon: polyPts };
  }

  if (Array.isArray(obj.customHolesData) && obj.customHolesData.length > 0) {
    const holes: [number, number][][] = [];
    for (const h of obj.customHolesData) {
      if (h && typeof h === 'object') {
        const ring = decodePointList((h as Record<string, unknown>).points);
        if (ring) holes.push(ring);
      }
    }
    if (holes.length > 0) {
      nextObj = { ...(nextObj ?? obj), customHoles: holes };
    }
  }

  return nextObj ?? obj;
}

function buildSanitizedProjectFields(project: FurnitureProject, uid: string) {
  const safeId = sanitizeFirestoreId(project.id);
  const safeName = (project.name.trim() || 'Nowy projekt').slice(0, MAX_NAME_LENGTH);
  const safeParts = project.parts.slice(0, MAX_PARTS).map(encodePartForFirestore);
  const safeFasteners = project.fasteners.slice(0, MAX_FASTENERS).map((f) => stripUndefined(f));
  const safeRoom = project.room ? stripUndefined(project.room) : null;
  const safeCabinetConfigs =
    project.cabinetConfigs && Object.keys(project.cabinetConfigs).length > 0
      ? stripUndefined(project.cabinetConfigs)
      : null;
  const safeTimberConfigs =
    project.timberConfigs && Object.keys(project.timberConfigs).length > 0
      ? stripUndefined(project.timberConfigs)
      : null;
  const safeRoofConfigs =
    project.roofConfigs && Object.keys(project.roofConfigs).length > 0
      ? stripUndefined(project.roofConfigs)
      : null;

  return {
    id: safeId,
    ownerId: uid,
    name: safeName,
    parts: safeParts,
    fasteners: safeFasteners,
    room: safeRoom,
    cabinetConfigs: safeCabinetConfigs,
    timberConfigs: safeTimberConfigs,
    roofConfigs: safeRoofConfigs,
    clientUpdatedAt:
      typeof project.updatedAt === 'number' && Number.isFinite(project.updatedAt) && project.updatedAt >= 0
        ? project.updatedAt
        : Date.now(),
  };
}

function sanitizeMaterialsForFirestore(config: MaterialsCatalogConfig): MaterialsCatalogConfig {
  const customMaterials = config.customMaterials
    .slice(0, MAX_CUSTOM_MATERIALS)
    .map((m) => stripUndefined({ ...m, isCustom: true }));
  const overrideEntries = Object.entries(config.builtInOverrides || {}).slice(0, MAX_BUILTIN_OVERRIDES);
  const builtInOverrides: MaterialsCatalogConfig['builtInOverrides'] = {};
  for (const [key, val] of overrideEntries) {
    if (val && typeof val === 'object') {
      (builtInOverrides as Record<string, unknown>)[key] = stripUndefined(val);
    }
  }
  return { customMaterials, builtInOverrides };
}

const MAX_QUOTE_SETTINGS_KEYS = 60;
const ALLOWED_QUOTE_KEYS = new Set<string>(Object.keys(DEFAULT_QUOTE_SETTINGS));

function sanitizeQuoteForFirestore(quote: QuoteSettings): Record<string, unknown> {
  const merged = stripUndefined({ ...DEFAULT_QUOTE_SETTINGS, ...quote }) as Record<string, unknown>;
  const safe: Record<string, unknown> = {};
  let count = 0;
  for (const [key, val] of Object.entries(merged)) {
    if (!ALLOWED_QUOTE_KEYS.has(key)) continue;
    if (count >= MAX_QUOTE_SETTINGS_KEYS) break;
    safe[key] = val;
    count += 1;
  }
  return safe;
}

function rethrowCloudError(
  error: unknown,
  operationType: OperationType,
  path: string
): never {
  if (isFirestoreOfflineError(error)) {
    throw error instanceof FirestoreOfflineError
      ? error
      : new FirestoreOfflineError(
          error instanceof Error ? error.message : String(error)
        );
  }
  handleFirestoreError(error, operationType, path);
}

async function withTransientRetry<T>(
  fn: () => Promise<T>,
  options: { maxAttempts?: number; user?: User | null } = {}
): Promise<T> {
  const { maxAttempts = 3, user } = options;
  let lastError: unknown;
  beginCloudOp();
  try {
    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      try {
        const netReady = await ensureFirestoreNetworkEnabled();
        if (!netReady) {
          throw new FirestoreOfflineError('Device is currently offline.');
        }
        const tokenReady = await ensureFreshAuthToken(user ?? auth.currentUser);
        if (!tokenReady) {
          throw new FirestoreOfflineError(
            'Unable to refresh authentication token while offline.'
          );
        }
        return await fn();
      } catch (error) {
        lastError = error;
        if (!isFirestoreOfflineError(error) || attempt >= maxAttempts) {
          throw error;
        }
        if (typeof navigator !== 'undefined' && navigator.onLine === false) {
          throw error;
        }
        try {
          await enableNetwork(db);
        } catch {
          // ignore if already enabled
        }
        await new Promise((resolve) => setTimeout(resolve, attempt * 1000));
      }
    }
    throw lastError;
  } finally {
    endCloudOp();
  }
}

/** Ensures Master Gate parent profile /users/{uid} exists before writing subcollections */
export async function ensureWorkspaceProfile(user: User): Promise<void> {
  const uid = user.uid;
  const path = `users/${uid}`;
  const ref = doc(db, 'users', uid);
  const displayName = (user.displayName?.trim() || user.email?.split('@')[0] || 'Stolarz')
    .slice(0, MAX_NAME_LENGTH);

  try {
    await withTransientRetry(
      async () => {
        const snap = await getDoc(ref);
        if (!snap.exists()) {
          await setDoc(ref, {
            ownerId: uid,
            displayName,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        } else if (snap.data()?.displayName !== displayName) {
          await updateDoc(ref, {
            displayName,
            updatedAt: serverTimestamp(),
          });
        }
      },
      { user }
    );
  } catch (error) {
    rethrowCloudError(error, OperationType.WRITE, path);
  }
}

/** Real-time subscription to user's private projects (/users/{uid}/projects) */
export function subscribeCloudProjects(
  uid: string,
  onProjects: (projects: FurnitureProject[], cloudIds: Set<string>) => void,
  onError: (err: Error) => void
): Unsubscribe {
  const path = `users/${uid}/projects`;
  // Mandatory ownerId filter matches firestore.rules allow list: existing().ownerId == request.auth.uid
  const q = query(
    collection(db, 'users', uid, 'projects'),
    where('ownerId', '==', uid),
    limit(200)
  );

  return onSnapshot(
    q,
    (snapshot) => {
      const projects: FurnitureProject[] = [];
      const cloudIds = new Set<string>();

      for (const docSnap of snapshot.docs) {
        cloudIds.add(docSnap.id);
        const raw = docSnap.data();
        const decodedParts = Array.isArray(raw.parts)
          ? raw.parts.map(decodePartFromFirestore)
          : [];
        const { project } = sanitizeImportedProject({
          id: docSnap.id,
          name: raw.name,
          parts: decodedParts,
          fasteners: raw.fasteners,
          room: raw.room ?? undefined,
          cabinetConfigs: raw.cabinetConfigs ?? undefined,
          timberConfigs: raw.timberConfigs ?? undefined,
          roofConfigs: raw.roofConfigs ?? undefined,
          updatedAt:
            typeof raw.clientUpdatedAt === 'number' && Number.isFinite(raw.clientUpdatedAt)
              ? raw.clientUpdatedAt
              : Date.now(),
        });
        if (project) {
          projects.push(project);
        }
      }

      projects.sort((a, b) => (b.updatedAt ?? 0) - (a.updatedAt ?? 0));
      onProjects(projects, cloudIds);
    },
    (error) => {
      try {
        rethrowCloudError(error, OperationType.LIST, path);
      } catch (wrapped) {
        onError(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
      }
    }
  );
}

/** One-time read of user's custom materials, prices & quote settings (avoids redundant real-time stream) */
export async function fetchCloudSettings(uid: string): Promise<{
  materialsConfig: MaterialsCatalogConfig;
  quoteSettings: QuoteSettings;
  clientUpdatedAt: number;
} | null> {
  const path = `users/${uid}/settings/workspace`;
  const ref = doc(db, 'users', uid, 'settings', 'workspace');

  try {
    return await withTransientRetry(async () => {
      const snap = await getDoc(ref);
      if (!snap.exists()) {
        return null;
      }
      const data = snap.data();
      const rawMaterials = data.materialsConfig as Partial<MaterialsCatalogConfig> | undefined;
      const materialsConfig: MaterialsCatalogConfig = {
        customMaterials: Array.isArray(rawMaterials?.customMaterials)
          ? rawMaterials.customMaterials
          : [],
        builtInOverrides:
          rawMaterials?.builtInOverrides && typeof rawMaterials.builtInOverrides === 'object'
            ? rawMaterials.builtInOverrides
            : {},
      };
      const rawQuote = (data.quoteSettings || {}) as Partial<QuoteSettings>;
      const quoteSettings: QuoteSettings = {
        ...DEFAULT_QUOTE_SETTINGS,
        ...rawQuote,
        vatPercent: rawQuote.vatPercent === 8 ? 8 : 23,
      };
      const clientUpdatedAt =
        typeof data.clientUpdatedAt === 'number' && Number.isFinite(data.clientUpdatedAt)
          ? data.clientUpdatedAt
          : 0;
      return { materialsConfig, quoteSettings, clientUpdatedAt };
    });
  } catch (error) {
    rethrowCloudError(error, OperationType.GET, path);
  }
}

/** Real-time subscription to user's custom materials, prices & quote settings */
export function subscribeCloudSettings(
  uid: string,
  onSettings: (settings: {
    materialsConfig: MaterialsCatalogConfig;
    quoteSettings: QuoteSettings;
    clientUpdatedAt: number;
  } | null) => void,
  onError: (err: Error) => void
): Unsubscribe {
  const path = `users/${uid}/settings/workspace`;
  const ref = doc(db, 'users', uid, 'settings', 'workspace');

  return onSnapshot(
    ref,
    (snap) => {
      if (!snap.exists()) {
        onSettings(null);
        return;
      }
      const data = snap.data();
      const rawMaterials = data.materialsConfig as Partial<MaterialsCatalogConfig> | undefined;
      const materialsConfig: MaterialsCatalogConfig = {
        customMaterials: Array.isArray(rawMaterials?.customMaterials)
          ? rawMaterials.customMaterials
          : [],
        builtInOverrides:
          rawMaterials?.builtInOverrides && typeof rawMaterials.builtInOverrides === 'object'
            ? rawMaterials.builtInOverrides
            : {},
      };
      const rawQuote = (data.quoteSettings || {}) as Partial<QuoteSettings>;
      const quoteSettings: QuoteSettings = {
        ...DEFAULT_QUOTE_SETTINGS,
        ...rawQuote,
        vatPercent: rawQuote.vatPercent === 8 ? 8 : 23,
      };
      const clientUpdatedAt =
        typeof data.clientUpdatedAt === 'number' && Number.isFinite(data.clientUpdatedAt)
          ? data.clientUpdatedAt
          : 0;
      onSettings({ materialsConfig, quoteSettings, clientUpdatedAt });
    },
    (error) => {
      try {
        rethrowCloudError(error, OperationType.GET, path);
      } catch (wrapped) {
        onError(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
      }
    }
  );
}

/** Saves (creates or updates) a single furniture project in Firestore */
export async function saveCloudProject(
  uid: string,
  project: FurnitureProject,
  knownCloudIds?: Set<string>
): Promise<string> {
  const fields = buildSanitizedProjectFields(project, uid);
  const path = `users/${uid}/projects/${fields.id}`;
  const ref = doc(db, 'users', uid, 'projects', fields.id);

  // Guard against Firestore's strict 1 MiB document size ceiling
  const approxBytes = new TextEncoder().encode(JSON.stringify(fields)).length;
  if (approxBytes > 950_000) {
    throw new Error(
      `Projekt „${fields.name}” przekracza limit rozmiaru dokumentu chmury (~1 MB). Podziel projekt na mniejsze moduły lub wyeksportuj kopię JSON.`
    );
  }

  try {
    await withTransientRetry(async () => {
      let existsInCloud = knownCloudIds ? knownCloudIds.has(fields.id) : false;
      if (!existsInCloud) {
        const snap = await getDoc(ref);
        existsInCloud = snap.exists();
      }

      if (existsInCloud) {
        await updateDoc(ref, {
          name: fields.name,
          parts: fields.parts,
          fasteners: fields.fasteners,
          room: fields.room,
          cabinetConfigs: fields.cabinetConfigs,
          timberConfigs: fields.timberConfigs,
          roofConfigs: fields.roofConfigs,
          clientUpdatedAt: fields.clientUpdatedAt,
          updatedAt: serverTimestamp(),
        });
      } else {
        await setDoc(ref, {
          ...fields,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        knownCloudIds?.add(fields.id);
      }
    });
    return fields.id;
  } catch (error) {
    rethrowCloudError(error, OperationType.WRITE, path);
  }
}

/** Deletes a project document from Firestore */
export async function deleteCloudProject(uid: string, projectId: string): Promise<void> {
  const safeId = sanitizeFirestoreId(projectId);
  const path = `users/${uid}/projects/${safeId}`;
  const ref = doc(db, 'users', uid, 'projects', safeId);

  try {
    await withTransientRetry(async () => {
      await deleteDoc(ref);
    });
  } catch (error) {
    rethrowCloudError(error, OperationType.DELETE, path);
  }
}

/** Saves custom warehouse materials catalog & commercial quote settings */
export async function saveCloudWorkspaceSettings(
  uid: string,
  materialsConfig: MaterialsCatalogConfig,
  quoteSettings: QuoteSettings,
  clientUpdatedAt = Date.now()
): Promise<void> {
  const path = `users/${uid}/settings/workspace`;
  const ref = doc(db, 'users', uid, 'settings', 'workspace');
  const safeMaterials = sanitizeMaterialsForFirestore(materialsConfig);
  const safeQuote = sanitizeQuoteForFirestore(quoteSettings);

  try {
    await withTransientRetry(async () => {
      const snap = await getDoc(ref);
      if (snap.exists()) {
        await updateDoc(ref, {
          materialsConfig: safeMaterials,
          quoteSettings: safeQuote,
          clientUpdatedAt,
          updatedAt: serverTimestamp(),
        });
      } else {
        await setDoc(ref, {
          ownerId: uid,
          materialsConfig: safeMaterials,
          quoteSettings: safeQuote,
          clientUpdatedAt,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
    });
  } catch (error) {
    rethrowCloudError(error, OperationType.WRITE, path);
  }
}

/* ==================== Cloud 3D Templates (/users/{uid}/templates) ==================== */

const VALID_TEMPLATE_CATEGORIES = new Set<
  import('../data/templates').FurnitureTemplateMeta['category']
>(['Ogród i DIY', 'Magazynowe i OSB', 'Kuchenne', 'Domowe', 'Warsztat']);

function buildSanitizedTemplateFields(
  tpl: import('../data/templates').FurnitureTemplateMeta,
  uid: string
) {
  const safeId = sanitizeFirestoreId(tpl.id, 'tpl');
  const safeName = (tpl.name.trim() || 'Szablon 3D').slice(0, MAX_NAME_LENGTH);
  const safeSubtitle = (tpl.subtitle.trim() || 'Gotowy projekt 3D').slice(0, 160);
  const safeCategory = VALID_TEMPLATE_CATEGORIES.has(tpl.category) ? tpl.category : 'Domowe';
  const projFields = buildSanitizedProjectFields(tpl.project, uid);

  return {
    id: safeId,
    ownerId: uid,
    name: safeName,
    subtitle: safeSubtitle,
    category: safeCategory,
    project: {
      id: projFields.id,
      name: projFields.name,
      parts: projFields.parts,
      fasteners: projFields.fasteners,
      room: projFields.room,
      cabinetConfigs: projFields.cabinetConfigs,
      timberConfigs: projFields.timberConfigs,
      roofConfigs: projFields.roofConfigs,
    },
  };
}

/** One-time fetch of starter & custom templates stored in Firestore (quota-efficient, avoids extra watch stream) */
export async function fetchCloudTemplates(
  uid: string
): Promise<import('../data/templates').FurnitureTemplateMeta[]> {
  const path = `users/${uid}/templates`;
  const q = query(
    collection(db, 'users', uid, 'templates'),
    where('ownerId', '==', uid),
    limit(100)
  );

  try {
    return await withTransientRetry(async () => {
      const snapshot = await getDocs(q);
      const result: import('../data/templates').FurnitureTemplateMeta[] = [];
      for (const docSnap of snapshot.docs) {
        const raw = docSnap.data();
        const rawProj = raw.project && typeof raw.project === 'object' ? raw.project : null;
        if (!rawProj) continue;
        const decodedParts = Array.isArray(rawProj.parts)
          ? rawProj.parts.map(decodePartFromFirestore)
          : [];
        const { project } = sanitizeImportedProject({
          id: typeof rawProj.id === 'string' ? rawProj.id : docSnap.id,
          name: typeof rawProj.name === 'string' ? rawProj.name : raw.name,
          parts: decodedParts,
          fasteners: rawProj.fasteners,
          room: rawProj.room ?? undefined,
          cabinetConfigs: rawProj.cabinetConfigs ?? undefined,
          timberConfigs: rawProj.timberConfigs ?? undefined,
          roofConfigs: rawProj.roofConfigs ?? undefined,
          updatedAt: Date.now(),
        });
        if (!project) continue;
        const rawCat = raw.category as import('../data/templates').FurnitureTemplateMeta['category'];
        const category = VALID_TEMPLATE_CATEGORIES.has(rawCat) ? rawCat : 'Domowe';
        result.push({
          id: docSnap.id,
          name: typeof raw.name === 'string' && raw.name.trim() ? raw.name.trim() : project.name,
          subtitle:
            typeof raw.subtitle === 'string' && raw.subtitle.trim()
              ? raw.subtitle.trim()
              : `${project.parts.length} elementów`,
          category,
          project,
        });
      }
      result.sort((a, b) => a.name.localeCompare(b.name, 'pl'));
      return result;
    });
  } catch (error) {
    rethrowCloudError(error, OperationType.LIST, path);
  }
}

/** Real-time subscription to starter & custom templates stored in Firestore */
export function subscribeCloudTemplates(
  uid: string,
  onTemplates: (templates: import('../data/templates').FurnitureTemplateMeta[]) => void,
  onError: (err: Error) => void
): Unsubscribe {
  const path = `users/${uid}/templates`;
  const q = query(
    collection(db, 'users', uid, 'templates'),
    where('ownerId', '==', uid),
    limit(100)
  );

  return onSnapshot(
    q,
    (snapshot) => {
      const result: import('../data/templates').FurnitureTemplateMeta[] = [];
      for (const docSnap of snapshot.docs) {
        const raw = docSnap.data();
        const rawProj = raw.project && typeof raw.project === 'object' ? raw.project : null;
        if (!rawProj) continue;
        const decodedParts = Array.isArray(rawProj.parts)
          ? rawProj.parts.map(decodePartFromFirestore)
          : [];
        const { project } = sanitizeImportedProject({
          id: typeof rawProj.id === 'string' ? rawProj.id : docSnap.id,
          name: typeof rawProj.name === 'string' ? rawProj.name : raw.name,
          parts: decodedParts,
          fasteners: rawProj.fasteners,
          room: rawProj.room ?? undefined,
          cabinetConfigs: rawProj.cabinetConfigs ?? undefined,
          timberConfigs: rawProj.timberConfigs ?? undefined,
          roofConfigs: rawProj.roofConfigs ?? undefined,
          updatedAt: Date.now(),
        });
        if (!project) continue;
        const rawCat = raw.category as import('../data/templates').FurnitureTemplateMeta['category'];
        const category = VALID_TEMPLATE_CATEGORIES.has(rawCat) ? rawCat : 'Domowe';
        result.push({
          id: docSnap.id,
          name: typeof raw.name === 'string' && raw.name.trim() ? raw.name.trim() : project.name,
          subtitle:
            typeof raw.subtitle === 'string' && raw.subtitle.trim()
              ? raw.subtitle.trim()
              : `${project.parts.length} elementów`,
          category,
          project,
        });
      }
      result.sort((a, b) => a.name.localeCompare(b.name, 'pl'));
      onTemplates(result);
    },
    (error) => {
      try {
        rethrowCloudError(error, OperationType.LIST, path);
      } catch (wrapped) {
        onError(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
      }
    }
  );
}

/** Saves (creates or updates) a reusable template in Firestore */
export async function saveCloudTemplate(
  uid: string,
  template: import('../data/templates').FurnitureTemplateMeta
): Promise<string> {
  const fields = buildSanitizedTemplateFields(template, uid);
  const path = `users/${uid}/templates/${fields.id}`;
  const ref = doc(db, 'users', uid, 'templates', fields.id);

  try {
    await withTransientRetry(async () => {
      const snap = await getDoc(ref);
      if (snap.exists()) {
        await updateDoc(ref, {
          name: fields.name,
          subtitle: fields.subtitle,
          category: fields.category,
          project: fields.project,
          updatedAt: serverTimestamp(),
        });
      } else {
        await setDoc(ref, {
          ...fields,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
    });
    return fields.id;
  } catch (error) {
    rethrowCloudError(error, OperationType.WRITE, path);
  }
}

/** Deletes a template from Firestore */
export async function deleteCloudTemplate(uid: string, templateId: string): Promise<void> {
  const safeId = sanitizeFirestoreId(templateId, 'tpl');
  const path = `users/${uid}/templates/${safeId}`;
  const ref = doc(db, 'users', uid, 'templates', safeId);

  try {
    await withTransientRetry(async () => {
      await deleteDoc(ref);
    });
  } catch (error) {
    rethrowCloudError(error, OperationType.DELETE, path);
  }
}

/** Seeds starter sample projects into Firestore once so templates are always served from cloud */
export async function seedStarterTemplatesToCloud(
  uid: string,
  starters: import('../data/templates').FurnitureTemplateMeta[]
): Promise<void> {
  for (const tpl of starters) {
    await saveCloudTemplate(uid, tpl);
  }
}

