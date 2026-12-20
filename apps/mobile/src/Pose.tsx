import React from 'react';
import { View } from 'react-native';
import Svg, {
  Circle,
  Defs,
  Ellipse,
  G,
  Line,
  LinearGradient,
  Path,
  Polygon,
  RadialGradient,
  Rect,
  Stop,
} from 'react-native-svg';
import { exercises, type Exercise } from './exercises';

type MuscleId =
  | 'chest'
  | 'delts'
  | 'biceps'
  | 'triceps'
  | 'forearms'
  | 'abs'
  | 'obliques'
  | 'traps'
  | 'lats'
  | 'upperBack'
  | 'lowerBack'
  | 'glutes'
  | 'quads'
  | 'hamstrings'
  | 'calves'
  | 'adductors';

type MuscleRole = 'primary' | 'secondary' | 'neutral';

type Pt = {
  x: number;
  y: number;
};

type ViewMode = 'sideR' | 'sideL' | 'front' | 'front34' | 'back34' | 'sidePlank';

type PoseSpec = {
  view: ViewMode;
  facing: 1 | -1;
  head: Pt;
  headAngle: number;
  neck: Pt;
  chest: Pt;
  waist: Pt;
  pelvis: Pt;
  shL: Pt;
  shR: Pt;
  elL: Pt;
  elR: Pt;
  wrL: Pt;
  wrR: Pt;
  hipL: Pt;
  hipR: Pt;
  knL: Pt;
  knR: Pt;
  anL: Pt;
  anR: Pt;
  ftL: Pt;
  ftR: Pt;
  nearLegOverArm?: boolean;
  legsOverTorso?: boolean;
  headOverArms?: boolean;
  prone?: boolean;
};

const n1 = (v: number): string => v.toFixed(1);

const pt = (x: number, y: number): Pt => ({ x, y });
const add = (a: Pt, b: Pt): Pt => ({ x: a.x + b.x, y: a.y + b.y });
const sub = (a: Pt, b: Pt): Pt => ({ x: a.x - b.x, y: a.y - b.y });
const mul = (a: Pt, s: number): Pt => ({ x: a.x * s, y: a.y * s });
const dist = (a: Pt, b: Pt): number => Math.hypot(b.x - a.x, b.y - a.y);

const norm = (a: Pt): Pt => {
  const l = Math.hypot(a.x, a.y) || 1;
  return { x: a.x / l, y: a.y / l };
};

const perp = (u: Pt): Pt => ({ x: -u.y, y: u.x });

const lerpPt = (a: Pt, b: Pt, t: number): Pt => ({
  x: a.x + (b.x - a.x) * t,
  y: a.y + (b.y - a.y) * t,
});

const quadPt = (p0: Pt, p1: Pt, p2: Pt, t: number): Pt => {
  const omt = 1 - t;
  return {
    x: omt * omt * p0.x + 2 * omt * t * p1.x + t * t * p2.x,
    y: omt * omt * p0.y + 2 * omt * t * p1.y + t * t * p2.y,
  };
};

const smoothClosedPath = (pts: readonly Pt[]): string => {
  const n = pts.length;
  if (n < 3) return '';
  let d = `M ${n1(pts[0].x)} ${n1(pts[0].y)}`;
  for (let i = 0; i < n; i++) {
    const p0 = pts[(i - 1 + n) % n];
    const p1 = pts[i];
    const p2 = pts[(i + 1) % n];
    const p3 = pts[(i + 2) % n];
    const cp1x = p1.x + (p2.x - p0.x) / 6;
    const cp1y = p1.y + (p2.y - p0.y) / 6;
    const cp2x = p2.x - (p3.x - p1.x) / 6;
    const cp2y = p2.y - (p3.y - p1.y) / 6;
    d += ` C ${n1(cp1x)} ${n1(cp1y)}, ${n1(cp2x)} ${n1(cp2y)}, ${n1(p2.x)} ${n1(p2.y)}`;
  }
  return `${d} Z`;
};

const smoothOpenPath = (pts: readonly Pt[]): string => {
  const n = pts.length;
  if (n < 2) return '';
  let d = `M ${n1(pts[0].x)} ${n1(pts[0].y)}`;
  for (let i = 0; i < n - 1; i++) {
    const p0 = pts[Math.max(0, i - 1)];
    const p1 = pts[i];
    const p2 = pts[i + 1];
    const p3 = pts[Math.min(n - 1, i + 2)];
    const cp1x = p1.x + (p2.x - p0.x) / 6;
    const cp1y = p1.y + (p2.y - p0.y) / 6;
    const cp2x = p2.x - (p3.x - p1.x) / 6;
    const cp2y = p2.y - (p3.y - p1.y) / 6;
    d += ` C ${n1(cp1x)} ${n1(cp1y)}, ${n1(cp2x)} ${n1(cp2y)}, ${n1(p2.x)} ${n1(p2.y)}`;
  }
  return d;
};

const STATIONS = [0, 0.18, 0.4, 0.62, 0.84, 1] as const;

const sculptSegmentPath = (
  a: Pt,
  b: Pt,
  frontOffsets: readonly number[],
  backOffsets: readonly number[],
  dirSign: 1 | -1,
  capStart = 2.4,
  capEnd = 1.6,
): string => {
  const delta = sub(b, a);
  const len = Math.hypot(delta.x, delta.y) || 1;
  const u = { x: delta.x / len, y: delta.y / len };
  const p = perp(u);
  const fNorm = { x: p.x * dirSign, y: p.y * dirSign };
  const frontPts: Pt[] = [];
  const backPts: Pt[] = [];
  for (let i = 0; i < STATIONS.length; i++) {
    const base = add(a, mul(u, STATIONS[i] * len));
    frontPts.push(add(base, mul(fNorm, frontOffsets[i])));
    backPts.push(add(base, mul(fNorm, -backOffsets[i])));
  }
  const startCap = add(a, mul(u, -capStart));
  const endCap = add(b, mul(u, capEnd));
  const ring = [startCap, ...frontPts, endCap, ...backPts.reverse()];
  return smoothClosedPath(ring);
};

const sculptLocalMuscle = (
  a: Pt,
  b: Pt,
  tStart: number,
  tEnd: number,
  innerOffsets: readonly number[],
  outerOffsets: readonly number[],
  dirSign: 1 | -1,
): { fillPath: string; rimPath: string } => {
  const delta = sub(b, a);
  const len = Math.hypot(delta.x, delta.y) || 1;
  const u = { x: delta.x / len, y: delta.y / len };
  const p = perp(u);
  const fNorm = { x: p.x * dirSign, y: p.y * dirSign };
  const n = innerOffsets.length;
  const outerPts: Pt[] = [];
  const innerPts: Pt[] = [];
  for (let i = 0; i < n; i++) {
    const t = tStart + ((tEnd - tStart) * i) / (n - 1);
    const base = add(a, mul(u, t * len));
    outerPts.push(add(base, mul(fNorm, outerOffsets[i])));
    innerPts.push(add(base, mul(fNorm, innerOffsets[i])));
  }
  const fillPath = smoothClosedPath([...outerPts, ...innerPts.slice().reverse()]);
  const rimPath = smoothOpenPath(outerPts.slice(1, -1));
  return { fillPath, rimPath };
};

const getRole = (exercise: Exercise, id: MuscleId): MuscleRole => {
  if (exercise.primary.includes(id)) return 'primary';
  if (exercise.secondary.includes(id)) return 'secondary';
  return 'neutral';
};

const muscleFill = (role: MuscleRole, far = false): string => {
  if (role === 'primary') return far ? 'url(#primaryDeep)' : 'url(#primary)';
  if (role === 'secondary') return far ? 'url(#secondaryDeep)' : 'url(#secondary)';
  return far ? 'url(#silverDeep)' : 'url(#silver)';
};

const muscleStroke = (role: MuscleRole): string => {
  if (role === 'primary') return 'rgba(255, 255, 255, 0.72)';
  if (role === 'secondary') return 'rgba(255, 224, 214, 0.68)';
  return 'rgba(255, 255, 255, 0.42)';
};

const rimStroke = (role: MuscleRole): string => {
  if (role === 'primary') return 'rgba(255, 232, 224, 0.85)';
  if (role === 'secondary') return 'rgba(255, 232, 220, 0.80)';
  return 'rgba(255, 255, 255, 0.62)';
};

const renderMuscleGroup = (
  key: string,
  fillPath: string,
  rimPath: string,
  role: MuscleRole,
  far = false,
  opacity = 1,
  striationPath?: string,
): React.ReactElement => (
  <G key={key} opacity={opacity}>
    <Path
      d={fillPath}
      fill={muscleFill(role, far)}
      stroke={muscleStroke(role)}
      strokeWidth={1.08}
      strokeLinejoin="round"
    />
    {rimPath ? (
      <Path
        d={rimPath}
        fill="none"
        stroke={rimStroke(role)}
        strokeWidth={1.02}
        strokeLinecap="round"
      />
    ) : null}
    {striationPath ? (
      <Path
        d={striationPath}
        fill="none"
        stroke={muscleStroke(role)}
        strokeOpacity={0.55}
        strokeWidth={0.78}
        strokeLinecap="round"
      />
    ) : null}
  </G>
);

const renderHead = (
  head: Pt,
  neck: Pt,
  headAngle: number,
  view: ViewMode,
  facing: 1 | -1,
): React.ReactElement => {
  const neckDir = norm(sub(head, neck));
  const neckPerp = perp(neckDir);
  const nL = add(neck, mul(neckPerp, -5.2));
  const nR = add(neck, mul(neckPerp, 5.2));
  const hL = add(lerpPt(neck, head, 0.68), mul(neckPerp, -4.4));
  const hR = add(lerpPt(neck, head, 0.68), mul(neckPerp, 4.4));

  const isFrontOrBack = view === 'front' || view === 'front34' || view === 'back34';
  const f = isFrontOrBack ? 0 : facing;

  return (
    <G>
      <Path
        d={smoothClosedPath([nL, hL, hR, nR])}
        fill="url(#headGrad)"
        stroke="#363F4D"
        strokeWidth={0.8}
      />
      <G transform={`translate(${n1(head.x)}, ${n1(head.y)}) rotate(${n1(headAngle)})`}>
        {isFrontOrBack ? (
          <G>
            <Path
              d="M -7.5 -2.5 C -8 -9.5, 8 -9.5, 7.5 -2.5 C 7.8 3.5, 5.2 8.2, 0 9.6 C -5.2 8.2, -7.8 3.5, -7.5 -2.5 Z"
              fill="url(#headGrad)"
              stroke="#353E4B"
              strokeWidth={0.85}
            />
            <Ellipse cx={-7.4} cy={0} rx={1.4} ry={2.4} fill="#8E98A6" stroke="#353E4B" strokeWidth={0.6} />
            <Ellipse cx={7.4} cy={0} rx={1.4} ry={2.4} fill="#8E98A6" stroke="#353E4B" strokeWidth={0.6} />
            <Path
              d="M -5.4 -6.6 C -2.2 -8.6, 2.2 -8.6, 5.4 -6.6"
              fill="none"
              stroke="rgba(255,255,255,0.45)"
              strokeWidth={0.9}
              strokeLinecap="round"
            />
            {view === 'back34' ? (
              <Path
                d="M -5.6 -3.5 C -2 -6.5, 2 -6.5, 5.6 -3.5 C 5.8 -0.5, 4 2.5, 0 3.2 C -4 2.5, -5.8 -0.5, -5.6 -3.5 Z"
                fill="#5A6370"
                fillOpacity={0.55}
              />
            ) : (
              <Path
                d="M -4.2 1.2 L 0 2.4 L 4.2 1.2"
                fill="none"
                stroke="#434C5A"
                strokeOpacity={0.55}
                strokeWidth={0.75}
                strokeLinecap="round"
              />
            )}
          </G>
        ) : (
          <G transform={`scale(${f || 1}, 1)`}>
            <Path
              d="M -7.4 -2.2 C -7.8 -9.2, 6.2 -10.2, 7.6 -3.6 L 9.2 -0.2 L 7.4 1.2 L 7.8 3.6 L 6.6 6.2 L 2.2 8.4 L -4.4 7.2 C -6.8 4.4, -7.4 1.2, -7.4 -2.2 Z"
              fill="url(#headGrad)"
              stroke="#353E4B"
              strokeWidth={0.85}
              strokeLinejoin="round"
            />
            <Path
              d="M -1.5 -1.4 C -2.8 -1.2, -2.8 2.2, -1.2 2.4"
              fill="none"
              stroke="#46505E"
              strokeWidth={0.75}
              strokeLinecap="round"
            />
            <Path
              d="M -4.8 -6.6 C -1 -8.6, 3.4 -7.8, 5.8 -4.8"
              fill="none"
              stroke="rgba(255,255,255,0.48)"
              strokeWidth={0.9}
              strokeLinecap="round"
            />
            <Path
              d="M -7 -1.5 C -6.8 -6.5, -1 -8.2, 2.5 -7 C -1.5 -5.2, -3.5 -1, -3.2 4.8 C -5.8 3.2, -7 0.5, -7 -1.5 Z"
              fill="#4E5765"
              fillOpacity={0.35}
            />
          </G>
        )}
      </G>
    </G>
  );
};

const renderHand = (wr: Pt, el: Pt, far: boolean, gripAngle?: number): React.ReactElement => {
  const dir = norm(sub(wr, el));
  const ang = gripAngle ?? (Math.atan2(dir.y, dir.x) * 180) / Math.PI;
  return (
    <G transform={`translate(${n1(wr.x)}, ${n1(wr.y)}) rotate(${n1(ang)})`}>
      <Rect
        x={-2.4}
        y={-3.6}
        width={6.4}
        height={7.2}
        rx={2.8}
        fill={far ? 'url(#silverDeep)' : 'url(#silver)'}
        stroke="#333C4A"
        strokeWidth={0.8}
      />
      <Line x1={1.6} y1={-2.4} x2={1.6} y2={2.4} stroke="#3E4756" strokeWidth={0.7} />
    </G>
  );
};

const renderShoe = (an: Pt, ft: Pt, far: boolean): React.ReactElement => {
  const u = norm(sub(ft, an));
  const p = perp(u);
  const up = p.y < 0 ? p : mul(p, -1);
  const heel = add(an, mul(u, -4.5));
  const heelTop = add(heel, mul(up, 3.2));
  const collar = add(an, mul(up, 4.2));
  const instep = add(lerpPt(an, ft, 0.55), mul(up, 3.6));
  const toeTop = add(ft, mul(up, 2.1));
  const toeTip = add(ft, mul(u, 2.8));
  const soleFront = add(toeTip, mul(up, -2.1));
  const soleBack = add(heel, mul(up, -2.4));

  return (
    <G opacity={far ? 0.92 : 1}>
      <Path
        d={smoothClosedPath([heelTop, collar, instep, toeTop, toeTip, soleFront, soleBack])}
        fill={far ? '#12161C' : '#1B2028'}
        stroke="#0A0D11"
        strokeWidth={0.85}
      />
      <Polygon
        points={`${n1(soleBack.x)},${n1(soleBack.y)} ${n1(soleFront.x)},${n1(soleFront.y)} ${n1(toeTip.x)},${n1(toeTip.y)} ${n1(heel.x)},${n1(heel.y)}`}
        fill="#323B47"
      />
      <Line
        x1={heelTop.x}
        y1={heelTop.y}
        x2={collar.x}
        y2={collar.y}
        stroke="#B6F361"
        strokeOpacity={0.72}
        strokeWidth={1.1}
        strokeLinecap="round"
      />
    </G>
  );
};

const renderUpperArm = (
  key: string,
  sh: Pt,
  el: Pt,
  ex: Exercise,
  far: boolean,
  dirSign: 1 | -1,
): React.ReactElement => {
  const roleDelts = getRole(ex, 'delts');
  const roleBiceps = getRole(ex, 'biceps');
  const roleTriceps = getRole(ex, 'triceps');

  const basePath = sculptSegmentPath(
    sh,
    el,
    [5.6, 6.2, 5.8, 5.5, 4.3, 3.7],
    [5.4, 6.0, 5.9, 5.2, 4.1, 3.7],
    dirSign,
    4.6,
    2.2,
  );

  // Anterior side = -dirSign (in sideR facing right), posterior = +dirSign
  const delt = sculptLocalMuscle(
    sh,
    el,
    -0.08,
    0.42,
    [-1.2, -3.6, -4.6, -3.4, -0.5],
    [4.4, 6.4, 6.1, 4.1, 0.8],
    dirSign,
  );
  const deltSplit = smoothOpenPath([
    lerpPt(sh, el, 0.02),
    add(lerpPt(sh, el, 0.22), mul(perp(norm(sub(el, sh))), dirSign * 1.4)),
  ]);

  const biceps = sculptLocalMuscle(
    sh,
    el,
    0.26,
    0.88,
    [-0.5, -1.2, -1.6, -1.1, -0.3],
    [-3.2, -5.8, -6.2, -4.9, -2.5],
    dirSign,
  );

  const triceps = sculptLocalMuscle(
    sh,
    el,
    0.22,
    0.84,
    [0.5, 1.3, 1.7, 1.1, 0.3],
    [4.2, 6.1, 5.9, 4.4, 2.2],
    dirSign,
  );

  return (
    <G key={key}>
      <Path
        d={basePath}
        fill={far ? 'url(#silverDeep)' : 'url(#silver)'}
        stroke="#363F4D"
        strokeWidth={0.85}
      />
      {renderMuscleGroup(`${key}-tri`, triceps.fillPath, triceps.rimPath, roleTriceps, far)}
      {renderMuscleGroup(`${key}-bi`, biceps.fillPath, biceps.rimPath, roleBiceps, far)}
      {renderMuscleGroup(`${key}-delt`, delt.fillPath, delt.rimPath, roleDelts, far, 1, deltSplit)}
    </G>
  );
};

const renderForearm = (
  key: string,
  el: Pt,
  wr: Pt,
  ex: Exercise,
  far: boolean,
  dirSign: 1 | -1,
  gripAngle?: number,
): React.ReactElement => {
  const roleForearms = getRole(ex, 'forearms');
  const basePath = sculptSegmentPath(
    el,
    wr,
    [3.8, 4.8, 4.4, 3.6, 2.8, 2.4],
    [3.8, 4.6, 4.2, 3.5, 2.8, 2.4],
    dirSign,
    2.2,
    1.2,
  );

  const belly = sculptLocalMuscle(
    el,
    wr,
    0.05,
    0.8,
    [-2.4, -3.9, -3.5, -2.4, -1.3],
    [2.6, 4.6, 4.1, 2.8, 1.5],
    dirSign,
  );

  const ridge = smoothOpenPath([
    lerpPt(el, wr, 0.14),
    lerpPt(el, wr, 0.68),
  ]);

  return (
    <G key={key}>
      <Path
        d={basePath}
        fill={far ? 'url(#silverDeep)' : 'url(#silver)'}
        stroke="#363F4D"
        strokeWidth={0.8}
      />
      {renderMuscleGroup(`${key}-fa`, belly.fillPath, belly.rimPath, roleForearms, far, 1, ridge)}
      {renderHand(wr, el, far, gripAngle)}
    </G>
  );
};

const renderThigh = (
  key: string,
  hip: Pt,
  kn: Pt,
  ex: Exercise,
  far: boolean,
  posteriorSign: 1 | -1,
  showAdductor = false,
  adductorSign: 1 | -1 = 1,
): React.ReactElement => {
  const roleQuads = getRole(ex, 'quads');
  const roleHams = getRole(ex, 'hamstrings');
  const roleAdd = getRole(ex, 'adductors');

  const basePath = sculptSegmentPath(
    hip,
    kn,
    [8.2, 9.2, 9.0, 8.0, 6.4, 5.1],
    [8.2, 9.6, 9.8, 8.8, 7.1, 5.2],
    posteriorSign,
    4.5,
    2.5,
  );

  // Quads are on -posteriorSign side
  const quads = sculptLocalMuscle(
    hip,
    kn,
    0.1,
    0.92,
    [0.2, -0.4, -0.6, -0.4, 0.2],
    [-6.6, -9.2, -9.6, -8.5, -5.2],
    posteriorSign,
  );
  const quadSep = smoothOpenPath([
    add(lerpPt(hip, kn, 0.22), mul(perp(norm(sub(kn, hip))), posteriorSign * -4.2)),
    add(lerpPt(hip, kn, 0.78), mul(perp(norm(sub(kn, hip))), posteriorSign * -3.8)),
  ]);

  // Hamstrings are on +posteriorSign side
  const hams = sculptLocalMuscle(
    hip,
    kn,
    0.14,
    0.88,
    [0.4, 1.0, 1.2, 0.9, 0.4],
    [6.8, 8.9, 8.7, 7.2, 4.2],
    posteriorSign,
  );

  const addMuscle = showAdductor
    ? sculptLocalMuscle(
        hip,
        kn,
        0.1,
        0.72,
        [0.4, 1.4, 1.8, 1.4, 0.5],
        [6.5, 8.4, 7.6, 5.6, 2.8],
        adductorSign,
      )
    : null;

  return (
    <G key={key}>
      <Path
        d={basePath}
        fill={far ? 'url(#silverDeep)' : 'url(#silver)'}
        stroke="#363F4D"
        strokeWidth={0.9}
      />
      {renderMuscleGroup(`${key}-ham`, hams.fillPath, hams.rimPath, roleHams, far)}
      {renderMuscleGroup(`${key}-quad`, quads.fillPath, quads.rimPath, roleQuads, far, 1, quadSep)}
      {addMuscle
        ? renderMuscleGroup(`${key}-add`, addMuscle.fillPath, addMuscle.rimPath, roleAdd, far)
        : null}
    </G>
  );
};

const renderShin = (
  key: string,
  kn: Pt,
  an: Pt,
  ft: Pt,
  ex: Exercise,
  far: boolean,
  posteriorSign: 1 | -1,
): React.ReactElement => {
  const roleCalves = getRole(ex, 'calves');

  const basePath = sculptSegmentPath(
    kn,
    an,
    [4.9, 6.8, 6.6, 4.8, 3.2, 2.7],
    [4.8, 4.6, 4.1, 3.5, 2.9, 2.6],
    posteriorSign,
    2.4,
    1.2,
  );

  const calf = sculptLocalMuscle(
    kn,
    an,
    0.08,
    0.72,
    [-0.2, 0.6, 0.9, 0.7, 0.2],
    [4.2, 6.8, 6.4, 4.0, 2.0],
    posteriorSign,
  );

  const calfSplit = smoothOpenPath([
    add(lerpPt(kn, an, 0.18), mul(perp(norm(sub(an, kn))), posteriorSign * 3.4)),
    add(lerpPt(kn, an, 0.48), mul(perp(norm(sub(an, kn))), posteriorSign * 2.8)),
  ]);

  return (
    <G key={key}>
      <Path
        d={basePath}
        fill={far ? 'url(#silverDeep)' : 'url(#silver)'}
        stroke="#363F4D"
        strokeWidth={0.85}
      />
      {renderMuscleGroup(`${key}-calf`, calf.fillPath, calf.rimPath, roleCalves, far, 1, calfSplit)}
      {renderShoe(an, ft, far)}
    </G>
  );
};

const renderShortsThighCuff = (
  hip: Pt,
  kn: Pt,
  posteriorSign: 1 | -1,
  far: boolean,
): React.ReactElement => {
  const cuffEnd = lerpPt(hip, kn, 0.4);
  const path = sculptSegmentPath(
    hip,
    cuffEnd,
    [8.8, 9.6, 9.6, 9.4, 9.1, 8.8],
    [8.8, 9.9, 10.1, 9.8, 9.4, 9.0],
    posteriorSign,
    3.5,
    0.6,
  );
  return (
    <Path
      d={path}
      fill={far ? '#0D1014' : 'url(#shortsGrad)'}
      stroke="#2B333E"
      strokeWidth={0.8}
    />
  );
};

const renderSideTorso = (pose: PoseSpec, ex: Exercise): React.ReactElement => {
  const { pelvis, waist, chest, neck, facing, shR, hipR } = pose;
  const spineAxis = norm(sub(neck, pelvis));
  const rawPerp = perp(spineAxis);
  // For sideR (facing +1), rawPerp points to anterior (chest/abs). For sideL (facing -1), flip.
  const fwd = facing === 1 ? rawPerp : mul(rawPerp, -1);
  const back = mul(fwd, -1);

  const spineAt = (t: number): Pt =>
    t < 0.5
      ? quadPt(pelvis, lerpPt(pelvis, waist, 0.65), chest, t * 2)
      : quadPt(chest, lerpPt(chest, waist, 0.15), neck, (t - 0.5) * 2);

  // Outer silhouette points (posterior top->bottom, anterior bottom->top)
  const backPts: Pt[] = [
    add(spineAt(0.98), mul(back, 5.5)), // neck base
    add(spineAt(0.84), mul(back, 10.5)), // upper back / trap slope
    add(spineAt(0.62), mul(back, 13.8)), // lat curve
    add(spineAt(0.36), mul(back, 10.2)), // lower back curve
    add(spineAt(0.14), mul(back, 13.6)), // glute curve
    add(spineAt(0.0), mul(back, 10.8)), // base pelvis
  ];

  const frontPts: Pt[] = [
    add(spineAt(0.02), mul(fwd, 9.2)), // lower abdomen / pelvis front
    add(spineAt(0.24), mul(fwd, 9.8)), // lower abs
    add(spineAt(0.48), mul(fwd, 10.8)), // upper abs / rib flare
    add(spineAt(0.72), mul(fwd, 14.4)), // pectoral shelf
    add(spineAt(0.88), mul(fwd, 10.4)), // upper chest / clavicle
    add(spineAt(0.99), mul(fwd, 5.2)), // throat
  ];

  const torsoShell = smoothClosedPath([...backPts, ...frontPts]);

  // Individual sculpted torso muscles
  const chestPts = [
    add(spineAt(0.88), mul(fwd, 4.2)),
    add(spineAt(0.85), mul(fwd, 11.4)),
    add(spineAt(0.72), mul(fwd, 14.6)),
    add(spineAt(0.62), mul(fwd, 12.2)),
    add(spineAt(0.64), mul(fwd, 4.5)),
    lerpPt(shR, add(spineAt(0.76), mul(fwd, 4)), 0.35),
  ];
  const chestRim = smoothOpenPath([chestPts[1], chestPts[2], chestPts[3]]);

  const absPts = [
    add(spineAt(0.58), mul(fwd, 5.8)),
    add(spineAt(0.54), mul(fwd, 11.0)),
    add(spineAt(0.34), mul(fwd, 10.4)),
    add(spineAt(0.12), mul(fwd, 9.6)),
    add(spineAt(0.08), mul(fwd, 5.0)),
    add(spineAt(0.34), mul(fwd, 5.4)),
  ];
  const absLines = `${smoothOpenPath([
    add(spineAt(0.42), mul(fwd, 6.2)),
    add(spineAt(0.42), mul(fwd, 10.4)),
  ])} ${smoothOpenPath([
    add(spineAt(0.26), mul(fwd, 5.8)),
    add(spineAt(0.26), mul(fwd, 10.0)),
  ])}`;

  const obliquesPts = [
    add(spineAt(0.52), mul(fwd, 1.0)),
    add(spineAt(0.5), mul(fwd, 5.6)),
    add(spineAt(0.2), mul(fwd, 5.0)),
    add(spineAt(0.14), mul(fwd, 0.2)),
    add(spineAt(0.32), mul(back, 1.2)),
  ];

  const trapsPts = [
    add(spineAt(0.98), mul(back, 5.4)),
    add(spineAt(0.84), mul(back, 10.8)),
    add(spineAt(0.75), mul(back, 4.2)),
    lerpPt(shR, spineAt(0.86), 0.3),
    add(spineAt(0.95), mul(fwd, 0.8)),
  ];

  const upperBackPts = [
    add(spineAt(0.84), mul(back, 10.8)),
    add(spineAt(0.68), mul(back, 13.4)),
    add(spineAt(0.64), mul(back, 4.5)),
    lerpPt(shR, spineAt(0.75), 0.2),
  ];

  const latsPts = [
    add(spineAt(0.68), mul(back, 13.2)),
    add(spineAt(0.42), mul(back, 10.4)),
    add(spineAt(0.36), mul(back, 3.2)),
    add(spineAt(0.56), mul(fwd, 1.6)),
    add(spineAt(0.68), mul(back, 2.2)),
  ];

  const lowerBackPts = [
    add(spineAt(0.42), mul(back, 10.2)),
    add(spineAt(0.18), mul(back, 11.6)),
    add(spineAt(0.16), mul(back, 4.2)),
    add(spineAt(0.38), mul(back, 3.0)),
  ];

  const glutePts = [
    add(spineAt(0.18), mul(back, 12.2)),
    add(spineAt(0.06), mul(back, 13.8)),
    add(spineAt(-0.04), mul(back, 9.6)),
    add(spineAt(-0.02), mul(back, 0.6)),
    add(spineAt(0.15), mul(back, 2.4)),
  ];

  // Shorts wrap pelvis & waist cleanly
  const shortsTopB = add(spineAt(0.17), mul(back, 12.4));
  const shortsTopF = add(spineAt(0.14), mul(fwd, 9.6));
  const shortsBotF = add(spineAt(-0.06), mul(fwd, 8.8));
  const shortsBotB = add(spineAt(-0.06), mul(back, 12.2));
  const shortsPath = smoothClosedPath([shortsTopB, shortsTopF, shortsBotF, shortsBotB]);

  const roleGlutes = getRole(ex, 'glutes');

  return (
    <G>
      <Path d={torsoShell} fill="url(#silver)" stroke="#363F4D" strokeWidth={0.95} />
      {renderMuscleGroup('lats', smoothClosedPath(latsPts), smoothOpenPath([latsPts[0], latsPts[1]]), getRole(ex, 'lats'))}
      {renderMuscleGroup('uback', smoothClosedPath(upperBackPts), smoothOpenPath([upperBackPts[0], upperBackPts[1]]), getRole(ex, 'upperBack'))}
      {renderMuscleGroup('traps', smoothClosedPath(trapsPts), smoothOpenPath([trapsPts[0], trapsPts[1]]), getRole(ex, 'traps'))}
      {renderMuscleGroup('lback', smoothClosedPath(lowerBackPts), smoothOpenPath([lowerBackPts[0], lowerBackPts[1]]), getRole(ex, 'lowerBack'))}
      {renderMuscleGroup('obl', smoothClosedPath(obliquesPts), '', getRole(ex, 'obliques'))}
      {renderMuscleGroup('abs', smoothClosedPath(absPts), smoothOpenPath([absPts[1], absPts[2], absPts[3]]), getRole(ex, 'abs'), false, 1, absLines)}
      {renderMuscleGroup('chest', smoothClosedPath(chestPts), chestRim, getRole(ex, 'chest'))}
      <Path d={shortsPath} fill="url(#shortsGrad)" stroke="#2F3846" strokeWidth={0.9} />
      <Line
        x1={shortsTopB.x}
        y1={shortsTopB.y}
        x2={shortsTopF.x}
        y2={shortsTopF.y}
        stroke="#465263"
        strokeWidth={1.3}
        strokeLinecap="round"
      />
      {roleGlutes !== 'neutral'
        ? renderMuscleGroup(
            'glutes-active',
            smoothClosedPath(glutePts),
            smoothOpenPath([glutePts[0], glutePts[1]]),
            roleGlutes,
            false,
            0.88,
          )
        : null}
      {hipR ? (
        <Circle cx={hipR.x} cy={hipR.y} r={0.1} fill="none" />
      ) : null}
    </G>
  );
};

const renderFrontTorso = (pose: PoseSpec, ex: Exercise): React.ReactElement => {
  const { pelvis, waist, chest, neck, shL, shR, hipL, hipR } = pose;
  const u = norm(sub(neck, pelvis));
  const lat = perp(u); // points right-side of body (toward shR / hipR)
  const h = dist(pelvis, neck);

  // Project bilateral shoulders & hips cleanly onto local basis
  const pCenter = (t: number): Pt =>
    t < 0.5
      ? quadPt(pelvis, lerpPt(pelvis, waist, 0.7), chest, t * 2)
      : quadPt(chest, lerpPt(chest, waist, 0.15), neck, (t - 0.5) * 2);

  const wShL = Math.max(12, Math.abs((shL.x - chest.x) * lat.x + (shL.y - chest.y) * lat.y));
  const wShR = Math.max(12, Math.abs((shR.x - chest.x) * lat.x + (shR.y - chest.y) * lat.y));
  const wHipL = Math.max(9, Math.abs((hipL.x - pelvis.x) * lat.x + (hipL.y - pelvis.y) * lat.y));
  const wHipR = Math.max(9, Math.abs((hipR.x - pelvis.x) * lat.x + (hipR.y - pelvis.y) * lat.y));

  const shLIn = add(pCenter(0.82), mul(lat, -wShL * 0.86));
  const shRIn = add(pCenter(0.82), mul(lat, wShR * 0.86));
  const latL = add(pCenter(0.62), mul(lat, -wShL * 0.88));
  const latR = add(pCenter(0.62), mul(lat, wShR * 0.88));
  const waistL = add(pCenter(0.34), mul(lat, -wHipL * 0.92));
  const waistR = add(pCenter(0.34), mul(lat, wHipR * 0.92));
  const hipOutL = add(pCenter(0.06), mul(lat, -wHipL * 1.15));
  const hipOutR = add(pCenter(0.06), mul(lat, wHipR * 1.15));
  const neckL = add(neck, mul(lat, -5.5));
  const neckR = add(neck, mul(lat, 5.5));
  const groin = add(pelvis, mul(u, -h * 0.06));

  const torsoShell = smoothClosedPath([
    neckL,
    shLIn,
    latL,
    waistL,
    hipOutL,
    groin,
    hipOutR,
    waistR,
    latR,
    shRIn,
    neckR,
  ]);

  // Bilateral traps
  const trapL = smoothClosedPath([
    neckL,
    add(neck, mul(lat, -2)),
    add(pCenter(0.86), mul(lat, -2)),
    shLIn,
    add(lerpPt(neckL, shLIn, 0.45), mul(u, 3.2)),
  ]);
  const trapR = smoothClosedPath([
    neckR,
    add(neck, mul(lat, 2)),
    add(pCenter(0.86), mul(lat, 2)),
    shRIn,
    add(lerpPt(neckR, shRIn, 0.45), mul(u, 3.2)),
  ]);

  // Bilateral lats (flaring sides under armpits)
  const latWingL = smoothClosedPath([
    add(pCenter(0.68), mul(lat, -wShL * 0.56)),
    latL,
    add(pCenter(0.42), mul(lat, -wHipL * 0.95)),
    add(pCenter(0.44), mul(lat, -wHipL * 0.54)),
  ]);
  const latWingR = smoothClosedPath([
    add(pCenter(0.68), mul(lat, wShR * 0.56)),
    latR,
    add(pCenter(0.42), mul(lat, wHipR * 0.95)),
    add(pCenter(0.44), mul(lat, wHipR * 0.54)),
  ]);

  // Bilateral sculpted pectorals
  const pecMidTop = pCenter(0.82);
  const pecMidBot = pCenter(0.62);
  const pecL = smoothClosedPath([
    add(pecMidTop, mul(lat, -1.2)),
    shLIn,
    add(pCenter(0.64), mul(lat, -wShL * 0.78)),
    add(pecMidBot, mul(lat, -1.4)),
  ]);
  const pecR = smoothClosedPath([
    add(pecMidTop, mul(lat, 1.2)),
    shRIn,
    add(pCenter(0.64), mul(lat, wShR * 0.78)),
    add(pecMidBot, mul(lat, 1.4)),
  ]);

  // Bilateral sculpted 6-pack abs
  const absCol = smoothClosedPath([
    add(pCenter(0.57), mul(lat, -6.2)),
    add(pCenter(0.57), mul(lat, 6.2)),
    add(pCenter(0.32), mul(lat, 5.4)),
    add(pCenter(0.1), mul(lat, 4.2)),
    add(pCenter(0.1), mul(lat, -4.2)),
    add(pCenter(0.32), mul(lat, -5.4)),
  ]);
  const absDetail = `${smoothOpenPath([pCenter(0.54), pCenter(0.14)])} ${smoothOpenPath([
    add(pCenter(0.44), mul(lat, -5.2)),
    add(pCenter(0.44), mul(lat, 5.2)),
  ])} ${smoothOpenPath([
    add(pCenter(0.31), mul(lat, -4.8)),
    add(pCenter(0.31), mul(lat, 4.8)),
  ])}`;

  // Bilateral sculpted obliques
  const oblL = smoothClosedPath([
    add(pCenter(0.52), mul(lat, -wShL * 0.56)),
    add(pCenter(0.52), mul(lat, -6.6)),
    add(pCenter(0.14), mul(lat, -4.8)),
    add(pCenter(0.14), mul(lat, -wHipL * 1.06)),
    waistL,
  ]);
  const oblR = smoothClosedPath([
    add(pCenter(0.52), mul(lat, wShR * 0.56)),
    add(pCenter(0.52), mul(lat, 6.6)),
    add(pCenter(0.14), mul(lat, 4.8)),
    add(pCenter(0.14), mul(lat, wHipR * 1.06)),
    waistR,
  ]);

  // Black shorts
  const shTopL = add(pCenter(0.14), mul(lat, -wHipL * 1.08));
  const shTopR = add(pCenter(0.14), mul(lat, wHipR * 1.08));
  const shortsPath = smoothClosedPath([
    shTopL,
    shTopR,
    add(pCenter(-0.02), mul(lat, wHipR * 1.2)),
    groin,
    add(pCenter(-0.02), mul(lat, -wHipL * 1.2)),
  ]);

  const roleTraps = getRole(ex, 'traps');
  const roleLats = getRole(ex, 'lats');
  const roleChest = getRole(ex, 'chest');
  const roleAbs = getRole(ex, 'abs');
  const roleObl = getRole(ex, 'obliques');
  const roleGlutes = getRole(ex, 'glutes');

  return (
    <G>
      <Path d={torsoShell} fill="url(#silver)" stroke="#363F4D" strokeWidth={0.95} />
      {renderMuscleGroup('f-trapL', trapL, '', roleTraps)}
      {renderMuscleGroup('f-trapR', trapR, '', roleTraps)}
      {renderMuscleGroup('f-latL', latWingL, '', roleLats)}
      {renderMuscleGroup('f-latR', latWingR, '', roleLats)}
      {renderMuscleGroup('f-oblL', oblL, '', roleObl)}
      {renderMuscleGroup('f-oblR', oblR, '', roleObl)}
      {renderMuscleGroup('f-abs', absCol, '', roleAbs, false, 1, absDetail)}
      {renderMuscleGroup('f-pecL', pecL, '', roleChest)}
      {renderMuscleGroup('f-pecR', pecR, '', roleChest)}
      <Path d={shortsPath} fill="url(#shortsGrad)" stroke="#2F3846" strokeWidth={0.9} />
      <Line x1={shTopL.x} y1={shTopL.y} x2={shTopR.x} y2={shTopR.y} stroke="#465263" strokeWidth={1.2} />
      {roleGlutes !== 'neutral' ? (
        <G>
          {renderMuscleGroup(
            'f-gluteL',
            smoothClosedPath([
              add(pCenter(0.1), mul(lat, -wHipL * 0.72)),
              add(pCenter(0.12), mul(lat, -wHipL * 1.12)),
              add(pCenter(-0.02), mul(lat, -wHipL * 1.14)),
              add(pCenter(-0.02), mul(lat, -wHipL * 0.65)),
            ]),
            '',
            roleGlutes,
            false,
            0.86,
          )}
          {renderMuscleGroup(
            'f-gluteR',
            smoothClosedPath([
              add(pCenter(0.1), mul(lat, wHipR * 0.72)),
              add(pCenter(0.12), mul(lat, wHipR * 1.12)),
              add(pCenter(-0.02), mul(lat, wHipR * 1.14)),
              add(pCenter(-0.02), mul(lat, wHipR * 0.65)),
            ]),
            '',
            roleGlutes,
            false,
            0.86,
          )}
        </G>
      ) : null}
    </G>
  );
};

const renderBackTorso = (pose: PoseSpec, ex: Exercise): React.ReactElement => {
  const { pelvis, waist, chest, neck, shL, shR, hipL, hipR } = pose;
  const u = norm(sub(neck, pelvis));
  const lat = perp(u);
  const h = dist(pelvis, neck);

  const pCenter = (t: number): Pt =>
    t < 0.5
      ? quadPt(pelvis, lerpPt(pelvis, waist, 0.7), chest, t * 2)
      : quadPt(chest, lerpPt(chest, waist, 0.15), neck, (t - 0.5) * 2);

  const wShL = Math.max(12, Math.abs((shL.x - chest.x) * lat.x + (shL.y - chest.y) * lat.y));
  const wShR = Math.max(12, Math.abs((shR.x - chest.x) * lat.x + (shR.y - chest.y) * lat.y));
  const wHipL = Math.max(9, Math.abs((hipL.x - pelvis.x) * lat.x + (hipL.y - pelvis.y) * lat.y));
  const wHipR = Math.max(9, Math.abs((hipR.x - pelvis.x) * lat.x + (hipR.y - pelvis.y) * lat.y));

  const shLIn = add(pCenter(0.82), mul(lat, -wShL * 0.88));
  const shRIn = add(pCenter(0.82), mul(lat, wShR * 0.88));
  const latL = add(pCenter(0.6), mul(lat, -wShL * 0.94));
  const latR = add(pCenter(0.6), mul(lat, wShR * 0.94));
  const waistL = add(pCenter(0.32), mul(lat, -wHipL * 0.95));
  const waistR = add(pCenter(0.32), mul(lat, wHipR * 0.95));
  const hipOutL = add(pCenter(0.06), mul(lat, -wHipL * 1.18));
  const hipOutR = add(pCenter(0.06), mul(lat, wHipR * 1.18));
  const neckL = add(neck, mul(lat, -5.6));
  const neckR = add(neck, mul(lat, 5.6));
  const groin = add(pelvis, mul(u, -h * 0.06));

  const torsoShell = smoothClosedPath([
    neckL,
    shLIn,
    latL,
    waistL,
    hipOutL,
    groin,
    hipOutR,
    waistR,
    latR,
    shRIn,
    neckR,
  ]);

  // Diamond traps
  const trapsDiamond = smoothClosedPath([
    neckL,
    add(lerpPt(neckL, shLIn, 0.5), mul(u, 2.2)),
    add(pCenter(0.8), mul(lat, -wShL * 0.42)),
    pCenter(0.54),
    add(pCenter(0.8), mul(lat, wShR * 0.42)),
    add(lerpPt(neckR, shRIn, 0.5), mul(u, 2.2)),
    neckR,
  ]);

  // Upper back (rhomboids / teres / rear scapulae)
  const uBackL = smoothClosedPath([
    shLIn,
    add(pCenter(0.65), mul(lat, -wShL * 0.78)),
    add(pCenter(0.64), mul(lat, -3)),
    add(pCenter(0.8), mul(lat, -wShL * 0.4)),
  ]);
  const uBackR = smoothClosedPath([
    shRIn,
    add(pCenter(0.65), mul(lat, wShR * 0.78)),
    add(pCenter(0.64), mul(lat, 3)),
    add(pCenter(0.8), mul(lat, wShR * 0.4)),
  ]);

  // Wide sweeping lats
  const latsL = smoothClosedPath([
    add(pCenter(0.64), mul(lat, -wShL * 0.86)),
    latL,
    waistL,
    add(pCenter(0.24), mul(lat, -4.5)),
    add(pCenter(0.54), mul(lat, -2.5)),
  ]);
  const latsR = smoothClosedPath([
    add(pCenter(0.64), mul(lat, wShR * 0.86)),
    latR,
    waistR,
    add(pCenter(0.24), mul(lat, 4.5)),
    add(pCenter(0.54), mul(lat, 2.5)),
  ]);

  // Lower back erectors
  const lBack = smoothClosedPath([
    add(pCenter(0.38), mul(lat, -6.4)),
    add(pCenter(0.38), mul(lat, 6.4)),
    add(pCenter(0.14), mul(lat, 7.6)),
    add(pCenter(0.14), mul(lat, -7.6)),
  ]);
  const spineLine = smoothOpenPath([pCenter(0.88), pCenter(0.14)]);

  const shTopL = add(pCenter(0.14), mul(lat, -wHipL * 1.1));
  const shTopR = add(pCenter(0.14), mul(lat, wHipR * 1.1));
  const shortsPath = smoothClosedPath([
    shTopL,
    shTopR,
    add(pCenter(-0.02), mul(lat, wHipR * 1.2)),
    groin,
    add(pCenter(-0.02), mul(lat, -wHipL * 1.2)),
  ]);

  const roleTraps = getRole(ex, 'traps');
  const roleUBack = getRole(ex, 'upperBack');
  const roleLats = getRole(ex, 'lats');
  const roleLBack = getRole(ex, 'lowerBack');
  const roleGlutes = getRole(ex, 'glutes');

  return (
    <G>
      <Path d={torsoShell} fill="url(#silver)" stroke="#363F4D" strokeWidth={0.95} />
      {renderMuscleGroup('b-latsL', latsL, '', roleLats)}
      {renderMuscleGroup('b-latsR', latsR, '', roleLats)}
      {renderMuscleGroup('b-ubackL', uBackL, '', roleUBack)}
      {renderMuscleGroup('b-ubackR', uBackR, '', roleUBack)}
      {renderMuscleGroup('b-lback', lBack, '', roleLBack)}
      {renderMuscleGroup('b-traps', trapsDiamond, '', roleTraps, false, 1, spineLine)}
      <Path d={shortsPath} fill="url(#shortsGrad)" stroke="#2F3846" strokeWidth={0.9} />
      <Line x1={shTopL.x} y1={shTopL.y} x2={shTopR.x} y2={shTopR.y} stroke="#465263" strokeWidth={1.2} />
      {roleGlutes !== 'neutral' ? (
        <G>
          {renderMuscleGroup(
            'b-gluteL',
            smoothClosedPath([
              add(pCenter(0.12), mul(lat, -1.5)),
              add(pCenter(0.12), mul(lat, -wHipL * 1.12)),
              add(pCenter(-0.02), mul(lat, -wHipL * 1.12)),
              add(pCenter(-0.03), mul(lat, -1.5)),
            ]),
            '',
            roleGlutes,
            false,
            0.86,
          )}
          {renderMuscleGroup(
            'b-gluteR',
            smoothClosedPath([
              add(pCenter(0.12), mul(lat, 1.5)),
              add(pCenter(0.12), mul(lat, wHipR * 1.12)),
              add(pCenter(-0.02), mul(lat, wHipR * 1.12)),
              add(pCenter(-0.03), mul(lat, 1.5)),
            ]),
            '',
            roleGlutes,
            false,
            0.86,
          )}
        </G>
      ) : null}
    </G>
  );
};

// Equipment helpers
const drawWeightTower = (x: number, topY: number, botY: number, w = 24): React.ReactElement => {
  const stackCount = 7;
  const plates: React.ReactElement[] = [];
  for (let i = 0; i < stackCount; i++) {
    const py = topY + 26 + i * 11;
    if (py + 8 < botY - 12) {
      plates.push(
        <Rect
          key={`pl-${i}`}
          x={x + 4}
          y={py}
          width={w - 8}
          height={7.5}
          rx={1.5}
          fill="url(#plateGrad)"
          stroke="#465060"
          strokeWidth={0.65}
        />,
      );
    }
  }
  return (
    <G>
      <Rect
        x={x}
        y={topY}
        width={w}
        height={botY - topY}
        rx={3}
        fill="url(#metalDark)"
        stroke="#4D5766"
        strokeWidth={1}
      />
      <Line x1={x + 6} y1={topY + 14} x2={x + 6} y2={botY - 8} stroke="#8B98AA" strokeWidth={1.2} />
      <Line x1={x + w - 6} y1={topY + 14} x2={x + w - 6} y2={botY - 8} stroke="#8B98AA" strokeWidth={1.2} />
      {plates}
      <Rect x={x - 3} y={botY - 5} width={w + 6} height={5} rx={2} fill="#252B34" stroke="#4D5766" strokeWidth={0.8} />
    </G>
  );
};

const drawPlateEllipse = (
  cx: number,
  cy: number,
  rx: number,
  ry: number,
  tiltDeg = 0,
): React.ReactElement => (
  <G transform={`translate(${n1(cx)}, ${n1(cy)}) rotate(${n1(tiltDeg)})`}>
    <Ellipse cx={0} cy={0} rx={rx} ry={ry} fill="url(#plateGrad)" stroke="#535F70" strokeWidth={1.2} />
    <Ellipse cx={0} cy={0} rx={rx * 0.68} ry={ry * 0.68} fill="none" stroke="#363F4D" strokeWidth={1} />
    <Ellipse cx={0} cy={0} rx={rx * 0.24} ry={ry * 0.24} fill="#8F9CAD" stroke="#282F39" strokeWidth={0.8} />
  </G>
);

const drawDumbbell = (c: Pt, angleDeg: number, scale = 1): React.ReactElement => (
  <G transform={`translate(${n1(c.x)}, ${n1(c.y)}) rotate(${n1(angleDeg)}) scale(${scale})`}>
    <Line x1={-9} y1={0} x2={9} y2={0} stroke="#BFCBDC" strokeWidth={2.8} strokeLinecap="round" />
    <Rect x={-12} y={-6.5} width={5.2} height={13} rx={2} fill="url(#plateGrad)" stroke="#546070" strokeWidth={0.9} />
    <Rect x={6.8} y={-6.5} width={5.2} height={13} rx={2} fill="url(#plateGrad)" stroke="#546070" strokeWidth={0.9} />
  </G>
);

const drawBenchFlat = (x1: number, x2: number, topY: number, floorY = 202): React.ReactElement => (
  <G>
    <Line x1={x1 + 14} y1={topY + 9} x2={x1 + 14} y2={floorY} stroke="#637082" strokeWidth={5} />
    <Line x1={x2 - 14} y1={topY + 9} x2={x2 - 14} y2={floorY} stroke="#637082" strokeWidth={5} />
    <Rect x={x1 + 6} y={floorY - 4} width={16} height={4} rx={1.5} fill="#2A313C" />
    <Rect x={x2 - 22} y={floorY - 4} width={16} height={4} rx={1.5} fill="#2A313C" />
    <Line x1={x1 + 14} y1={floorY - 12} x2={x2 - 14} y2={floorY - 12} stroke="#2E3642" strokeWidth={3.5} />
    <Rect
      x={x1}
      y={topY}
      width={x2 - x1}
      height={10}
      rx={4}
      fill="url(#padGrad)"
      stroke="#3D4756"
      strokeWidth={1}
    />
  </G>
);

const drawMat = (x1 = 46, x2 = 272): React.ReactElement => (
  <G>
    <Rect
      x={x1}
      y={199}
      width={x2 - x1}
      height={5}
      rx={2.5}
      fill="#1A2027"
      stroke="#343E4C"
      strokeWidth={0.8}
    />
    <Line x1={x1 + 8} y1={201.5} x2={x1 + 26} y2={201.5} stroke="#B6F361" strokeOpacity={0.75} strokeWidth={1.3} strokeLinecap="round" />
  </G>
);

const renderEquipBack = (idx: number, p: PoseSpec): React.ReactElement | null => {
  switch (idx) {
    case 0:
      return (
        <G>
          <Line x1={82} y1={72} x2={82} y2={202} stroke="#637082" strokeWidth={4.5} />
          <Rect x={74} y={198} width={18} height={4} rx={1.5} fill="#2B323D" />
          <Path d="M 82 96 L 88 96 L 88 90" fill="none" stroke="#6E7A8C" strokeWidth={2.5} strokeLinecap="round" />
          {drawBenchFlat(66, 186, 146)}
          {drawPlateEllipse(93, 74, 11, 22, -12)}
        </G>
      );
    case 1:
      return (
        <G>
          <Line x1={74} y1={199} x2={166} y2={199} stroke="#637082" strokeWidth={4.5} strokeLinecap="round" />
          <Line x1={86} y1={110} x2={98} y2={199} stroke="#637082" strokeWidth={4.5} strokeLinecap="round" />
          <Line x1={142} y1={156} x2={142} y2={199} stroke="#637082" strokeWidth={4.5} />
          <Polygon points="72,92 80,86 128,144 120,151" fill="url(#padGrad)" stroke="#3D4756" strokeWidth={1} />
          <Polygon points="122,147 156,152 154,160 120,155" fill="url(#padGrad)" stroke="#3D4756" strokeWidth={1} />
          {drawDumbbell(p.wrL, 0, 0.94)}
        </G>
      );
    case 2:
      return (
        <G>
          {drawWeightTower(62, 42, 202, 24)}
          <Line x1={74} y1={198} x2={162} y2={198} stroke="#637082" strokeWidth={5} strokeLinecap="round" />
          <Line x1={100} y1={146} x2={100} y2={198} stroke="#637082" strokeWidth={4.5} />
          <Line x1={134} y1={150} x2={134} y2={198} stroke="#637082" strokeWidth={4.5} />
          <Rect x={94} y={80} width={11} height={68} rx={4} fill="url(#padGrad)" stroke="#3D4756" strokeWidth={1} />
          <Rect x={98} y={145} width={44} height={9} rx={3.5} fill="url(#padGrad)" stroke="#3D4756" strokeWidth={1} />
          <Path d="M 76 54 L 146 54 L 168 103" fill="none" stroke="#4D5868" strokeWidth={3.5} strokeLinejoin="round" />
          <Circle cx={146} cy={54} r={3.8} fill="#8C99AB" />
        </G>
      );
    case 3:
      return (
        <G>
          {drawWeightTower(24, 24, 202, 20)}
          {drawWeightTower(276, 24, 202, 20)}
          <Line x1={34} y1={24} x2={286} y2={24} stroke="#637082" strokeWidth={4} />
          <Circle cx={45} cy={40} r={4} fill="#8C99AB" />
          <Circle cx={275} cy={40} r={4} fill="#8C99AB" />
        </G>
      );
    case 4:
      return drawMat(48, 264);
    case 5:
      return (
        <G>
          <Line x1={96} y1={199} x2={220} y2={199} stroke="#637082" strokeWidth={4.5} strokeLinecap="round" />
          <Line x1={116} y1={108} x2={116} y2={199} stroke="#28303B" strokeWidth={4} />
          <Line x1={114} y1={108} x2={216} y2={108} stroke="#4C5868" strokeWidth={4} strokeLinecap="round" />
        </G>
      );
    case 6:
      return (
        <G>
          <Line x1={84} y1={30} x2={236} y2={30} stroke="#BFCBDC" strokeWidth={3.2} strokeLinecap="round" />
          <Rect x={88} y={14} width={7} height={32} rx={2} fill="url(#plateGrad)" stroke="#556173" strokeWidth={0.9} />
          <Rect x={97} y={18} width={5} height={24} rx={1.5} fill="url(#plateGrad)" stroke="#556173" strokeWidth={0.8} />
          <Rect x={225} y={14} width={7} height={32} rx={2} fill="url(#plateGrad)" stroke="#556173" strokeWidth={0.9} />
          <Rect x={218} y={18} width={5} height={24} rx={1.5} fill="url(#plateGrad)" stroke="#556173" strokeWidth={0.8} />
        </G>
      );
    case 7:
      return null;
    case 8:
      return (
        <G>
          {drawWeightTower(28, 22, 202, 22)}
          <Circle cx={51} cy={62} r={4.2} fill="#8C99AB" />
        </G>
      );
    case 9:
      return (
        <G>
          <Line x1={84} y1={32} x2={84} y2={202} stroke="#637082" strokeWidth={5} />
          <Line x1={236} y1={32} x2={236} y2={202} stroke="#637082" strokeWidth={5} />
          <Rect x={74} y={198} width={20} height={4} rx={1.5} fill="#2B323D" />
          <Rect x={226} y={198} width={20} height={4} rx={1.5} fill="#2B323D" />
          <Line x1={80} y1={34} x2={240} y2={34} stroke="#BFCBDC" strokeWidth={4} strokeLinecap="round" />
        </G>
      );
    case 10:
      return (
        <G>
          {drawWeightTower(222, 24, 202, 24)}
          <Line x1={234} y1={24} x2={152} y2={24} stroke="#637082" strokeWidth={5} strokeLinecap="round" />
          <Circle cx={158} cy={24} r={4.5} fill="#8C99AB" />
          <Line x1={156} y1={146} x2={156} y2={202} stroke="#637082" strokeWidth={5} />
          <Line x1={156} y1={199} x2={234} y2={199} stroke="#637082" strokeWidth={4.5} strokeLinecap="round" />
          <Rect x={135} y={138} width={42} height={9} rx={3.5} fill="url(#padGrad)" stroke="#3D4756" strokeWidth={1} />
        </G>
      );
    case 11:
      return drawPlateEllipse(152, 112, 11, 22, -14);
    case 12:
      return drawBenchFlat(74, 204, 148);
    case 13:
      return (
        <G>
          {drawWeightTower(224, 28, 202, 24)}
          <Line x1={68} y1={199} x2={236} y2={199} stroke="#637082" strokeWidth={4.5} strokeLinecap="round" />
          <Line x1={84} y1={164} x2={84} y2={199} stroke="#637082" strokeWidth={4.5} />
          <Line x1={156} y1={164} x2={156} y2={199} stroke="#637082" strokeWidth={4.5} />
          <Rect x={66} y={156} width={104} height={9} rx={3.5} fill="url(#padGrad)" stroke="#3D4756" strokeWidth={1} />
          <Polygon points="188,168 202,126 208,128 194,172" fill="#2A323D" stroke="#4D5868" strokeWidth={1} />
          <Circle cx={224} cy={132} r={4.2} fill="#8C99AB" />
        </G>
      );
    case 14:
      return (
        <G>
          {drawWeightTower(198, 36, 202, 24)}
          <Line x1={82} y1={199} x2={212} y2={199} stroke="#637082" strokeWidth={4.5} strokeLinecap="round" />
          <Line x1={104} y1={152} x2={104} y2={199} stroke="#637082" strokeWidth={4.5} />
          <Line x1={142} y1={96} x2={142} y2={199} stroke="#637082" strokeWidth={4.5} />
          <Rect x={82} y={145} width={44} height={9} rx={3.5} fill="url(#padGrad)" stroke="#3D4756" strokeWidth={1} />
          <Polygon points="134,96 144,96 146,134 136,134" fill="url(#padGrad)" stroke="#3D4756" strokeWidth={1} />
          <Line x1={202} y1={72} x2={126} y2={104} stroke="#4C5868" strokeWidth={3.5} strokeLinecap="round" />
        </G>
      );
    case 15:
      return null;
    case 16:
      return (
        <G>
          <Line x1={76} y1={198} x2={182} y2={198} stroke="#637082" strokeWidth={5} strokeLinecap="round" />
          <Line x1={82} y1={194} x2={158} y2={124} stroke="#637082" strokeWidth={5} strokeLinecap="round" />
          <Line x1={146} y1={134} x2={146} y2={198} stroke="#637082" strokeWidth={4.5} />
        </G>
      );
    case 17:
    case 18:
      return null;
    case 19:
      return (
        <G>
          {drawWeightTower(222, 24, 202, 24)}
          <Line x1={234} y1={28} x2={170} y2={28} stroke="#637082" strokeWidth={4.5} strokeLinecap="round" />
          <Circle cx={172} cy={28} r={4} fill="#8C99AB" />
        </G>
      );
    case 20:
      return (
        <G>
          {drawBenchFlat(70, 192, 148)}
          {drawPlateEllipse(52, 102, 8, 16, -15)}
        </G>
      );
    case 21:
      return (
        <G>
          <Line x1={62} y1={44} x2={62} y2={202} stroke="#637082" strokeWidth={5} />
          <Rect x={52} y={198} width={22} height={4} rx={1.5} fill="#2B323D" />
          <Path d="M 62 94 L 74 94 L 74 88" fill="none" stroke="#6E7A8C" strokeWidth={2.5} strokeLinecap="round" />
          <Line x1={62} y1={136} x2={88} y2={136} stroke="#4C5868" strokeWidth={3} strokeLinecap="round" />
          {drawPlateEllipse(145, 72, 11, 22, -14)}
          <Line x1={145} y1={72} x2={166} y2={88} stroke="#BFCBDC" strokeWidth={3.2} />
        </G>
      );
    case 22:
      return (
        <G>
          {drawPlateEllipse(192, 140, 12, 24, -14)}
        </G>
      );
    case 23:
      return drawDumbbell(p.wrL, 0, 0.96);
    case 24:
      return (
        <G>
          <Line x1={56} y1={199} x2={264} y2={199} stroke="#637082" strokeWidth={5} strokeLinecap="round" />
          <Line x1={82} y1={134} x2={82} y2={199} stroke="#637082" strokeWidth={4.5} />
          <Line x1={222} y1={82} x2={222} y2={199} stroke="#637082" strokeWidth={4.5} />
          <Line x1={116} y1={184} x2={252} y2={52} stroke="#4E5B6B" strokeWidth={4.5} strokeLinecap="round" />
          <Line x1={124} y1={192} x2={258} y2={60} stroke="#363F4D" strokeWidth={3.5} strokeLinecap="round" />
          <Polygon points="66,118 75,112 110,162 101,168" fill="url(#padGrad)" stroke="#3D4756" strokeWidth={1} />
          <Polygon points="104,166 138,178 134,186 100,174" fill="url(#padGrad)" stroke="#3D4756" strokeWidth={1} />
        </G>
      );
    case 25:
      return drawDumbbell(p.wrL, 0, 0.95);
    case 26:
      return (
        <G>
          {drawBenchFlat(48, 114, 156)}
          {drawDumbbell(p.wrL, 0, 0.95)}
        </G>
      );
    case 27:
      return (
        <G>
          {drawWeightTower(64, 38, 202, 24)}
          <Line x1={76} y1={199} x2={166} y2={199} stroke="#637082" strokeWidth={4.5} strokeLinecap="round" />
          <Line x1={112} y1={148} x2={112} y2={199} stroke="#637082" strokeWidth={4.5} />
          <Line x1={150} y1={148} x2={150} y2={199} stroke="#637082" strokeWidth={4.5} />
          <Polygon points="98,80 109,80 112,144 101,144" fill="url(#padGrad)" stroke="#3D4756" strokeWidth={1} />
          <Rect x={102} y={142} width={52} height={9} rx={3.5} fill="url(#padGrad)" stroke="#3D4756" strokeWidth={1} />
        </G>
      );
    case 28:
      return (
        <G>
          {drawWeightTower(224, 54, 202, 24)}
          <Line x1={96} y1={199} x2={236} y2={199} stroke="#637082" strokeWidth={4.5} strokeLinecap="round" />
          <Line x1={108} y1={152} x2={108} y2={199} stroke="#637082" strokeWidth={4.5} />
          <Line x1={196} y1={154} x2={196} y2={199} stroke="#637082" strokeWidth={4.5} />
          <Polygon points="88,144 214,148 214,158 88,154" fill="url(#padGrad)" stroke="#3D4756" strokeWidth={1} />
        </G>
      );
    case 29:
      return (
        <G>
          {drawBenchFlat(48, 118, 142)}
          {drawPlateEllipse(178, 118, 12, 24, -14)}
        </G>
      );
    case 30:
      return (
        <G>
          {drawWeightTower(84, 28, 202, 24)}
          <Line x1={96} y1={199} x2={182} y2={199} stroke="#637082" strokeWidth={4.5} strokeLinecap="round" />
          <Rect x={142} y={190} width={34} height={12} rx={2.5} fill="#2A313C" stroke="#4D5868" strokeWidth={1} />
        </G>
      );
    case 31:
      return (
        <G>
          {drawWeightTower(204, 38, 202, 24)}
          <Line x1={120} y1={199} x2={216} y2={199} stroke="#637082" strokeWidth={4.5} strokeLinecap="round" />
          <Line x1={160} y1={134} x2={160} y2={199} stroke="#637082" strokeWidth={5} />
          <Rect x={142} y={72} width={36} height={54} rx={6} fill="url(#padGrad)" stroke="#3D4756" strokeWidth={1} />
          <Rect x={134} y={124} width={52} height={10} rx={4} fill="url(#padGrad)" stroke="#3D4756" strokeWidth={1} />
        </G>
      );
    case 32:
      return (
        <G>
          {drawWeightTower(46, 22, 202, 24)}
          <Circle cx={71} cy={34} r={4} fill="#8C99AB" />
          {drawMat(114, 236)}
        </G>
      );
    case 33:
      return drawMat(48, 268);
    case 34:
      return drawMat(46, 272);
    case 35:
      return (
        <G>
          <Line x1={84} y1={22} x2={84} y2={202} stroke="#637082" strokeWidth={5} />
          <Line x1={236} y1={22} x2={236} y2={202} stroke="#637082" strokeWidth={5} />
          <Rect x={74} y={198} width={20} height={4} rx={1.5} fill="#2B323D" />
          <Rect x={226} y={198} width={20} height={4} rx={1.5} fill="#2B323D" />
          <Line x1={80} y1={24} x2={240} y2={24} stroke="#BFCBDC" strokeWidth={4} strokeLinecap="round" />
        </G>
      );
    case 36:
      return (
        <G>
          <Rect x={70} y={188} width={166} height={10} rx={4} fill="url(#padGrad)" stroke="#485363" strokeWidth={1} />
          <Line x1={76} y1={193} x2={228} y2={193} stroke="#101419" strokeWidth={2.5} />
          <Line x1={84} y1={198} x2={84} y2={202} stroke="#4C5868" strokeWidth={5} />
          <Line x1={222} y1={192} x2={228} y2={92} stroke="#637082" strokeWidth={5.5} strokeLinecap="round" />
          <Polygon points="204,84 236,92 232,100 200,92" fill="#1C222B" stroke="#4D5868" strokeWidth={1} />
        </G>
      );
    case 37:
      return (
        <G>
          <Line x1={82} y1={199} x2={234} y2={199} stroke="#637082" strokeWidth={5} strokeLinecap="round" />
          <Line x1={116} y1={199} x2={124} y2={132} stroke="#637082" strokeWidth={4.5} />
          <Line x1={122} y1={154} x2={192} y2={168} stroke="#637082" strokeWidth={4.5} />
          <Line x1={194} y1={168} x2={190} y2={92} stroke="#637082" strokeWidth={4.5} />
          <Ellipse cx={124} cy={129} rx={13} ry={4.5} fill="url(#padGrad)" stroke="#434D5C" strokeWidth={1} />
          <Circle cx={192} cy={168} r={24} fill="url(#plateGrad)" stroke="#4E5B6B" strokeWidth={1.5} />
          <Circle cx={192} cy={168} r={14} fill="none" stroke="#303844" strokeWidth={1.2} />
          <Path d="M 188 94 C 194 86, 200 88, 198 96" fill="none" stroke="#7A8699" strokeWidth={3} strokeLinecap="round" />
          <Polygon points="178,86 196,90 194,97 176,93" fill="#1C222B" stroke="#4D5868" strokeWidth={0.9} />
          <Line x1={148} y1={168} x2={162} y2={150} stroke="#647080" strokeWidth={2.8} strokeLinecap="round" />
          <Rect x={156} y={148} width={14} height={4} rx={1.5} fill="#2A323D" />
        </G>
      );
    case 38:
      return (
        <G>
          <Circle cx={234} cy={148} r={25} fill="url(#plateGrad)" stroke="#505C6D" strokeWidth={1.4} />
          <Circle cx={234} cy={148} r={13} fill="#161A20" stroke="#394350" strokeWidth={1} />
          <Line x1={234} y1={173} x2={242} y2={202} stroke="#637082" strokeWidth={5} strokeLinecap="round" />
          <Line x1={74} y1={172} x2={216} y2={172} stroke="#BFCBDC" strokeWidth={4} strokeLinecap="round" />
          <Line x1={80} y1={172} x2={74} y2={202} stroke="#637082" strokeWidth={4.5} strokeLinecap="round" />
          <Rect x={112} y={162} width={28} height={8} rx={3} fill="url(#padGrad)" stroke="#434D5C" strokeWidth={1} />
          <Polygon points="198,172 214,142 220,144 204,174" fill="#2A323D" stroke="#4D5868" strokeWidth={1} />
        </G>
      );
    case 39:
      return (
        <G>
          <Line x1={70} y1={199} x2={232} y2={199} stroke="#637082" strokeWidth={4.5} strokeLinecap="round" />
          <Line x1={212} y1={154} x2={216} y2={199} stroke="#5B6778" strokeWidth={4.5} />
          <Polygon points="68,182 234,144 236,154 70,192" fill="url(#padGrad)" stroke="#485363" strokeWidth={1} />
          <Line x1={222} y1={148} x2={224} y2={66} stroke="#637082" strokeWidth={5.5} strokeLinecap="round" />
          <Polygon points="204,58 238,68 234,76 200,66" fill="#1C222B" stroke="#4D5868" strokeWidth={1} />
        </G>
      );
    default:
      return null;
  }
};

const renderEquipFront = (idx: number, p: PoseSpec): React.ReactElement | null => {
  switch (idx) {
    case 0:
      return (
        <G>
          <Line x1={93} y1={74} x2={132} y2={108} stroke="#BFCBDC" strokeWidth={3.2} strokeLinecap="round" />
          {drawPlateEllipse(132, 108, 12, 23, -12)}
        </G>
      );
    case 1:
      return drawDumbbell(p.wrR, 0, 0.96);
    case 2:
      return (
        <G>
          <Path d="M 142 62 L 166 109" fill="none" stroke="#687689" strokeWidth={3.8} strokeLinecap="round" />
          <Line x1={164} y1={102} x2={164} y2={116} stroke="#B6F361" strokeOpacity={0.65} strokeWidth={2.2} strokeLinecap="round" />
        </G>
      );
    case 3:
      return (
        <G>
          <Line x1={45} y1={40} x2={p.wrL.x} y2={p.wrL.y} stroke="#8D99AB" strokeWidth={1.3} />
          <Line x1={275} y1={40} x2={p.wrR.x} y2={p.wrR.y} stroke="#8D99AB" strokeWidth={1.3} />
          <Circle cx={p.wrL.x} cy={p.wrL.y} r={3.2} fill="none" stroke="#B6F361" strokeWidth={1.3} />
          <Circle cx={p.wrR.x} cy={p.wrR.y} r={3.2} fill="none" stroke="#B6F361" strokeWidth={1.3} />
        </G>
      );
    case 5:
      return (
        <G>
          <Line x1={106} y1={114} x2={106} y2={199} stroke="#637082" strokeWidth={4.5} />
          <Line x1={102} y1={114} x2={212} y2={114} stroke="#6E7C8F" strokeWidth={4.5} strokeLinecap="round" />
        </G>
      );
    case 7:
      return (
        <G>
          {drawDumbbell(p.wrL, -10, 0.92)}
          {drawDumbbell(p.wrR, 10, 0.92)}
        </G>
      );
    case 8:
      return (
        <G>
          <Line x1={51} y1={62} x2={144} y2={60} stroke="#8D99AB" strokeWidth={1.3} />
          <Path
            d={`M ${n1(p.wrL.x)} ${n1(p.wrL.y)} L 144 60 L ${n1(p.wrR.x)} ${n1(p.wrR.y)}`}
            fill="none"
            stroke="#1E242D"
            strokeWidth={3.2}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </G>
      );
    case 10:
      return (
        <G>
          <Line x1={158} y1={24} x2={158} y2={52} stroke="#8D99AB" strokeWidth={1.4} />
          <Path
            d="M 104 62 L 122 52 L 194 52 L 212 62"
            fill="none"
            stroke="#BFCBDC"
            strokeWidth={3.2}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <Rect x={131} y={145} width={14} height={8} rx={3.5} fill="url(#padGrad)" stroke="#495464" strokeWidth={0.9} />
          <Rect x={171} y={145} width={14} height={8} rx={3.5} fill="url(#padGrad)" stroke="#495464" strokeWidth={0.9} />
        </G>
      );
    case 11:
      return (
        <G>
          <Line x1={152} y1={112} x2={182} y2={142} stroke="#BFCBDC" strokeWidth={3.2} strokeLinecap="round" />
          {drawPlateEllipse(182, 142, 12, 23, -14)}
        </G>
      );
    case 12:
      return drawDumbbell(p.wrR, 6, 1.05);
    case 13:
      return (
        <G>
          <Line x1={224} y1={132} x2={116} y2={122} stroke="#8D99AB" strokeWidth={1.4} />
          <Polygon points="118,122 106,116 106,128" fill="none" stroke="#BFCBDC" strokeWidth={2.4} strokeLinejoin="round" />
        </G>
      );
    case 14:
      return (
        <G>
          <Line x1={202} y1={78} x2={120} y2={110} stroke="#6E7C8F" strokeWidth={4} strokeLinecap="round" />
          <Line x1={120} y1={104} x2={120} y2={118} stroke="#B6F361" strokeOpacity={0.65} strokeWidth={2.4} strokeLinecap="round" />
        </G>
      );
    case 15:
      return (
        <G>
          {drawDumbbell(p.wrL, 4, 1.02)}
          {drawDumbbell(p.wrR, -4, 1.02)}
        </G>
      );
    case 16:
      return (
        <G>
          <Ellipse cx={154} cy={128} rx={11} ry={6.5} fill="url(#padGrad)" stroke="#495464" strokeWidth={1} />
          <Circle cx={96} cy={182} r={5.5} fill="url(#padGrad)" stroke="#495464" strokeWidth={1} />
        </G>
      );
    case 17:
      return (
        <G>
          <Path
            d="M 114 78 L 138 78 L 148 74 L 160 81 L 172 81 L 184 74 L 194 78 L 218 79"
            fill="none"
            stroke="#BFCBDC"
            strokeWidth={3.1}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <Rect x={115} y={66} width={6} height={24} rx={2} fill="url(#plateGrad)" stroke="#546072" strokeWidth={0.9} />
          <Rect x={211} y={67} width={6} height={24} rx={2} fill="url(#plateGrad)" stroke="#546072" strokeWidth={0.9} />
        </G>
      );
    case 18:
      return (
        <G>
          {drawDumbbell(p.wrL, 84, 0.94)}
          {drawDumbbell(p.wrR, -84, 0.94)}
        </G>
      );
    case 19:
      return (
        <G>
          <Line x1={172} y1={28} x2={170} y2={116} stroke="#8D99AB" strokeWidth={1.4} />
          <Path
            d={`M ${n1(p.wrL.x)} ${n1(p.wrL.y)} L 170 116 L ${n1(p.wrR.x)} ${n1(p.wrR.y)}`}
            fill="none"
            stroke="#1B2028"
            strokeWidth={3.4}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </G>
      );
    case 20:
      return (
        <G>
          <Path
            d="M 52 102 L 64 111 L 69 119 L 76 121 L 86 130"
            fill="none"
            stroke="#BFCBDC"
            strokeWidth={2.9}
            strokeLinecap="round"
          />
          {drawPlateEllipse(86, 130, 8.5, 17, -15)}
        </G>
      );
    case 21:
      return (
        <G>
          <Line x1={165} y1={88} x2={186} y2={104} stroke="#BFCBDC" strokeWidth={3.3} strokeLinecap="round" />
          {drawPlateEllipse(186, 104, 12, 23, -14)}
        </G>
      );
    case 22:
      return (
        <G>
          <Line x1={192} y1={140} x2={156} y2={174} stroke="#BFCBDC" strokeWidth={3.3} strokeLinecap="round" />
          {drawPlateEllipse(156, 174, 13, 25, -14)}
        </G>
      );
    case 23:
      return drawDumbbell(p.wrR, 0, 0.98);
    case 24:
      return (
        <G>
          <Polygon points="190,74 198,68 230,110 222,116" fill="url(#padGrad)" stroke="#4C5868" strokeWidth={1.1} />
          <Line x1={214} y1={89} x2={244} y2={66} stroke="#BFCBDC" strokeWidth={3} strokeLinecap="round" />
          {drawPlateEllipse(233, 74, 9, 19, -36)}
          {drawPlateEllipse(240, 69, 9, 19, -36)}
        </G>
      );
    case 25:
      return drawDumbbell(p.wrR, 0, 0.96);
    case 26:
      return drawDumbbell(p.wrR, 0, 0.96);
    case 27:
      return (
        <G>
          <Circle cx={154} cy={148} r={4.5} fill="#8C99AB" />
          <Line x1={154} y1={148} x2={205} y2={144} stroke="#6E7C8F" strokeWidth={3.8} strokeLinecap="round" />
          <Circle cx={206} cy={144} r={6} fill="url(#padGrad)" stroke="#4D5868" strokeWidth={1} />
        </G>
      );
    case 28:
      return (
        <G>
          <Circle cx={102} cy={150} r={4.2} fill="#8C99AB" />
          <Line x1={102} y1={150} x2={116} y2={112} stroke="#6E7C8F" strokeWidth={3.6} strokeLinecap="round" />
          <Circle cx={116} cy={112} r={5.8} fill="url(#padGrad)" stroke="#4D5868" strokeWidth={1} />
          <Line x1={214} y1={156} x2={218} y2={170} stroke="#6E7C8F" strokeWidth={3} strokeLinecap="round" />
        </G>
      );
    case 29:
      return (
        <G>
          <Line x1={178} y1={118} x2={150} y2={146} stroke="#BFCBDC" strokeWidth={3.2} strokeLinecap="round" />
          <Line x1={169} y1={127} x2={158} y2={138} stroke="#242B35" strokeWidth={8.5} strokeLinecap="round" />
          {drawPlateEllipse(150, 146, 12.5, 25, -14)}
        </G>
      );
    case 30:
      return (
        <G>
          <Path d="M 108 54 L 158 54 L 158 62" fill="none" stroke="#687689" strokeWidth={4.2} strokeLinecap="round" strokeLinejoin="round" />
          <Rect x={146} y={56} width={22} height={8} rx={3.5} fill="url(#padGrad)" stroke="#495464" strokeWidth={1} />
          <Line x1={138} y1={54} x2={132} y2={68} stroke="#B6F361" strokeOpacity={0.65} strokeWidth={2.4} strokeLinecap="round" />
        </G>
      );
    case 31:
      return (
        <G>
          <Line x1={160} y1={130} x2={144} y2={146} stroke="#5F6B7C" strokeWidth={3.5} strokeLinecap="round" />
          <Line x1={160} y1={130} x2={176} y2={146} stroke="#5F6B7C" strokeWidth={3.5} strokeLinecap="round" />
          <Rect x={142} y={139} width={7} height={15} rx={3} fill="url(#padGrad)" stroke="#495464" strokeWidth={0.9} />
          <Rect x={171} y={139} width={7} height={15} rx={3} fill="url(#padGrad)" stroke="#495464" strokeWidth={0.9} />
          <Rect x={128} y={192} width={12} height={4} rx={1.5} fill="#363F4D" />
          <Rect x={180} y={192} width={12} height={4} rx={1.5} fill="#363F4D" />
        </G>
      );
    case 32:
      return (
        <G>
          <Line x1={71} y1={34} x2={126} y2={84} stroke="#8D99AB" strokeWidth={1.4} />
          <Path
            d={`M ${n1(p.wrL.x)} ${n1(p.wrL.y)} L 126 84 L ${n1(p.wrR.x)} ${n1(p.wrR.y)}`}
            fill="none"
            stroke="#1A2028"
            strokeWidth={3.2}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </G>
      );
    case 36:
      return (
        <G>
          <Line x1={192} y1={114} x2={224} y2={98} stroke="#5F6B7D" strokeWidth={3.6} strokeLinecap="round" />
        </G>
      );
    case 37:
      return (
        <G>
          <Line x1={148} y1={168} x2={134} y2={186} stroke="#8E9BAE" strokeWidth={3.4} strokeLinecap="round" />
          <Rect x={126} y={185} width={16} height={4.5} rx={1.8} fill="#2A323D" stroke="#535F70" strokeWidth={0.8} />
        </G>
      );
    case 38:
      return (
        <G>
          <Line x1={218} y1={134} x2={145} y2={122} stroke="#8D99AB" strokeWidth={1.3} strokeDasharray="3 2" />
          <Line x1={142} y1={116} x2={142} y2={128} stroke="#B6F361" strokeOpacity={0.75} strokeWidth={2.5} strokeLinecap="round" />
          <Line x1={203} y1={154} x2={212} y2={159} stroke="#B6F361" strokeOpacity={0.7} strokeWidth={2} strokeLinecap="round" />
        </G>
      );
    case 39:
      return (
        <G>
          <Line x1={190} y1={96} x2={224} y2={84} stroke="#5F6B7D" strokeWidth={3.6} strokeLinecap="round" />
        </G>
      );
    default:
      return null;
  }
};

// All 40 hand-crafted anatomical poses matching exercises[0..39]
const POSES: readonly PoseSpec[] = [
  // 0: Bench press s velkou činkou
  {
    view: 'sideR',
    facing: 1,
    head: pt(68, 134),
    headAngle: -84,
    neck: pt(84, 139),
    chest: pt(112, 137),
    waist: pt(138, 141),
    pelvis: pt(164, 144),
    shL: pt(96, 138),
    shR: pt(102, 144),
    elL: pt(102, 115),
    elR: pt(112, 120),
    wrL: pt(109, 88),
    wrR: pt(116, 94),
    hipL: pt(166, 141),
    hipR: pt(164, 147),
    knL: pt(202, 152),
    knR: pt(208, 158),
    anL: pt(212, 192),
    anR: pt(218, 196),
    ftL: pt(226, 198),
    ftR: pt(233, 202),
  },
  // 1: Tlaky s jednoručkami na šikmé lavici
  {
    view: 'sideR',
    facing: 1,
    head: pt(82, 86),
    headAngle: -32,
    neck: pt(94, 97),
    chest: pt(112, 115),
    waist: pt(126, 132),
    pelvis: pt(138, 147),
    shL: pt(106, 103),
    shR: pt(100, 111),
    elL: pt(118, 81),
    elR: pt(118, 94),
    wrL: pt(122, 54),
    wrR: pt(118, 63),
    hipL: pt(140, 144),
    hipR: pt(137, 150),
    knL: pt(176, 158),
    knR: pt(182, 162),
    anL: pt(184, 194),
    anR: pt(190, 197),
    ftL: pt(198, 200),
    ftR: pt(205, 202),
  },
  // 2: Tlaky na prsa na stroji
  {
    view: 'sideR',
    facing: 1,
    head: pt(112, 72),
    headAngle: 2,
    neck: pt(109, 86),
    chest: pt(117, 110),
    waist: pt(115, 128),
    pelvis: pt(113, 145),
    shL: pt(114, 97),
    shR: pt(107, 102),
    elL: pt(142, 102),
    elR: pt(138, 112),
    wrL: pt(168, 102),
    wrR: pt(166, 109),
    hipL: pt(116, 143),
    hipR: pt(113, 148),
    knL: pt(152, 152),
    knR: pt(156, 156),
    anL: pt(156, 193),
    anR: pt(162, 196),
    ftL: pt(170, 200),
    ftR: pt(176, 202),
  },
  // 3: Rozpažování na protisměrných kladkách
  {
    view: 'front34',
    facing: 1,
    head: pt(160, 50),
    headAngle: 4,
    neck: pt(160, 64),
    chest: pt(160, 82),
    waist: pt(160, 104),
    pelvis: pt(160, 123),
    shL: pt(138, 72),
    shR: pt(182, 72),
    elL: pt(114, 90),
    elR: pt(206, 90),
    wrL: pt(134, 108),
    wrR: pt(186, 108),
    hipL: pt(148, 123),
    hipR: pt(172, 123),
    knL: pt(144, 159),
    knR: pt(174, 158),
    anL: pt(136, 196),
    anR: pt(176, 196),
    ftL: pt(124, 202),
    ftR: pt(188, 202),
  },
  // 4: Kliky na zemi
  {
    view: 'sideR',
    facing: 1,
    head: pt(238, 146),
    headAngle: 76,
    neck: pt(222, 151),
    chest: pt(204, 157),
    waist: pt(178, 163),
    pelvis: pt(153, 169),
    shL: pt(210, 151),
    shR: pt(205, 158),
    elL: pt(198, 174),
    elR: pt(192, 179),
    wrL: pt(214, 196),
    wrR: pt(210, 200),
    hipL: pt(154, 166),
    hipR: pt(152, 170),
    knL: pt(116, 177),
    knR: pt(113, 180),
    anL: pt(80, 187),
    anR: pt(75, 190),
    ftL: pt(74, 197),
    ftR: pt(68, 201),
    prone: true,
  },
  // 5: Kliky na bradlech
  {
    view: 'sideR',
    facing: 1,
    head: pt(174, 62),
    headAngle: 16,
    neck: pt(162, 74),
    chest: pt(152, 90),
    waist: pt(144, 110),
    pelvis: pt(138, 128),
    shL: pt(156, 78),
    shR: pt(149, 83),
    elL: pt(134, 92),
    elR: pt(126, 96),
    wrL: pt(156, 108),
    wrR: pt(148, 114),
    hipL: pt(140, 126),
    hipR: pt(137, 130),
    knL: pt(148, 162),
    knR: pt(144, 166),
    anL: pt(124, 182),
    anR: pt(120, 186),
    ftL: pt(114, 188),
    ftR: pt(110, 192),
  },
  // 6: Barbell Overhead Press
  { view: 'front34', facing: 1, head: pt(160, 62), headAngle: -2, neck: pt(160, 75), chest: pt(160, 92), waist: pt(160, 114), pelvis: pt(160, 132), shL: pt(139, 82), shR: pt(181, 82), elL: pt(128, 56), elR: pt(192, 56), wrL: pt(124, 30), wrR: pt(196, 30), hipL: pt(149, 132), hipR: pt(171, 132), knL: pt(144, 165), knR: pt(176, 165), anL: pt(140, 196), anR: pt(180, 196), ftL: pt(130, 202), ftR: pt(190, 202) },
  // 7: Dumbbell Lateral Raise
  { view: 'front', facing: 1, head: pt(160, 52), headAngle: 0, neck: pt(160, 66), chest: pt(160, 84), waist: pt(160, 106), pelvis: pt(160, 125), shL: pt(138, 74), shR: pt(182, 74), elL: pt(106, 78), elR: pt(214, 78), wrL: pt(76, 80), wrR: pt(244, 80), hipL: pt(149, 125), hipR: pt(171, 125), knL: pt(145, 160), knR: pt(175, 160), anL: pt(142, 196), anR: pt(178, 196), ftL: pt(132, 202), ftR: pt(188, 202) },
  // 8: Cable Face Pull
  { view: 'sideL', facing: -1, head: pt(186, 58), headAngle: 2, neck: pt(188, 72), chest: pt(192, 92), waist: pt(194, 112), pelvis: pt(192, 130), shL: pt(186, 80), shR: pt(194, 83), elL: pt(166, 70), elR: pt(176, 82), wrL: pt(156, 52), wrR: pt(160, 66), hipL: pt(188, 129), hipR: pt(194, 131), knL: pt(172, 162), knR: pt(202, 164), anL: pt(166, 196), anR: pt(212, 196), ftL: pt(152, 202), ftR: pt(198, 202) },
  // 9: Pull-Up
  { view: 'back34', facing: 1, head: pt(160, 46), headAngle: -6, neck: pt(160, 60), chest: pt(160, 78), waist: pt(160, 100), pelvis: pt(160, 118), shL: pt(138, 68), shR: pt(182, 68), elL: pt(116, 58), elR: pt(204, 58), wrL: pt(122, 34), wrR: pt(198, 34), hipL: pt(149, 118), hipR: pt(171, 118), knL: pt(147, 152), knR: pt(173, 152), anL: pt(151, 182), anR: pt(169, 182), ftL: pt(145, 190), ftR: pt(175, 190) },
  // 10: Wide-Grip Lat Pulldown
  { view: 'back34', facing: 1, head: pt(158, 68), headAngle: -4, neck: pt(158, 80), chest: pt(158, 98), waist: pt(158, 118), pelvis: pt(158, 136), shL: pt(136, 86), shR: pt(180, 86), elL: pt(112, 86), elR: pt(204, 86), wrL: pt(106, 61), wrR: pt(210, 61), hipL: pt(146, 136), hipR: pt(170, 136), knL: pt(138, 152), knR: pt(178, 152), anL: pt(136, 194), anR: pt(180, 194), ftL: pt(124, 202), ftR: pt(192, 202) },
  // 11: Bent-Over Barbell Row
  { view: 'sideR', facing: 1, head: pt(186, 96), headAngle: 42, neck: pt(172, 100), chest: pt(154, 106), waist: pt(134, 116), pelvis: pt(116, 126), shL: pt(156, 98), shR: pt(164, 108), elL: pt(142, 92), elR: pt(150, 102), wrL: pt(158, 118), wrR: pt(174, 134), hipL: pt(118, 124), hipR: pt(114, 129), knL: pt(132, 160), knR: pt(128, 163), anL: pt(126, 194), anR: pt(120, 197), ftL: pt(140, 200), ftR: pt(135, 202) },
  // 12: One-Arm Dumbbell Row
  { view: 'sideR', facing: 1, head: pt(196, 100), headAngle: 24, neck: pt(180, 104), chest: pt(162, 108), waist: pt(136, 112), pelvis: pt(112, 114), shL: pt(164, 104), shR: pt(156, 112), elL: pt(174, 126), elR: pt(138, 100), wrL: pt(184, 147), wrR: pt(146, 128), hipL: pt(114, 112), hipR: pt(110, 117), knL: pt(112, 147), knR: pt(124, 158), anL: pt(84, 146), anR: pt(118, 196), ftL: pt(76, 150), ftR: pt(134, 202) },
  // 13: Seated Cable Row
  { view: 'sideR', facing: 1, head: pt(92, 70), headAngle: 2, neck: pt(90, 86), chest: pt(90, 104), waist: pt(92, 126), pelvis: pt(94, 146), shL: pt(94, 94), shR: pt(88, 98), elL: pt(76, 118), elR: pt(72, 122), wrL: pt(106, 119), wrR: pt(106, 124), hipL: pt(98, 144), hipR: pt(94, 148), knL: pt(144, 144), knR: pt(142, 149), anL: pt(188, 144), anR: pt(186, 149), ftL: pt(196, 134), ftR: pt(194, 140) },
  // 14: Seated Machine Row
  { view: 'sideR', facing: 1, head: pt(132, 68), headAngle: 12, neck: pt(126, 82), chest: pt(120, 98), waist: pt(110, 116), pelvis: pt(102, 135), shL: pt(122, 88), shR: pt(115, 94), elL: pt(92, 102), elR: pt(88, 108), wrL: pt(122, 106), wrR: pt(120, 113), hipL: pt(106, 134), hipR: pt(102, 138), knL: pt(136, 152), knR: pt(132, 156), anL: pt(132, 193), anR: pt(126, 196), ftL: pt(146, 200), ftR: pt(140, 202) },
  // 15: Dumbbell Shrug
  { view: 'back34', facing: 1, head: pt(160, 50), headAngle: 0, neck: pt(160, 64), chest: pt(160, 82), waist: pt(160, 104), pelvis: pt(160, 124), shL: pt(136, 69), shR: pt(184, 69), elL: pt(131, 98), elR: pt(189, 98), wrL: pt(129, 128), wrR: pt(191, 128), hipL: pt(149, 124), hipR: pt(171, 124), knL: pt(146, 160), knR: pt(174, 160), anL: pt(144, 196), anR: pt(176, 196), ftL: pt(134, 202), ftR: pt(186, 202) },
  // 16: Back Extension
  { view: 'sideR', facing: 1, head: pt(226, 118), headAngle: 64, neck: pt(212, 120), chest: pt(196, 122), waist: pt(174, 124), pelvis: pt(152, 126), shL: pt(196, 118), shR: pt(192, 124), elL: pt(194, 138), elR: pt(188, 142), wrL: pt(208, 128), wrR: pt(204, 132), hipL: pt(154, 124), hipR: pt(150, 128), knL: pt(128, 152), knR: pt(124, 156), anL: pt(102, 182), anR: pt(98, 186), ftL: pt(92, 192), ftR: pt(88, 196), prone: true },
  // 17: EZ-Bar Curl
  { view: 'front34', facing: 1, head: pt(166, 48), headAngle: 0, neck: pt(166, 62), chest: pt(166, 80), waist: pt(166, 102), pelvis: pt(166, 122), shL: pt(144, 70), shR: pt(188, 70), elL: pt(140, 98), elR: pt(192, 98), wrL: pt(143, 76), wrR: pt(181, 76), hipL: pt(155, 122), hipR: pt(177, 122), knL: pt(151, 159), knR: pt(181, 159), anL: pt(147, 196), anR: pt(185, 196), ftL: pt(137, 202), ftR: pt(195, 202) },
  // 18: Dumbbell Hammer Curl
  { view: 'front34', facing: 1, head: pt(160, 48), headAngle: 0, neck: pt(160, 62), chest: pt(160, 80), waist: pt(160, 102), pelvis: pt(160, 122), shL: pt(138, 70), shR: pt(182, 70), elL: pt(134, 98), elR: pt(186, 98), wrL: pt(132, 74), wrR: pt(188, 76), hipL: pt(149, 122), hipR: pt(171, 122), knL: pt(145, 159), knR: pt(175, 159), anL: pt(142, 196), anR: pt(178, 196), ftL: pt(132, 202), ftR: pt(188, 202) },
  // 19: Rope Triceps Pushdown
  { view: 'sideR', facing: 1, head: pt(136, 56), headAngle: 14, neck: pt(130, 70), chest: pt(124, 88), waist: pt(118, 108), pelvis: pt(112, 126), shL: pt(128, 78), shR: pt(120, 84), elL: pt(136, 106), elR: pt(128, 110), wrL: pt(164, 128), wrR: pt(156, 134), hipL: pt(114, 124), hipR: pt(110, 128), knL: pt(126, 160), knR: pt(116, 162), anL: pt(122, 195), anR: pt(106, 196), ftL: pt(136, 200), ftR: pt(120, 202) },
  // 20: EZ-Bar Skull Crusher
  { view: 'sideR', facing: 1, head: pt(72, 136), headAngle: -84, neck: pt(88, 141), chest: pt(116, 139), waist: pt(142, 143), pelvis: pt(168, 146), shL: pt(100, 140), shR: pt(106, 146), elL: pt(92, 114), elR: pt(100, 118), wrL: pt(64, 112), wrR: pt(76, 121), hipL: pt(170, 143), hipR: pt(168, 149), knL: pt(206, 154), knR: pt(212, 160), anL: pt(214, 193), anR: pt(220, 196), ftL: pt(228, 199), ftR: pt(235, 202) },
  // 21: Barbell Back Squat
  { view: 'sideR', facing: 1, head: pt(184, 70), headAngle: 18, neck: pt(170, 82), chest: pt(158, 98), waist: pt(144, 118), pelvis: pt(130, 138), shL: pt(162, 86), shR: pt(164, 94), elL: pt(146, 104), elR: pt(148, 112), wrL: pt(154, 79), wrR: pt(174, 95), hipL: pt(132, 136), hipR: pt(128, 140), knL: pt(182, 148), knR: pt(178, 152), anL: pt(164, 194), anR: pt(158, 196), ftL: pt(178, 200), ftR: pt(172, 202) },
  // 22: Barbell Deadlift
  { view: 'sideR', facing: 1, head: pt(194, 82), headAngle: 32, neck: pt(180, 90), chest: pt(164, 100), waist: pt(142, 114), pelvis: pt(122, 128), shL: pt(178, 95), shR: pt(168, 101), elL: pt(180, 122), elR: pt(168, 132), wrL: pt(182, 150), wrR: pt(168, 163), hipL: pt(124, 126), hipR: pt(120, 130), knL: pt(162, 152), knR: pt(154, 158), anL: pt(160, 194), anR: pt(150, 196), ftL: pt(174, 200), ftR: pt(164, 202) },
  // 23: Dumbbell Romanian Deadlift
  { view: 'sideR', facing: 1, head: pt(204, 96), headAngle: 46, neck: pt(190, 102), chest: pt(170, 108), waist: pt(146, 114), pelvis: pt(124, 118), shL: pt(176, 104), shR: pt(168, 110), elL: pt(174, 130), elR: pt(166, 135), wrL: pt(172, 155), wrR: pt(164, 159), hipL: pt(126, 116), hipR: pt(122, 120), knL: pt(148, 156), knR: pt(144, 160), anL: pt(150, 194), anR: pt(146, 196), ftL: pt(164, 200), ftR: pt(160, 202) },
  // 24: Leg Press
  { view: 'sideR', facing: 1, head: pt(76, 94), headAngle: -32, neck: pt(82, 108), chest: pt(92, 124), waist: pt(106, 144), pelvis: pt(122, 162), shL: pt(96, 116), shR: pt(88, 124), elL: pt(108, 142), elR: pt(102, 150), wrL: pt(124, 158), wrR: pt(120, 166), hipL: pt(124, 158), hipR: pt(120, 164), knL: pt(162, 124), knR: pt(166, 130), anL: pt(198, 94), anR: pt(204, 102), ftL: pt(192, 82), ftR: pt(198, 90) },
  // 25: Dumbbell Lunge
  { view: 'sideR', facing: 1, head: pt(154, 62), headAngle: 2, neck: pt(153, 76), chest: pt(152, 96), waist: pt(150, 118), pelvis: pt(148, 138), shL: pt(156, 86), shR: pt(148, 90), elL: pt(158, 116), elR: pt(148, 120), wrL: pt(160, 144), wrR: pt(148, 148), hipL: pt(150, 136), hipR: pt(148, 140), knL: pt(124, 180), knR: pt(194, 152), anL: pt(92, 190), anR: pt(194, 196), ftL: pt(96, 200), ftR: pt(208, 202) },
  // 26: Dumbbell Bulgarian Split Squat
  { view: 'sideR', facing: 1, head: pt(168, 60), headAngle: 4, neck: pt(164, 74), chest: pt(160, 94), waist: pt(154, 116), pelvis: pt(148, 136), shL: pt(164, 84), shR: pt(156, 88), elL: pt(166, 114), elR: pt(156, 118), wrL: pt(168, 142), wrR: pt(156, 146), hipL: pt(150, 134), hipR: pt(148, 138), knL: pt(130, 174), knR: pt(196, 148), anL: pt(98, 152), anR: pt(196, 196), ftL: pt(88, 156), ftR: pt(210, 202) },
  // 27: Leg Extension
  { view: 'sideR', facing: 1, head: pt(124, 62), headAngle: 2, neck: pt(120, 76), chest: pt(120, 98), waist: pt(120, 118), pelvis: pt(120, 135), shL: pt(124, 86), shR: pt(116, 92), elL: pt(132, 114), elR: pt(126, 118), wrL: pt(142, 138), wrR: pt(136, 142), hipL: pt(124, 133), hipR: pt(120, 137), knL: pt(160, 138), knR: pt(158, 142), anL: pt(204, 138), anR: pt(202, 142), ftL: pt(208, 126), ftR: pt(206, 130) },
  // 28: Lying Leg Curl
  { view: 'sideR', facing: 1, head: pt(222, 134), headAngle: 78, neck: pt(208, 138), chest: pt(186, 138), waist: pt(164, 140), pelvis: pt(142, 140), shL: pt(196, 136), shR: pt(192, 142), elL: pt(206, 154), elR: pt(202, 158), wrL: pt(216, 166), wrR: pt(214, 170), hipL: pt(144, 138), hipR: pt(140, 142), knL: pt(104, 138), knR: pt(102, 142), anL: pt(120, 108), anR: pt(118, 112), ftL: pt(112, 100), ftR: pt(110, 104), prone: true },
  // 29: Barbell Hip Thrust
  { view: 'sideR', facing: 1, head: pt(94, 126), headAngle: -48, neck: pt(106, 132), chest: pt(124, 134), waist: pt(144, 136), pelvis: pt(164, 138), shL: pt(116, 132), shR: pt(118, 138), elL: pt(140, 132), elR: pt(138, 142), wrL: pt(168, 126), wrR: pt(156, 139), hipL: pt(166, 134), hipR: pt(162, 140), knL: pt(208, 142), knR: pt(204, 146), anL: pt(212, 194), anR: pt(208, 196), ftL: pt(226, 200), ftR: pt(222, 202) },
  // 30: Standing Machine Calf Raise
  { view: 'sideL', facing: -1, head: pt(154, 46), headAngle: 0, neck: pt(156, 62), chest: pt(158, 78), waist: pt(159, 96), pelvis: pt(160, 114), shL: pt(155, 68), shR: pt(161, 70), elL: pt(146, 90), elR: pt(152, 92), wrL: pt(138, 70), wrR: pt(142, 74), hipL: pt(158, 114), hipR: pt(162, 116), knL: pt(160, 146), knR: pt(164, 148), anL: pt(164, 182), anR: pt(168, 184), ftL: pt(148, 190), ftR: pt(152, 190) },
  // 31: Seated Hip Adduction
  { view: 'front', facing: 1, head: pt(160, 56), headAngle: 0, neck: pt(160, 69), chest: pt(160, 86), waist: pt(160, 106), pelvis: pt(160, 124), shL: pt(138, 78), shR: pt(182, 78), elL: pt(130, 104), elR: pt(190, 104), wrL: pt(133, 124), wrR: pt(187, 124), hipL: pt(149, 124), hipR: pt(171, 124), knL: pt(151, 146), knR: pt(169, 146), anL: pt(138, 186), anR: pt(182, 186), ftL: pt(132, 192), ftR: pt(188, 192) },
  // 32: Kneeling Cable Crunch
  { view: 'sideL', facing: -1, head: pt(126, 106), headAngle: -48, neck: pt(138, 108), chest: pt(154, 118), waist: pt(172, 130), pelvis: pt(186, 146), shL: pt(148, 118), shR: pt(154, 124), elL: pt(130, 122), elR: pt(136, 128), wrL: pt(126, 98), wrR: pt(132, 102), hipL: pt(184, 144), hipR: pt(188, 148), knL: pt(174, 194), knR: pt(178, 196), anL: pt(214, 194), anR: pt(218, 196), ftL: pt(222, 198), ftR: pt(226, 200) },
  // 33: Forearm Plank
  { view: 'sideR', facing: 1, head: pt(236, 156), headAngle: 78, neck: pt(220, 159), chest: pt(204, 163), waist: pt(178, 169), pelvis: pt(152, 174), shL: pt(208, 158), shR: pt(204, 165), elL: pt(208, 193), elR: pt(204, 196), wrL: pt(234, 194), wrR: pt(230, 197), hipL: pt(154, 172), hipR: pt(152, 176), knL: pt(116, 180), knR: pt(114, 183), anL: pt(80, 189), anR: pt(76, 191), ftL: pt(74, 197), ftR: pt(70, 200), prone: true },
  // 34: Side Plank
  { view: 'sidePlank', facing: 1, head: pt(240, 134), headAngle: 72, neck: pt(224, 139), chest: pt(204, 145), waist: pt(178, 153), pelvis: pt(152, 160), shL: pt(200, 131), shR: pt(208, 157), elL: pt(198, 104), elR: pt(208, 194), wrL: pt(196, 78), wrR: pt(232, 197), hipL: pt(149, 151), hipR: pt(155, 169), knL: pt(113, 164), knR: pt(117, 179), anL: pt(78, 178), anR: pt(82, 192), ftL: pt(72, 170), ftR: pt(76, 185) },
  // 35: Dead Hang
  { view: 'back34', facing: 1, head: pt(160, 66), headAngle: 0, neck: pt(160, 78), chest: pt(160, 96), waist: pt(160, 118), pelvis: pt(160, 136), shL: pt(138, 82), shR: pt(182, 82), elL: pt(134, 54), elR: pt(186, 54), wrL: pt(132, 24), wrR: pt(188, 24), hipL: pt(149, 136), hipR: pt(171, 136), knL: pt(148, 166), knR: pt(172, 166), anL: pt(148, 194), anR: pt(172, 194), ftL: pt(142, 200), ftR: pt(178, 200) },
  // 36: Treadmill Run
  { view: 'sideR', facing: 1, head: pt(162, 50), headAngle: 6, neck: pt(158, 64), chest: pt(152, 82), waist: pt(146, 102), pelvis: pt(140, 120), shL: pt(156, 72), shR: pt(148, 76), elL: pt(172, 92), elR: pt(128, 96), wrL: pt(186, 78), wrR: pt(146, 114), hipL: pt(142, 118), hipR: pt(138, 122), knL: pt(174, 138), knR: pt(120, 152), anL: pt(164, 174), anR: pt(94, 180), ftL: pt(178, 182), ftR: pt(104, 188) },
  // 37: Stationary Bike
  { view: 'sideR', facing: 1, head: pt(168, 62), headAngle: 26, neck: pt(158, 72), chest: pt(146, 86), waist: pt(134, 102), pelvis: pt(124, 118), shL: pt(152, 78), shR: pt(144, 84), elL: pt(174, 86), elR: pt(168, 92), wrL: pt(196, 88), wrR: pt(192, 92), hipL: pt(126, 116), hipR: pt(122, 120), knL: pt(158, 124), knR: pt(144, 150), anL: pt(158, 145), anR: pt(128, 180), ftL: pt(170, 147), ftR: pt(142, 184) },
  // 38: Rowing Machine
  { view: 'sideR', facing: 1, head: pt(110, 78), headAngle: -6, neck: pt(112, 94), chest: pt(116, 114), waist: pt(120, 134), pelvis: pt(125, 152), shL: pt(120, 102), shR: pt(114, 108), elL: pt(102, 124), elR: pt(98, 128), wrL: pt(142, 119), wrR: pt(142, 124), hipL: pt(128, 150), hipR: pt(124, 154), knL: pt(166, 148), knR: pt(164, 152), anL: pt(200, 156), anR: pt(198, 160), ftL: pt(210, 144), ftR: pt(208, 148) },
  // 39: Incline Treadmill Walk
  { view: 'sideR', facing: 1, head: pt(154, 38), headAngle: 6, neck: pt(150, 52), chest: pt(146, 70), waist: pt(143, 86), pelvis: pt(140, 102), shL: pt(149, 60), shR: pt(142, 64), elL: pt(136, 82), elR: pt(154, 86), wrL: pt(126, 102), wrR: pt(168, 94), hipL: pt(142, 100), hipR: pt(138, 104), knL: pt(160, 128), knR: pt(126, 136), anL: pt(158, 159), anR: pt(108, 170), ftL: pt(172, 156), ftR: pt(122, 167) },
];

const renderPoseBody = (pose: PoseSpec, exercise: Exercise): React.ReactElement => {
  const { view } = pose;
  if (view === 'sideR' || view === 'sideL') {
    const sign: 1 | -1 = pose.facing;
    const farArm = (
      <G key="far-arm">
        {renderUpperArm('armL', pose.shL, pose.elL, exercise, true, sign)}
        {renderForearm('faL', pose.elL, pose.wrL, exercise, true, sign)}
      </G>
    );
    const farLeg = (
      <G key="far-leg">
        {renderShin('shL', pose.knL, pose.anL, pose.ftL, exercise, true, sign)}
        {renderThigh('thL', pose.hipL, pose.knL, exercise, true, sign)}
        {renderShortsThighCuff(pose.hipL, pose.knL, sign, true)}
      </G>
    );
    const torso = <G key="torso">{renderSideTorso(pose, exercise)}</G>;
    const head = <G key="head">{renderHead(pose.head, pose.neck, pose.headAngle, view, pose.facing)}</G>;
    const nearLeg = (
      <G key="near-leg">
        {renderShin('shR', pose.knR, pose.anR, pose.ftR, exercise, false, sign)}
        {renderThigh('thR', pose.hipR, pose.knR, exercise, false, sign)}
        {renderShortsThighCuff(pose.hipR, pose.knR, sign, false)}
      </G>
    );
    const nearArm = (
      <G key="near-arm">
        {renderUpperArm('armR', pose.shR, pose.elR, exercise, false, sign)}
        {renderForearm('faR', pose.elR, pose.wrR, exercise, false, sign)}
      </G>
    );

    return (
      <G>
        {farArm}
        {pose.legsOverTorso ? torso : farLeg}
        {pose.legsOverTorso ? farLeg : torso}
        {pose.headOverArms ? null : head}
        {pose.nearLegOverArm ? nearArm : nearLeg}
        {pose.nearLegOverArm ? nearLeg : nearArm}
        {pose.headOverArms ? head : null}
      </G>
    );
  }

  if (view === 'sidePlank') {
    const bottomArm = (
      <G key="sp-armR">
        {renderUpperArm('armR', pose.shR, pose.elR, exercise, true, -1)}
        {renderForearm('faR', pose.elR, pose.wrR, exercise, true, -1)}
      </G>
    );
    const legs = (
      <G key="sp-legs">
        {renderShin('shR', pose.knR, pose.anR, pose.ftR, exercise, true, -1)}
        {renderThigh('thR', pose.hipR, pose.knR, exercise, true, -1)}
        {renderShortsThighCuff(pose.hipR, pose.knR, -1, true)}
        {renderShin('shL', pose.knL, pose.anL, pose.ftL, exercise, false, -1)}
        {renderThigh('thL', pose.hipL, pose.knL, exercise, false, -1)}
        {renderShortsThighCuff(pose.hipL, pose.knL, -1, false)}
      </G>
    );
    const torso = <G key="sp-torso">{renderFrontTorso(pose, exercise)}</G>;
    const head = <G key="sp-head">{renderHead(pose.head, pose.neck, pose.headAngle, view, pose.facing)}</G>;
    const topArm = (
      <G key="sp-armL">
        {renderUpperArm('armL', pose.shL, pose.elL, exercise, false, 1)}
        {renderForearm('faL', pose.elL, pose.wrL, exercise, false, 1)}
      </G>
    );
    return (
      <G>
        {bottomArm}
        {legs}
        {torso}
        {head}
        {topArm}
      </G>
    );
  }

  const isBack = view === 'back34';
  const legs = (
    <G key="bi-legs">
      {renderShin('shL', pose.knL, pose.anL, pose.ftL, exercise, false, isBack ? -1 : 1)}
      {renderShin('shR', pose.knR, pose.anR, pose.ftR, exercise, false, isBack ? 1 : -1)}
      {renderThigh('thL', pose.hipL, pose.knL, exercise, false, isBack ? -1 : 1, !isBack, -1)}
      {renderThigh('thR', pose.hipR, pose.knR, exercise, false, isBack ? 1 : -1, !isBack, 1)}
      {renderShortsThighCuff(pose.hipL, pose.knL, isBack ? -1 : 1, false)}
      {renderShortsThighCuff(pose.hipR, pose.knR, isBack ? 1 : -1, false)}
    </G>
  );
  const torso = (
    <G key="bi-torso">
      {isBack ? renderBackTorso(pose, exercise) : renderFrontTorso(pose, exercise)}
    </G>
  );
  const head = <G key="bi-head">{renderHead(pose.head, pose.neck, pose.headAngle, view, pose.facing)}</G>;
  const arms = (
    <G key="bi-arms">
      {renderUpperArm('armL', pose.shL, pose.elL, exercise, false, 1)}
      {renderForearm('faL', pose.elL, pose.wrL, exercise, false, 1)}
      {renderUpperArm('armR', pose.shR, pose.elR, exercise, false, -1)}
      {renderForearm('faR', pose.elR, pose.wrR, exercise, false, -1)}
    </G>
  );

  if (isBack) {
    return (
      <G>
        {legs}
        {arms}
        {torso}
        {head}
      </G>
    );
  }

  return (
    <G>
      {pose.legsOverTorso ? torso : legs}
      {pose.legsOverTorso ? legs : torso}
      {pose.headOverArms ? null : head}
      {arms}
      {pose.headOverArms ? head : null}
    </G>
  );
};

export default function Pose({
  exercise,
  height,
}: {
  exercise: Exercise;
  height: number;
}): React.ReactElement {
  const rawIndex = exercises.indexOf(exercise);
  const idx = rawIndex >= 0 ? rawIndex : Math.max(0, exercises.findIndex((e) => e.name === exercise.name));
  const pose = POSES[idx] ?? POSES[0];
  // Frame the athlete rather than the footprint of the machine.
  const joints = Object.values(pose).filter((p):p is Pt=>typeof p==='object' && p!==null && 'x' in p);
  const xs = joints.map(p=>p.x), ys=joints.map(p=>p.y);
  const left=Math.min(...xs)-17, top=Math.min(...ys)-18;
  const frame=[left,top,Math.max(...xs)+17-left,Math.max(...ys)+12-top].join(' ');

  return (
    <View style={{ width: '100%', height, backgroundColor: '#14161A', borderRadius: 12, overflow: 'hidden' }}>
      <Svg width="100%" height={height} viewBox={frame}>
        <Defs>
          <LinearGradient id="silver" x1="0%" y1="0%" x2="100%" y2="100%">
            <Stop offset="0%" stopColor="#E6ECF5" />
            <Stop offset="44%" stopColor="#A6B2C3" />
            <Stop offset="100%" stopColor="#5D6879" />
          </LinearGradient>
          <LinearGradient id="silverDeep" x1="0%" y1="0%" x2="100%" y2="100%">
            <Stop offset="0%" stopColor="#B0BCCB" />
            <Stop offset="50%" stopColor="#778395" />
            <Stop offset="100%" stopColor="#434C5A" />
          </LinearGradient>
          <RadialGradient id="headGrad" cx="38%" cy="32%" r="70%">
            <Stop offset="0%" stopColor="#ECF1F8" />
            <Stop offset="56%" stopColor="#A5B2C4" />
            <Stop offset="100%" stopColor="#586374" />
          </RadialGradient>
          <LinearGradient id="primary" x1="0%" y1="0%" x2="100%" y2="100%">
            <Stop offset="0%" stopColor="#FF3B30" />
            <Stop offset="46%" stopColor="#E51C1C" />
            <Stop offset="100%" stopColor="#7F0A0F" />
          </LinearGradient>
          <LinearGradient id="primaryDeep" x1="0%" y1="0%" x2="100%" y2="100%">
            <Stop offset="0%" stopColor="#F02D24" />
            <Stop offset="50%" stopColor="#B91316" />
            <Stop offset="100%" stopColor="#65070B" />
          </LinearGradient>
          <LinearGradient id="secondary" x1="0%" y1="0%" x2="100%" y2="100%">
            <Stop offset="0%" stopColor="#FF9E7A" />
            <Stop offset="50%" stopColor="#DC5C47" />
            <Stop offset="100%" stopColor="#7D2A20" />
          </LinearGradient>
          <LinearGradient id="secondaryDeep" x1="0%" y1="0%" x2="100%" y2="100%">
            <Stop offset="0%" stopColor="#EB7F5E" />
            <Stop offset="52%" stopColor="#B84333" />
            <Stop offset="100%" stopColor="#631F18" />
          </LinearGradient>
          <LinearGradient id="shortsGrad" x1="0%" y1="0%" x2="100%" y2="100%">
            <Stop offset="0%" stopColor="#2A323E" />
            <Stop offset="55%" stopColor="#181E26" />
            <Stop offset="100%" stopColor="#0D1116" />
          </LinearGradient>
          <LinearGradient id="metalDark" x1="0%" y1="0%" x2="100%" y2="100%">
            <Stop offset="0%" stopColor="#485364" />
            <Stop offset="55%" stopColor="#2A323E" />
            <Stop offset="100%" stopColor="#1A2028" />
          </LinearGradient>
          <LinearGradient id="metalLight" x1="0%" y1="0%" x2="100%" y2="100%">
            <Stop offset="0%" stopColor="#E0E7F0" />
            <Stop offset="50%" stopColor="#94A2B5" />
            <Stop offset="100%" stopColor="#5C6879" />
          </LinearGradient>
          <LinearGradient id="plateGrad" x1="0%" y1="0%" x2="100%" y2="100%">
            <Stop offset="0%" stopColor="#566375" />
            <Stop offset="55%" stopColor="#333C4A" />
            <Stop offset="100%" stopColor="#1D232C" />
          </LinearGradient>
          <LinearGradient id="padGrad" x1="0%" y1="0%" x2="0%" y2="100%">
            <Stop offset="0%" stopColor="#2F3845" />
            <Stop offset="55%" stopColor="#1F252E" />
            <Stop offset="100%" stopColor="#12161C" />
          </LinearGradient>
        </Defs>
        <Line x1={20} y1={202} x2={300} y2={202} stroke="#1F2630" strokeWidth={1} />
        {renderEquipBack(idx, pose)}
        {renderPoseBody(pose, exercise)}
        {idx === 29 && <Ellipse cx={162} cy={147} rx={11} ry={7} fill="url(#primary)" stroke="#660E19"/>}
        {idx === 31 && <G fill="url(#primary)" stroke="#660E19">
          <Path d="M149 131 Q159 130 155 145 Q150 144 149 131Z"/>
          <Path d="M171 131 Q161 130 165 145 Q170 144 171 131Z"/>
        </G>}
        {renderEquipFront(idx, pose)}
      </Svg>
    </View>
  );
}

