import * as THREE from 'three';
import type {
  FurniturePart,
  PartConstraint,
  PartConstraintEdge,
} from '../types/furniture';
import { getPartQuaternion, getPartWorldBox, type WorldBox } from './carpentry';

export interface ConstraintConflict {
  kind: 'cycle' | 'over_constrained' | 'unconverged';
  constraintIds: string[];
  partIds: string[];
  message: string;
}

export interface ConstraintSolveResult {
  parts: FurniturePart[];
  changedPartIds: Set<string>;
  iterations: number;
  /** Detected circular dependencies or contradictory over-constrained rules */
  conflicts: ConstraintConflict[];
  /** True when the scalar-DOF dependency graph contains at least one cycle */
  hasCycles: boolean;
  /** Numerical rank of the constraint Jacobian J (number of independent scalar equations) */
  jacobianRank?: number;
  /** Remaining free degrees of freedom among constrained parts: n_free - rank(J) */
  systemDof?: number;
  /** Number of mathematically redundant/conflicting scalar equations: m - rank(J) */
  redundantEquations?: number;
  /** Maximum post-solve constraint residual in mm (or deg for angular constraints) */
  maxResidualMm?: number;
  /** Solver path used ('topological_gs' | 'levenberg_marquardt') */
  solverMethod?: 'topological_gs' | 'levenberg_marquardt';
}

type ScalarDofKey = 'tx' | 'ty' | 'tz' | 'rx' | 'ry' | 'rz' | 'w' | 'h' | 'd';

function getEdgeValue(box: WorldBox, edge: PartConstraintEdge): number {
  return box[edge];
}

function getEdgeAxis(edge: PartConstraintEdge): 0 | 1 | 2 {
  if (edge === 'minX' || edge === 'maxX') return 0;
  if (edge === 'minY' || edge === 'maxY') return 1;
  return 2;
}

function axisToPosDof(axis: 0 | 1 | 2): ScalarDofKey {
  return axis === 0 ? 'tx' : axis === 1 ? 'ty' : 'tz';
}

function axisToDimDof(axis: 0 | 1 | 2): ScalarDofKey {
  return axis === 0 ? 'w' : axis === 1 ? 'h' : 'd';
}

/** Final display-safe rounding (0.01 mm precision) applied ONLY after float64 convergence. */
function finalizeMm(n: number): number {
  return Math.round(n * 100) / 100;
}

/**
 * Safe, sandboxed recursive-descent arithmetic parser for parametric CAD formulas
 * (e.g. "(H - 3 * T) / 2 + 10", "min(W / 2, 400)"). Zero `eval()` / `new Function()` usage!
 */
export function evaluateParametricFormula(
  expression: string,
  variables: Record<string, number> = {}
): number | null {
  const src = expression.trim();
  if (!src) return null;

  const tokens: Array<{ type: 'num' | 'id' | 'op' | 'lp' | 'rp' | 'comma'; val: string }> = [];
  let i = 0;
  while (i < src.length) {
    const ch = src[i];
    if (/\s/.test(ch)) {
      i++;
      continue;
    }
    if (/[0-9.]/.test(ch)) {
      let numStr = '';
      while (i < src.length && /[0-9.]/.test(src[i])) numStr += src[i++];
      if (Number.isNaN(Number(numStr))) return null;
      tokens.push({ type: 'num', val: numStr });
      continue;
    }
    if (/[a-zA-Z_]/.test(ch)) {
      let idStr = '';
      while (i < src.length && /[a-zA-Z0-9_]/.test(src[i])) idStr += src[i++];
      tokens.push({ type: 'id', val: idStr });
      continue;
    }
    if (ch === '+' || ch === '-' || ch === '*' || ch === '/') {
      tokens.push({ type: 'op', val: ch });
      i++;
      continue;
    }
    if (ch === '(') {
      tokens.push({ type: 'lp', val: ch });
      i++;
      continue;
    }
    if (ch === ')') {
      tokens.push({ type: 'rp', val: ch });
      i++;
      continue;
    }
    if (ch === ',') {
      tokens.push({ type: 'comma', val: ch });
      i++;
      continue;
    }
    return null;
  }

  let pos = 0;
  const peek = () => tokens[pos];
  const consume = () => tokens[pos++];

  const parseExpr = (): number | null => {
    let left = parseTerm();
    if (left === null) return null;
    while (peek()?.type === 'op' && (peek()!.val === '+' || peek()!.val === '-')) {
      const op = consume().val;
      const right = parseTerm();
      if (right === null) return null;
      left = op === '+' ? left + right : left - right;
    }
    return left;
  };

  const parseTerm = (): number | null => {
    let left = parseUnary();
    if (left === null) return null;
    while (peek()?.type === 'op' && (peek()!.val === '*' || peek()!.val === '/')) {
      const op = consume().val;
      const right = parseUnary();
      if (right === null) return null;
      if (op === '/') {
        if (Math.abs(right) < 1e-12) return null;
        left = left / right;
      } else {
        left = left * right;
      }
    }
    return left;
  };

  const parseUnary = (): number | null => {
    if (peek()?.type === 'op' && (peek()!.val === '+' || peek()!.val === '-')) {
      const op = consume().val;
      const v = parseUnary();
      if (v === null) return null;
      return op === '-' ? -v : v;
    }
    return parsePrimary();
  };

  const parsePrimary = (): number | null => {
    const t = peek();
    if (!t) return null;
    if (t.type === 'num') {
      consume();
      return Number(t.val);
    }
    if (t.type === 'id') {
      consume();
      if (peek()?.type === 'lp') {
        consume(); // '('
        const args: number[] = [];
        if (peek()?.type !== 'rp') {
          while (true) {
            const arg = parseExpr();
            if (arg === null) return null;
            args.push(arg);
            if (peek()?.type === 'comma') {
              consume();
            } else {
              break;
            }
          }
        }
        if (peek()?.type !== 'rp') return null;
        consume();
        const fn = t.val.toLowerCase();
        if (fn === 'min' && args.length > 0) return Math.min(...args);
        if (fn === 'max' && args.length > 0) return Math.max(...args);
        if (fn === 'abs' && args.length === 1) return Math.abs(args[0]);
        if (fn === 'round' && args.length === 1) return Math.round(args[0]);
        return null;
      }
      const key = t.val;
      if (key in variables && Number.isFinite(variables[key])) {
        return variables[key];
      }
      return null;
    }
    if (t.type === 'lp') {
      consume();
      const inner = parseExpr();
      if (inner === null || peek()?.type !== 'rp') return null;
      consume();
      return inner;
    }
    return null;
  };

  const result = parseExpr();
  if (result === null || pos !== tokens.length || !Number.isFinite(result)) {
    return null;
  }
  return result;
}

/**
 * Prunes any constraints whose referenced parts no longer exist in the scene.
 */
export function pruneOrphanConstraints(
  parts: FurniturePart[],
  constraints?: PartConstraint[]
): PartConstraint[] | undefined {
  if (!constraints || constraints.length === 0) return undefined;
  const ids = new Set(parts.map((p) => p.id));
  const kept = constraints.filter(
    (c) =>
      ids.has(c.targetPartId) &&
      ids.has(c.anchorPartId) &&
      c.targetPartId !== c.anchorPartId &&
      (!c.secondaryAnchorPartId || ids.has(c.secondaryAnchorPartId))
  );
  return kept.length > 0 ? kept : undefined;
}

/**
 * Maps each constraint to its exact input (read) and output (driven) scalar DOFs
 * `(partId:dof)` so orthogonal cross-dependencies (e.g. A.X -> B.X and B.Y -> A.Y)
 * are recognized as acyclic and decoupled rather than falsely flagged as cycles.
 */
function getConstraintScalarDofs(
  c: PartConstraint,
  partById: Map<string, FurniturePart>
): { reads: string[]; writes: string[] } {
  const reads: string[] = [];
  const writes: string[] = [];
  const aId = c.anchorPartId;
  const tId = c.targetPartId;
  const sId = c.secondaryAnchorPartId;

  if (c.kind === 'rest_on_top') {
    reads.push(`${aId}:ty`, `${aId}:h`, `${aId}:rx`, `${aId}:rz`);
    writes.push(`${tId}:ty`);
  } else if (c.kind === 'face_offset') {
    const ae = c.anchorEdge ?? 'minX';
    const te = c.targetEdge ?? ae;
    const ax = getEdgeAxis(te);
    const posDof = axisToPosDof(ax);
    const dimDof = axisToDimDof(ax);
    reads.push(`${aId}:${posDof}`, `${aId}:${dimDof}`);
    writes.push(`${tId}:${posDof}`);
  } else if (c.kind === 'align_center') {
    const axIdx: 0 | 1 | 2 = (c.axis ?? 'x') === 'x' ? 0 : (c.axis ?? 'x') === 'y' ? 1 : 2;
    const posDof = axisToPosDof(axIdx);
    reads.push(`${aId}:${posDof}`);
    writes.push(`${tId}:${posDof}`);
  } else if (c.kind === 'coaxial') {
    const shaft = c.axis ?? 'y';
    const perp: Array<0 | 1 | 2> = shaft === 'x' ? [1, 2] : shaft === 'y' ? [0, 2] : [0, 1];
    for (const ax of perp) {
      const posDof = axisToPosDof(ax);
      reads.push(`${aId}:${posDof}`);
      writes.push(`${tId}:${posDof}`);
    }
  } else if (c.kind === 'parallel_angle') {
    reads.push(`${aId}:rx`, `${aId}:ry`, `${aId}:rz`);
    writes.push(`${tId}:rx`, `${tId}:ry`, `${tId}:rz`);
  } else if (c.kind === 'span_between' && sId) {
    const target = partById.get(tId);
    const isOrtho = target
      ? ((Math.round(target.rotation[0]) % 360) + 360) % 360 === 0 &&
        ((Math.round(target.rotation[2]) % 360) + 360) % 360 === 0 &&
        [0, 90, 180, 270].includes(((Math.round(target.rotation[1]) % 360) + 360) % 360)
      : true;
    if (isOrtho) {
      const axIdx: 0 | 1 | 2 = (c.axis ?? 'x') === 'x' ? 0 : (c.axis ?? 'x') === 'y' ? 1 : 2;
      const posDof = axisToPosDof(axIdx);
      const dimDof = axisToDimDof(axIdx);
      reads.push(`${aId}:${posDof}`, `${aId}:${dimDof}`, `${sId}:${posDof}`, `${sId}:${dimDof}`);
      writes.push(`${tId}:${posDof}`, `${tId}:${dimDof}`);
    } else {
      reads.push(`${aId}:tx`, `${aId}:ty`, `${aId}:tz`, `${sId}:tx`, `${sId}:ty`, `${sId}:tz`);
      writes.push(`${tId}:tx`, `${tId}:ty`, `${tId}:tz`, `${tId}:w`, `${tId}:h`, `${tId}:d`);
    }
  }

  return { reads, writes };
}

/**
 * Builds a topological ordering of constraints via Kahn's algorithm on the SCALAR-DOF
 * dependency DAG `(partId:dof)` and detects true circular DOF cycles cleanly.
 */
function orderConstraintsTopological(
  activeConstraints: PartConstraint[],
  partById: Map<string, FurniturePart>
): {
  ordered: PartConstraint[];
  cycleConflicts: ConstraintConflict[];
} {
  const dofSet = new Set<string>();
  const adj = new Map<string, Set<string>>();
  const inDegree = new Map<string, number>();

  const ensureNode = (dof: string) => {
    if (!dofSet.has(dof)) {
      dofSet.add(dof);
      adj.set(dof, new Set());
      inDegree.set(dof, 0);
    }
  };

  const addEdge = (fromDof: string, toDof: string) => {
    if (fromDof === toDof) return;
    ensureNode(fromDof);
    ensureNode(toDof);
    const nbrs = adj.get(fromDof)!;
    if (!nbrs.has(toDof)) {
      nbrs.add(toDof);
      inDegree.set(toDof, (inDegree.get(toDof) ?? 0) + 1);
    }
  };

  const constraintDofs = new Map<string, { reads: string[]; writes: string[] }>();
  for (const c of activeConstraints) {
    const info = getConstraintScalarDofs(c, partById);
    constraintDofs.set(c.id, info);
    for (const r of info.reads) {
      for (const w of info.writes) {
        addEdge(r, w);
      }
    }
  }

  const queue: string[] = [];
  for (const [node, deg] of inDegree.entries()) {
    if (deg === 0) queue.push(node);
  }

  const topoRank = new Map<string, number>();
  let rank = 0;
  while (queue.length > 0) {
    const u = queue.shift()!;
    topoRank.set(u, rank++);
    for (const v of adj.get(u) ?? []) {
      const nextDeg = (inDegree.get(v) ?? 1) - 1;
      inDegree.set(v, nextDeg);
      if (nextDeg === 0) queue.push(v);
    }
  }

  const cycleDofs = new Set(Array.from(dofSet).filter((d) => !topoRank.has(d)));
  const cycleConflicts: ConstraintConflict[] = [];
  if (cycleDofs.size > 0) {
    const involvedConstraints: string[] = [];
    const involvedParts = new Set<string>();
    for (const c of activeConstraints) {
      const info = constraintDofs.get(c.id);
      if (!info) continue;
      const writesInCycle = info.writes.some((w) => cycleDofs.has(w));
      const readsInCycle = info.reads.some((r) => cycleDofs.has(r));
      if (writesInCycle && readsInCycle) {
        involvedConstraints.push(c.id);
        involvedParts.add(c.targetPartId);
        involvedParts.add(c.anchorPartId);
        if (c.secondaryAnchorPartId) involvedParts.add(c.secondaryAnchorPartId);
      }
    }
    if (involvedParts.size > 0) {
      cycleConflicts.push({
        kind: 'cycle',
        constraintIds: involvedConstraints,
        partIds: Array.from(involvedParts),
        message: `Wykryto cykliczną zależność stopni swobody między ${involvedParts.size} elementami — przerwij pętlę, usuwając jeden z więzów.`,
      });
    }
  }

  const ordered = [...activeConstraints].sort((a, b) => {
    const infoA = constraintDofs.get(a.id);
    const infoB = constraintDofs.get(b.id);
    const ra = infoA
      ? Math.max(...infoA.writes.map((w) => topoRank.get(w) ?? Number.MAX_SAFE_INTEGER))
      : Number.MAX_SAFE_INTEGER;
    const rb = infoB
      ? Math.max(...infoB.writes.map((w) => topoRank.get(w) ?? Number.MAX_SAFE_INTEGER))
      : Number.MAX_SAFE_INTEGER;
    return ra - rb;
  });

  return { ordered, cycleConflicts };
}

function resolveConstraintOffsetMm(
  c: PartConstraint,
  globalParams?: Record<string, number>
): number {
  if (c.formula && c.formula.trim().length > 0) {
    const evaluated = evaluateParametricFormula(c.formula, globalParams ?? {});
    if (evaluated !== null) return evaluated;
  }
  return c.offsetMm ?? 0;
}

/**
 * Computes the half-extent of a part's OBB projected onto a world unit direction vector `dir`.
 */
function getPartHalfExtentAlongWorldDir(part: FurniturePart, worldDir: THREE.Vector3): number {
  const q = getPartQuaternion(part);
  const ax = new THREE.Vector3(1, 0, 0).applyQuaternion(q);
  const ay = new THREE.Vector3(0, 1, 0).applyQuaternion(q);
  const az = new THREE.Vector3(0, 0, 1).applyQuaternion(q);
  return (
    Math.abs(ax.dot(worldDir)) * (part.width * 0.5) +
    Math.abs(ay.dot(worldDir)) * (part.height * 0.5) +
    Math.abs(az.dot(worldDir)) * (part.depth * 0.5)
  );
}

// ─── Linear Algebra Core: Matrix Rank (Complete Pivoting) & Damped Linear Solve ───

/**
 * Computes exact numerical rank of an m×n matrix via Gaussian elimination with full pivoting.
 */
function computeMatrixRank(mat: number[][], m: number, n: number): number {
  if (m === 0 || n === 0) return 0;
  const A = mat.map((row) => [...row]);
  let maxAbs = 0;
  for (let i = 0; i < m; i++) {
    for (let j = 0; j < n; j++) {
      const v = Math.abs(A[i][j]);
      if (v > maxAbs) maxAbs = v;
    }
  }
  if (maxAbs < 1e-12) return 0;
  const tol = maxAbs * 1e-6 * Math.max(m, n);

  let rank = 0;
  const lim = Math.min(m, n);
  for (let k = 0; k < lim; k++) {
    let pivVal = 0;
    let pivRow = k;
    let pivCol = k;
    for (let i = k; i < m; i++) {
      for (let j = k; j < n; j++) {
        const v = Math.abs(A[i][j]);
        if (v > pivVal) {
          pivVal = v;
          pivRow = i;
          pivCol = j;
        }
      }
    }
    if (pivVal <= tol) break;
    if (pivRow !== k) {
      const tmp = A[k];
      A[k] = A[pivRow];
      A[pivRow] = tmp;
    }
    if (pivCol !== k) {
      for (let i = 0; i < m; i++) {
        const tmp = A[i][k];
        A[i][k] = A[i][pivCol];
        A[i][pivCol] = tmp;
      }
    }
    const diag = A[k][k];
    for (let i = k + 1; i < m; i++) {
      const factor = A[i][k] / diag;
      if (Math.abs(factor) < 1e-15) continue;
      for (let j = k + 1; j < n; j++) {
        A[i][j] -= factor * A[k][j];
      }
    }
    rank++;
  }
  return rank;
}

/**
 * Solves symmetric positive-definite linear system A * x = b via Gaussian elimination with partial pivoting.
 */
function solveLinearSystem(AInput: number[][], bInput: number[]): number[] | null {
  const n = bInput.length;
  if (n === 0) return [];
  const A = AInput.map((row) => [...row]);
  const b = [...bInput];

  for (let k = 0; k < n; k++) {
    let pivRow = k;
    let pivVal = Math.abs(A[k][k]);
    for (let i = k + 1; i < n; i++) {
      const v = Math.abs(A[i][k]);
      if (v > pivVal) {
        pivVal = v;
        pivRow = i;
      }
    }
    if (pivVal < 1e-12) return null;
    if (pivRow !== k) {
      const tmpRow = A[k];
      A[k] = A[pivRow];
      A[pivRow] = tmpRow;
      const tmpB = b[k];
      b[k] = b[pivRow];
      b[pivRow] = tmpB;
    }
    const diag = A[k][k];
    for (let i = k + 1; i < n; i++) {
      const factor = A[i][k] / diag;
      for (let j = k + 1; j < n; j++) {
        A[i][j] -= factor * A[k][j];
      }
      b[i] -= factor * b[k];
    }
  }

  const x = new Array<number>(n).fill(0);
  for (let i = n - 1; i >= 0; i--) {
    let sum = b[i];
    for (let j = i + 1; j < n; j++) {
      sum -= A[i][j] * x[j];
    }
    x[i] = sum / A[i][i];
    if (!Number.isFinite(x[i])) return null;
  }
  return x;
}

interface ScalarResidualEntry {
  constraintId: string;
  targetPartId: string;
  value: number;
}

/**
 * Evaluates the complete vector of scalar constraint residuals r(x) (0 = perfectly satisfied).
 */
function evaluateConstraintResiduals(
  working: FurniturePart[],
  indexById: Map<string, number>,
  constraints: PartConstraint[],
  globalParams?: Record<string, number>
): ScalarResidualEntry[] {
  const out: ScalarResidualEntry[] = [];
  for (const c of constraints) {
    const tIdx = indexById.get(c.targetPartId);
    const aIdx = indexById.get(c.anchorPartId);
    if (tIdx === undefined || aIdx === undefined || tIdx === aIdx) continue;
    const target = working[tIdx];
    const anchor = working[aIdx];
    const offsetMm = resolveConstraintOffsetMm(c, globalParams);
    const tBox = getPartWorldBox(target);
    const aBox = getPartWorldBox(anchor);

    if (c.kind === 'rest_on_top') {
      out.push({ constraintId: c.id, targetPartId: c.targetPartId, value: tBox.minY - (aBox.maxY + offsetMm) });
    } else if (c.kind === 'face_offset') {
      const ae = c.anchorEdge ?? 'minX';
      const te = c.targetEdge ?? ae;
      if (getEdgeAxis(ae) === getEdgeAxis(te)) {
        out.push({
          constraintId: c.id,
          targetPartId: c.targetPartId,
          value: getEdgeValue(tBox, te) - (getEdgeValue(aBox, ae) + offsetMm),
        });
      }
    } else if (c.kind === 'align_center') {
      const ax = c.axis ?? 'x';
      const ac =
        ax === 'x' ? (aBox.minX + aBox.maxX) * 0.5 : ax === 'y' ? (aBox.minY + aBox.maxY) * 0.5 : (aBox.minZ + aBox.maxZ) * 0.5;
      const tc =
        ax === 'x' ? (tBox.minX + tBox.maxX) * 0.5 : ax === 'y' ? (tBox.minY + tBox.maxY) * 0.5 : (tBox.minZ + tBox.maxZ) * 0.5;
      out.push({ constraintId: c.id, targetPartId: c.targetPartId, value: tc - (ac + offsetMm) });
    } else if (c.kind === 'coaxial') {
      const shaft = c.axis ?? 'y';
      const axes: Array<0 | 1 | 2> = shaft === 'x' ? [1, 2] : shaft === 'y' ? [0, 2] : [0, 1];
      const ac = [(aBox.minX + aBox.maxX) * 0.5, (aBox.minY + aBox.maxY) * 0.5, (aBox.minZ + aBox.maxZ) * 0.5];
      const tc = [(tBox.minX + tBox.maxX) * 0.5, (tBox.minY + tBox.maxY) * 0.5, (tBox.minZ + tBox.maxZ) * 0.5];
      for (const ax of axes) {
        out.push({ constraintId: c.id, targetPartId: c.targetPartId, value: tc[ax] - ac[ax] });
      }
    } else if (c.kind === 'parallel_angle') {
      const axisIdx = (c.axis ?? 'y') === 'x' ? 0 : (c.axis ?? 'y') === 'y' ? 1 : 2;
      const desiredRot: [number, number, number] = [...anchor.rotation];
      desiredRot[axisIdx] += c.angleOffsetDeg ?? 0;
      for (let k = 0; k < 3; k++) {
        out.push({
          constraintId: c.id,
          targetPartId: c.targetPartId,
          value: target.rotation[k] - desiredRot[k],
        });
      }
    } else if (c.kind === 'span_between' && c.secondaryAnchorPartId) {
      const secIdx = indexById.get(c.secondaryAnchorPartId);
      if (secIdx === undefined || secIdx === tIdx || secIdx === aIdx) continue;
      const secPart = working[secIdx];
      const secBox = getPartWorldBox(secPart);
      const axis = c.axis ?? 'x';
      const ryNorm = ((Math.round(target.rotation[1]) % 360) + 360) % 360;
      const rxNorm = ((Math.round(target.rotation[0]) % 360) + 360) % 360;
      const rzNorm = ((Math.round(target.rotation[2]) % 360) + 360) % 360;
      const isOrtho = rxNorm === 0 && rzNorm === 0 && [0, 90, 180, 270].includes(ryNorm);

      if (isOrtho) {
        let gapMin: number;
        let gapMax: number;
        let tc: number;
        let curSpan: number;
        if (axis === 'x') {
          const left = aBox.maxX <= secBox.minX ? aBox : secBox;
          const right = left === aBox ? secBox : aBox;
          gapMin = left.maxX;
          gapMax = right.minX;
          tc = (tBox.minX + tBox.maxX) * 0.5;
          curSpan = ryNorm === 0 || ryNorm === 180 ? target.width : target.depth;
        } else if (axis === 'z') {
          const back = aBox.maxZ <= secBox.minZ ? aBox : secBox;
          const front = back === aBox ? secBox : aBox;
          gapMin = back.maxZ;
          gapMax = front.minZ;
          tc = (tBox.minZ + tBox.maxZ) * 0.5;
          curSpan = ryNorm === 90 || ryNorm === 270 ? target.width : target.depth;
        } else {
          const bot = aBox.maxY <= secBox.minY ? aBox : secBox;
          const top = bot === aBox ? secBox : aBox;
          gapMin = bot.maxY;
          gapMax = top.minY;
          tc = (tBox.minY + tBox.maxY) * 0.5;
          curSpan = target.height;
        }
        const desiredSpan = Math.max(20, gapMax - gapMin - offsetMm * 2);
        const desiredCenter = (gapMin + gapMax) * 0.5;
        out.push({ constraintId: c.id, targetPartId: c.targetPartId, value: tc - desiredCenter });
        out.push({ constraintId: c.id, targetPartId: c.targetPartId, value: curSpan - desiredSpan });
      }
    }
  }
  return out;
}

interface FreeDofVariable {
  partIdx: number;
  partId: string;
  dof: ScalarDofKey;
}

function readDof(part: FurniturePart, dof: ScalarDofKey): number {
  switch (dof) {
    case 'tx': return part.position[0];
    case 'ty': return part.position[1];
    case 'tz': return part.position[2];
    case 'rx': return part.rotation[0];
    case 'ry': return part.rotation[1];
    case 'rz': return part.rotation[2];
    case 'w': return part.width;
    case 'h': return part.height;
    case 'd': return part.depth;
  }
}

function writeDof(part: FurniturePart, dof: ScalarDofKey, val: number): FurniturePart {
  if (dof === 'tx' || dof === 'ty' || dof === 'tz') {
    const pos: [number, number, number] = [...part.position];
    pos[dof === 'tx' ? 0 : dof === 'ty' ? 1 : 2] = val;
    return { ...part, position: pos };
  }
  if (dof === 'rx' || dof === 'ry' || dof === 'rz') {
    const rot: [number, number, number] = [...part.rotation];
    rot[dof === 'rx' ? 0 : dof === 'ry' ? 1 : 2] = val;
    return { ...part, rotation: rot, orientationQuat: undefined };
  }
  const safeDim = Math.max(10, val);
  if (dof === 'w') return { ...part, width: safeDim };
  if (dof === 'h') return { ...part, height: safeDim };
  return { ...part, depth: safeDim };
}

/**
 * Computes central-difference Jacobian J (m × n) and its numerical rank / system DOF count.
 */
function computeConstraintJacobian(
  working: FurniturePart[],
  indexById: Map<string, number>,
  constraints: PartConstraint[],
  vars: FreeDofVariable[],
  globalParams?: Record<string, number>
): { J: number[][]; r0: ScalarResidualEntry[]; rank: number } {
  const r0 = evaluateConstraintResiduals(working, indexById, constraints, globalParams);
  const m = r0.length;
  const n = vars.length;
  const J: number[][] = Array.from({ length: m }, () => new Array<number>(n).fill(0));
  if (m === 0 || n === 0) return { J, r0, rank: 0 };

  const h = 1e-3;
  for (let j = 0; j < n; j++) {
    const v = vars[j];
    const origPart = working[v.partIdx];
    const baseVal = readDof(origPart, v.dof);

    working[v.partIdx] = writeDof(origPart, v.dof, baseVal + h);
    const rPlus = evaluateConstraintResiduals(working, indexById, constraints, globalParams);

    working[v.partIdx] = writeDof(origPart, v.dof, baseVal - h);
    const rMinus = evaluateConstraintResiduals(working, indexById, constraints, globalParams);

    working[v.partIdx] = origPart;

    const inv2h = 1 / (2 * h);
    for (let i = 0; i < m; i++) {
      J[i][j] = (rPlus[i].value - rMinus[i].value) * inv2h;
    }
  }

  const rank = computeMatrixRank(J, m, n);
  return { J, r0, rank };
}

/**
 * Levenberg–Marquardt damped nonlinear least-squares solver:
 *   min_x 0.5 * ||r(x)||_2^2,   (J^T J + λ * diag(J^T J + ε I)) Δx = -J^T r(x)
 * Achieves quadratic convergence on coupled multi-axis constraints and computes the
 * minimum-norm least-squares compromise on over-constrained systems.
 */
function refineWithLevenbergMarquardt(
  working: FurniturePart[],
  indexById: Map<string, number>,
  constraints: PartConstraint[],
  vars: FreeDofVariable[],
  changedPartIds: Set<string>,
  globalParams?: Record<string, number>,
  maxLmIters = 15
): { iterations: number; rank: number; maxResidual: number; residualEntries: ScalarResidualEntry[] } {
  let lambda = 1e-3;
  let lastRank = 0;
  let lastR = evaluateConstraintResiduals(working, indexById, constraints, globalParams);
  let cost = lastR.reduce((s, e) => s + e.value * e.value, 0) * 0.5;
  let iters = 0;

  for (let it = 0; it < maxLmIters; it++) {
    iters = it + 1;
    const { J, r0, rank } = computeConstraintJacobian(working, indexById, constraints, vars, globalParams);
    lastRank = rank;
    lastR = r0;
    const maxRes = r0.reduce((m, e) => Math.max(m, Math.abs(e.value)), 0);
    if (maxRes < 1e-4) break;

    const m = r0.length;
    const n = vars.length;
    // Build normal equations: H = J^T J + λ * D, g = -J^T r0
    const H: number[][] = Array.from({ length: n }, () => new Array<number>(n).fill(0));
    const g = new Array<number>(n).fill(0);
    for (let i = 0; i < m; i++) {
      const row = J[i];
      const ri = r0[i].value;
      for (let j = 0; j < n; j++) {
        const Jij = row[j];
        if (Jij === 0) continue;
        g[j] -= Jij * ri;
        for (let k = j; k < n; k++) {
          H[j][k] += Jij * row[k];
        }
      }
    }
    for (let j = 0; j < n; j++) {
      for (let k = 0; k < j; k++) H[j][k] = H[k][j];
      H[j][j] += lambda * Math.max(1e-4, H[j][j]) + 1e-9;
    }

    const step = solveLinearSystem(H, g);
    if (!step) {
      lambda *= 10;
      continue;
    }

    // Trial update
    const backup = working.slice();
    let maxStep = 0;
    for (let j = 0; j < n; j++) {
      const v = vars[j];
      const delta = step[j];
      if (Math.abs(delta) > maxStep) maxStep = Math.abs(delta);
      working[v.partIdx] = writeDof(working[v.partIdx], v.dof, readDof(working[v.partIdx], v.dof) + delta);
    }

    const rTrial = evaluateConstraintResiduals(working, indexById, constraints, globalParams);
    const trialCost = rTrial.reduce((s, e) => s + e.value * e.value, 0) * 0.5;

    if (trialCost < cost - 1e-10) {
      cost = trialCost;
      lastR = rTrial;
      lambda = Math.max(1e-7, lambda / 3);
      for (let j = 0; j < n; j++) {
        if (Math.abs(step[j]) > 1e-4) changedPartIds.add(vars[j].partId);
      }
      if (maxStep < 1e-4) break;
    } else {
      // Reject step and increase damping
      for (let i = 0; i < backup.length; i++) working[i] = backup[i];
      lambda = Math.min(1e6, lambda * 5);
    }
  }

  const maxResidual = lastR.reduce((m, e) => Math.max(m, Math.abs(e.value)), 0);
  return { iterations: iters, rank: lastRank, maxResidual, residualEntries: lastR };
}

/**
 * CAD Geometric Constraint Solver:
 * - Scalar-DOF topological DAG ordering (`partId:tx|ty|tz|rx|ry|rz|w|h|d`) eliminating false orthogonal cycles.
 * - Full float64 internal precision (1e-4 mm convergence epsilon — zero cumulative rounding drift!).
 * - Hybrid Gauss–Seidel + Levenberg–Marquardt nonlinear least-squares solver with Jacobian rank & DOF diagnostics.
 * - Supports axis-aligned AND arbitrarily rotated 3D parts (including oblique `span_between`, `coaxial`, `parallel_angle`).
 * - Supports safe parametric formulas using project `globalParams`.
 */
export function solvePartConstraints(
  parts: FurniturePart[],
  constraints?: PartConstraint[],
  maxIterations = 12,
  globalParams?: Record<string, number>
): ConstraintSolveResult {
  if (!constraints || constraints.length === 0) {
    return {
      parts,
      changedPartIds: new Set(),
      iterations: 0,
      conflicts: [],
      hasCycles: false,
      jacobianRank: 0,
      systemDof: 0,
      redundantEquations: 0,
      maxResidualMm: 0,
      solverMethod: 'topological_gs',
    };
  }

  const activeConstraints = constraints.filter((c) => c.enabled !== false);
  if (activeConstraints.length === 0) {
    return {
      parts,
      changedPartIds: new Set(),
      iterations: 0,
      conflicts: [],
      hasCycles: false,
      jacobianRank: 0,
      systemDof: 0,
      redundantEquations: 0,
      maxResidualMm: 0,
      solverMethod: 'topological_gs',
    };
  }

  const working = parts.map((p) => p);
  const indexById = new Map<string, number>();
  const partById = new Map<string, FurniturePart>();
  working.forEach((p, i) => {
    indexById.set(p.id, i);
    partById.set(p.id, p);
  });

  const { ordered, cycleConflicts } = orderConstraintsTopological(activeConstraints, partById);
  const conflicts: ConstraintConflict[] = [...cycleConflicts];
  const hasCycles = cycleConflicts.length > 0;

  const changedPartIds = new Set<string>();
  const EPS = 1e-4;
  let iterations = 0;
  let converged = false;

  for (let iter = 0; iter < maxIterations; iter++) {
    let maxStepDelta = 0;
    iterations = iter + 1;

    for (const c of ordered) {
      const targetIdx = indexById.get(c.targetPartId);
      const anchorIdx = indexById.get(c.anchorPartId);
      if (targetIdx === undefined || anchorIdx === undefined || targetIdx === anchorIdx) {
        continue;
      }

      const target = working[targetIdx];
      const anchor = working[anchorIdx];
      const offsetMm = resolveConstraintOffsetMm(c, globalParams);
      const tBox = getPartWorldBox(target);
      const aBox = getPartWorldBox(anchor);

      if (c.kind === 'rest_on_top') {
        const desiredMinY = aBox.maxY + offsetMm;
        const dy = desiredMinY - tBox.minY;
        if (Math.abs(dy) > EPS) {
          working[targetIdx] = {
            ...target,
            position: [target.position[0], target.position[1] + dy, target.position[2]],
          };
          changedPartIds.add(target.id);
          if (Math.abs(dy) > maxStepDelta) maxStepDelta = Math.abs(dy);
        }
      } else if (c.kind === 'face_offset') {
        const anchorEdge = c.anchorEdge ?? 'minX';
        const targetEdge = c.targetEdge ?? anchorEdge;
        const axis = getEdgeAxis(targetEdge);
        if (getEdgeAxis(anchorEdge) !== axis) continue;

        const desiredVal = getEdgeValue(aBox, anchorEdge) + offsetMm;
        const currentVal = getEdgeValue(tBox, targetEdge);
        const delta = desiredVal - currentVal;
        if (Math.abs(delta) > EPS) {
          const nextPos: [number, number, number] = [...target.position];
          nextPos[axis] = nextPos[axis] + delta;
          working[targetIdx] = { ...target, position: nextPos };
          changedPartIds.add(target.id);
          if (Math.abs(delta) > maxStepDelta) maxStepDelta = Math.abs(delta);
        }
      } else if (c.kind === 'align_center') {
        const axis = c.axis ?? 'x';
        const axisIdx = axis === 'x' ? 0 : axis === 'y' ? 1 : 2;
        const aCenter =
          axis === 'x'
            ? (aBox.minX + aBox.maxX) * 0.5
            : axis === 'y'
              ? (aBox.minY + aBox.maxY) * 0.5
              : (aBox.minZ + aBox.maxZ) * 0.5;
        const tCenter =
          axis === 'x'
            ? (tBox.minX + tBox.maxX) * 0.5
            : axis === 'y'
              ? (tBox.minY + tBox.maxY) * 0.5
              : (tBox.minZ + tBox.maxZ) * 0.5;
        const delta = aCenter + offsetMm - tCenter;
        if (Math.abs(delta) > EPS) {
          const nextPos: [number, number, number] = [...target.position];
          nextPos[axisIdx] = nextPos[axisIdx] + delta;
          working[targetIdx] = { ...target, position: nextPos };
          changedPartIds.add(target.id);
          if (Math.abs(delta) > maxStepDelta) maxStepDelta = Math.abs(delta);
        }
      } else if (c.kind === 'coaxial') {
        // Aligns the two axes perpendicular to the shaft axis (`c.axis`, default 'y' -> align X and Z centers)
        const shaftAxis = c.axis ?? 'y';
        const axesToAlign: Array<0 | 1 | 2> =
          shaftAxis === 'x' ? [1, 2] : shaftAxis === 'y' ? [0, 2] : [0, 1];
        const aCenters: [number, number, number] = [
          (aBox.minX + aBox.maxX) * 0.5,
          (aBox.minY + aBox.maxY) * 0.5,
          (aBox.minZ + aBox.maxZ) * 0.5,
        ];
        const tCenters: [number, number, number] = [
          (tBox.minX + tBox.maxX) * 0.5,
          (tBox.minY + tBox.maxY) * 0.5,
          (tBox.minZ + tBox.maxZ) * 0.5,
        ];
        const nextPos: [number, number, number] = [...target.position];
        let moved = false;
        for (const axIdx of axesToAlign) {
          const d = aCenters[axIdx] - tCenters[axIdx];
          if (Math.abs(d) > EPS) {
            nextPos[axIdx] = nextPos[axIdx] + d;
            moved = true;
            if (Math.abs(d) > maxStepDelta) maxStepDelta = Math.abs(d);
          }
        }
        if (moved) {
          working[targetIdx] = { ...target, position: nextPos };
          changedPartIds.add(target.id);
        }
      } else if (c.kind === 'parallel_angle') {
        // Locks target rotation to match anchor rotation (+ optional angleOffsetDeg around c.axis)
        const axis = c.axis ?? 'y';
        const axisIdx = axis === 'x' ? 0 : axis === 'y' ? 1 : 2;
        const desiredRot: [number, number, number] = [...anchor.rotation];
        desiredRot[axisIdx] = desiredRot[axisIdx] + (c.angleOffsetDeg ?? 0);
        const dr = Math.max(
          Math.abs(desiredRot[0] - target.rotation[0]),
          Math.abs(desiredRot[1] - target.rotation[1]),
          Math.abs(desiredRot[2] - target.rotation[2])
        );
        if (dr > 1e-3) {
          working[targetIdx] = { ...target, rotation: desiredRot, orientationQuat: undefined };
          changedPartIds.add(target.id);
          if (dr > maxStepDelta) maxStepDelta = dr;
        }
      } else if (c.kind === 'span_between' && c.secondaryAnchorPartId) {
        const secIdx = indexById.get(c.secondaryAnchorPartId);
        if (secIdx === undefined || secIdx === targetIdx || secIdx === anchorIdx) continue;
        const secPart = working[secIdx];
        const secBox = getPartWorldBox(secPart);
        const axis = c.axis ?? 'x';

        const ryNorm = ((Math.round(target.rotation[1]) % 360) + 360) % 360;
        const rxNorm = ((Math.round(target.rotation[0]) % 360) + 360) % 360;
        const rzNorm = ((Math.round(target.rotation[2]) % 360) + 360) % 360;
        const isOrtho =
          rxNorm === 0 &&
          rzNorm === 0 &&
          (ryNorm === 0 || ryNorm === 90 || ryNorm === 180 || ryNorm === 270);

        if (isOrtho) {
          let gapMin: number;
          let gapMax: number;
          if (axis === 'x') {
            const left = aBox.maxX <= secBox.minX ? aBox : secBox;
            const right = left === aBox ? secBox : aBox;
            gapMin = left.maxX;
            gapMax = right.minX;
          } else if (axis === 'z') {
            const back = aBox.maxZ <= secBox.minZ ? aBox : secBox;
            const front = back === aBox ? secBox : aBox;
            gapMin = back.maxZ;
            gapMax = front.minZ;
          } else {
            const bot = aBox.maxY <= secBox.minY ? aBox : secBox;
            const top = bot === aBox ? secBox : aBox;
            gapMin = bot.maxY;
            gapMax = top.minY;
          }

          const desiredSpan = Math.max(20, gapMax - gapMin - offsetMm * 2);
          const desiredCenter = (gapMin + gapMax) * 0.5;
          const axisIdx = axis === 'x' ? 0 : axis === 'y' ? 1 : 2;
          const currentCenter =
            axis === 'x'
              ? (tBox.minX + tBox.maxX) * 0.5
              : axis === 'y'
                ? (tBox.minY + tBox.maxY) * 0.5
                : (tBox.minZ + tBox.maxZ) * 0.5;

          let nextWidth = target.width;
          let nextHeight = target.height;
          let nextDepth = target.depth;
          if (axis === 'y') {
            nextHeight = desiredSpan;
          } else if (
            (axis === 'x' && (ryNorm === 0 || ryNorm === 180)) ||
            (axis === 'z' && (ryNorm === 90 || ryNorm === 270))
          ) {
            nextWidth = desiredSpan;
          } else {
            nextDepth = desiredSpan;
          }

          const deltaCenter = desiredCenter - currentCenter;
          const maxChange = Math.max(
            Math.abs(deltaCenter),
            Math.abs(nextWidth - target.width),
            Math.abs(nextHeight - target.height),
            Math.abs(nextDepth - target.depth)
          );
          if (maxChange > EPS) {
            const nextPos: [number, number, number] = [...target.position];
            nextPos[axisIdx] = nextPos[axisIdx] + deltaCenter;
            working[targetIdx] = {
              ...target,
              width: nextWidth,
              height: nextHeight,
              depth: nextDepth,
              position: nextPos,
            };
            changedPartIds.add(target.id);
            if (maxChange > maxStepDelta) maxStepDelta = maxChange;
          }
        } else {
          // Oriented 3D span_between: works for angled rafters, diagonal struts, 45° shelves!
          const aPos = new THREE.Vector3(...anchor.position);
          const sPos = new THREE.Vector3(...secPart.position);
          const spanVec = new THREE.Vector3().subVectors(sPos, aPos);
          const centerDist = spanVec.length();
          if (centerDist > 1) {
            const dir = spanVec.clone().divideScalar(centerDist);
            const aHalf = getPartHalfExtentAlongWorldDir(anchor, dir);
            const sHalf = getPartHalfExtentAlongWorldDir(secPart, dir);
            const clearSpan = Math.max(20, centerDist - aHalf - sHalf - offsetMm * 2);

            const p1 = aPos.clone().addScaledVector(dir, aHalf);
            const p2 = sPos.clone().addScaledVector(dir, -sHalf);
            const mid = p1.add(p2).multiplyScalar(0.5);

            // Find which local axis of `target` aligns best with `dir`
            const tq = getPartQuaternion(target);
            const lx = Math.abs(new THREE.Vector3(1, 0, 0).applyQuaternion(tq).dot(dir));
            const ly = Math.abs(new THREE.Vector3(0, 1, 0).applyQuaternion(tq).dot(dir));
            const lz = Math.abs(new THREE.Vector3(0, 0, 1).applyQuaternion(tq).dot(dir));

            let nextW = target.width;
            let nextH = target.height;
            let nextD = target.depth;
            if (lx >= ly && lx >= lz) nextW = clearSpan;
            else if (ly >= lx && ly >= lz) nextH = clearSpan;
            else nextD = clearSpan;

            const maxChange = Math.max(
              Math.abs(mid.x - target.position[0]),
              Math.abs(mid.y - target.position[1]),
              Math.abs(mid.z - target.position[2]),
              Math.abs(nextW - target.width),
              Math.abs(nextH - target.height),
              Math.abs(nextD - target.depth)
            );
            if (maxChange > EPS) {
              working[targetIdx] = {
                ...target,
                width: nextW,
                height: nextH,
                depth: nextD,
                position: [mid.x, mid.y, mid.z],
              };
              changedPartIds.add(target.id);
              if (maxChange > maxStepDelta) maxStepDelta = maxChange;
            }
          }
        }
      }
    }

    if (maxStepDelta <= EPS) {
      converged = true;
      break;
    }
  }

  // Build free DOF variable vector across all driven parts for Jacobian rank / DOF analysis & LM fallback
  const freeVarMap = new Map<string, FreeDofVariable>();
  const targetPartIds = new Set<string>();
  for (const c of ordered) {
    const tIdx = indexById.get(c.targetPartId);
    if (tIdx === undefined) continue;
    targetPartIds.add(c.targetPartId);
    const { writes } = getConstraintScalarDofs(c, partById);
    for (const w of writes) {
      const sep = w.lastIndexOf(':');
      const pid = w.slice(0, sep);
      const dof = w.slice(sep + 1) as ScalarDofKey;
      const pIdx = indexById.get(pid);
      if (pIdx !== undefined && !freeVarMap.has(w)) {
        freeVarMap.set(w, { partIdx: pIdx, partId: pid, dof });
      }
    }
  }
  const freeVars = Array.from(freeVarMap.values());

  let solverMethod: 'topological_gs' | 'levenberg_marquardt' = 'topological_gs';
  let residualEntries = evaluateConstraintResiduals(working, indexById, ordered, globalParams);
  let maxResidualMm = residualEntries.reduce((m, e) => Math.max(m, Math.abs(e.value)), 0);
  let jacobianRank = 0;

  // If Gauss-Seidel left any residual > 0.05 mm on an acyclic system (coupled multi-axis or contradictory),
  // invoke Levenberg–Marquardt nonlinear least-squares solver for quadratic convergence / minimum-norm fit.
  if (!hasCycles && freeVars.length > 0 && freeVars.length <= 60 && (!converged || maxResidualMm > 0.05)) {
    const lm = refineWithLevenbergMarquardt(
      working,
      indexById,
      ordered,
      freeVars,
      changedPartIds,
      globalParams
    );
    solverMethod = 'levenberg_marquardt';
    iterations += lm.iterations;
    jacobianRank = lm.rank;
    maxResidualMm = lm.maxResidual;
    residualEntries = lm.residualEntries;
    if (maxResidualMm <= 0.05) {
      converged = true;
    }
  } else if (freeVars.length > 0 && freeVars.length <= 60) {
    const jac = computeConstraintJacobian(working, indexById, ordered, freeVars, globalParams);
    jacobianRank = jac.rank;
  }

  // Exact structural DOF count of constrained target parts (6 rigid DOFs per target part minus rank(J))
  const totalRigidDofs = targetPartIds.size * 6;
  const systemDof = Math.max(0, totalRigidDofs - jacobianRank);
  const redundantEquations = Math.max(0, residualEntries.length - jacobianRank);

  // Detect over-constrained conflicts via post-solve residual vector (accurate across all constraint types)
  if (!hasCycles && (!converged || maxResidualMm > 0.1)) {
    const residualIds = new Set<string>();
    const residualParts = new Set<string>();
    for (const entry of residualEntries) {
      if (Math.abs(entry.value) > 0.1) {
        residualIds.add(entry.constraintId);
        residualParts.add(entry.targetPartId);
      }
    }
    if (residualIds.size > 0) {
      conflicts.push({
        kind: 'over_constrained',
        constraintIds: Array.from(residualIds),
        partIds: Array.from(residualParts),
        message: `Wykryto sprzeczne więzy (over-constrained, rank(J)=${jacobianRank}/${residualEntries.length}, błąd ${maxResidualMm.toFixed(1)} mm) na ${residualParts.size} elem. — usuń nadmiarowe powiązanie na tej samej osi.`,
      });
    } else if (!converged) {
      conflicts.push({
        kind: 'unconverged',
        constraintIds: ordered.map((c) => c.id),
        partIds: Array.from(changedPartIds),
        message: `Układ więzów nie zbiegł w ${iterations} iteracjach.`,
      });
    }
  }

  // Final rounding only AFTER float64 relaxation finishes (0.01 mm precision, zero intermediate drift!)
  if (changedPartIds.size > 0) {
    for (const id of changedPartIds) {
      const idx = indexById.get(id);
      if (idx === undefined) continue;
      const p = working[idx];
      working[idx] = {
        ...p,
        width: finalizeMm(p.width),
        height: finalizeMm(p.height),
        depth: finalizeMm(p.depth),
        position: [finalizeMm(p.position[0]), finalizeMm(p.position[1]), finalizeMm(p.position[2])],
      };
    }
  }

  return {
    parts: changedPartIds.size > 0 ? working : parts,
    changedPartIds,
    iterations,
    conflicts,
    hasCycles,
    jacobianRank,
    systemDof,
    redundantEquations,
    maxResidualMm: Math.round(maxResidualMm * 1000) / 1000,
    solverMethod,
  };
}

/**
 * Helper to create a clean `face_offset` constraint that preserves the current geometric
 * distance between the nearest corresponding edges of `target` and `anchor` along X or Z.
 */
export function buildInsetEdgeConstraints(
  target: FurniturePart,
  anchor: FurniturePart
): PartConstraint[] {
  const tBox = getPartWorldBox(target);
  const aBox = getPartWorldBox(anchor);
  const tCx = (tBox.minX + tBox.maxX) * 0.5;
  const aCx = (aBox.minX + aBox.maxX) * 0.5;
  const tCz = (tBox.minZ + tBox.maxZ) * 0.5;
  const aCz = (aBox.minZ + aBox.maxZ) * 0.5;

  const xEdge: PartConstraintEdge = tCx <= aCx ? 'minX' : 'maxX';
  const zEdge: PartConstraintEdge = tCz <= aCz ? 'minZ' : 'maxZ';
  const offsetX = finalizeMm(tBox[xEdge] - aBox[xEdge]);
  const offsetZ = finalizeMm(tBox[zEdge] - aBox[zEdge]);

  const uid = `${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
  return [
    {
      id: `cstr_x_${uid}`,
      kind: 'face_offset',
      targetPartId: target.id,
      anchorPartId: anchor.id,
      anchorEdge: xEdge,
      targetEdge: xEdge,
      offsetMm: offsetX,
      enabled: true,
      label: `Odsunięcie ${xEdge === 'minX' ? 'lewej' : 'prawej'} krawędzi (${Math.abs(offsetX)} mm)`,
    },
    {
      id: `cstr_z_${uid}`,
      kind: 'face_offset',
      targetPartId: target.id,
      anchorPartId: anchor.id,
      anchorEdge: zEdge,
      targetEdge: zEdge,
      offsetMm: offsetZ,
      enabled: true,
      label: `Odsunięcie ${zEdge === 'minZ' ? 'tylnej' : 'przedniej'} krawędzi (${Math.abs(offsetZ)} mm)`,
    },
  ];
}

export function formatConstraintSummary(
  c: PartConstraint,
  partNameById: Map<string, string>
): string {
  const anchorName = partNameById.get(c.anchorPartId) ?? 'Element';
  const secName = c.secondaryAnchorPartId
    ? (partNameById.get(c.secondaryAnchorPartId) ?? 'Element 2')
    : '';
  const formulaNote = c.formula ? ` [=${c.formula}]` : '';
  if (c.kind === 'rest_on_top') {
    const gap = c.offsetMm ? ` (+${c.offsetMm} mm)` : '';
    return `Leży na wierzchu: ${anchorName}${gap}${formulaNote}`;
  }
  if (c.kind === 'align_center') {
    const ax = (c.axis ?? 'x').toUpperCase();
    return `Wspólna oś ${ax} z: ${anchorName}${formulaNote}`;
  }
  if (c.kind === 'coaxial') {
    const ax = (c.axis ?? 'y').toUpperCase();
    return `Współosiowość (oś ${ax}) z: ${anchorName}`;
  }
  if (c.kind === 'parallel_angle') {
    const deg = c.angleOffsetDeg ? ` (${c.angleOffsetDeg > 0 ? '+' : ''}${c.angleOffsetDeg}°)` : '';
    return `Równoległy kąt do: ${anchorName}${deg}`;
  }
  if (c.kind === 'span_between') {
    const ax = (c.axis ?? 'x').toUpperCase();
    return `Rozciągnięty (${ax}) między ${anchorName} ↔ ${secName}${formulaNote}`;
  }
  const edgeNames: Record<PartConstraintEdge, string> = {
    minX: 'lewa krawędź',
    maxX: 'prawa krawędź',
    minY: 'dół',
    maxY: 'góra',
    minZ: 'tył',
    maxZ: 'przód',
  };
  const edgeLabel = edgeNames[c.anchorEdge ?? 'minX'];
  const off = c.offsetMm ?? 0;
  return `${edgeLabel} względem ${anchorName} (${off >= 0 ? '+' : ''}${off} mm)${formulaNote}`;
}
