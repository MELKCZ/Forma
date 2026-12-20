import React, { useId, useMemo } from 'react';
import { StyleSheet, View } from 'react-native';
import Svg, {
  Defs,
  Ellipse,
  G,
  LinearGradient,
  Path,
  RadialGradient,
  Stop,
} from 'react-native-svg';

export type MuscleId =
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

export interface MuscleMapProps {
  atlas?: boolean;
  primary: string[];
  secondary: string[];
  recoveryStates?: Partial<Record<string, 'fresh' | 'recovering' | 'fatigued'>>;
  height?: number;
  onSelect?: (id: string) => void;
}

type MuscleState = 'default' | 'primary' | 'secondary' | 'fresh' | 'recovering' | 'fatigued';

interface RawMusclePiece {
  readonly id: MuscleId;
  readonly d: string;
  readonly fibers: readonly string[];
}

interface CompiledMusclePiece {
  readonly key: string;
  readonly id: MuscleId;
  readonly d: string;
  readonly fibers: readonly string[];
}

type SymmetricSegment =
  | { readonly type: 'L'; readonly x: number; readonly y: number }
  | {
      readonly type: 'C';
      readonly x1: number;
      readonly y1: number;
      readonly x2: number;
      readonly y2: number;
      readonly x: number;
      readonly y: number;
    };

const VIEWBOX_WIDTH = 400;
const VIEWBOX_HEIGHT = 442;
const FRONT_CX = 100;
const REAR_CX = 300;

const MUSCLE_IDS: readonly MuscleId[] = [
  'chest',
  'delts',
  'biceps',
  'triceps',
  'forearms',
  'abs',
  'obliques',
  'traps',
  'lats',
  'upperBack',
  'lowerBack',
  'glutes',
  'quads',
  'hamstrings',
  'calves',
  'adductors',
];

const roundCoord = (value: number): string => {
  const rounded = Math.round(value * 100) / 100;
  return String(rounded);
};

const transformLocalPath = (d: string, cx: number, mirror: boolean): string => {
  const tokens = d.match(/[MLCQZ]|-?\d*\.?\d+/g);
  if (!tokens) {
    return d;
  }
  const out: string[] = [];
  let index = 0;

  while (index < tokens.length) {
    const token = tokens[index];
    if (token === undefined) {
      index += 1;
      continue;
    }

    if (token === 'Z') {
      out.push('Z');
      index += 1;
      continue;
    }

    if (token === 'M' || token === 'L' || token === 'Q' || token === 'C') {
      out.push(token);
      index += 1;
      const pairCount = token === 'C' ? 3 : token === 'Q' ? 2 : 1;
      for (let p = 0; p < pairCount; p += 1) {
        const rawX = tokens[index];
        const rawY = tokens[index + 1];
        if (rawX !== undefined && rawY !== undefined) {
          const x = parseFloat(rawX);
          const y = parseFloat(rawY);
          const tx = mirror ? cx - x : cx + x;
          out.push(roundCoord(tx), roundCoord(y));
        }
        index += 2;
      }
      continue;
    }

    const rawY = tokens[index + 1];
    if (rawY !== undefined) {
      const x = parseFloat(token);
      const y = parseFloat(rawY);
      const tx = mirror ? cx - x : cx + x;
      out.push(roundCoord(tx), roundCoord(y));
      index += 2;
    } else {
      index += 1;
    }
  }

  return out.join(' ');
};

const buildSymmetricClosedPath = (
  startY: number,
  segments: readonly SymmetricSegment[],
  cx: number,
): string => {
  const parts: string[] = [`M ${roundCoord(cx)} ${roundCoord(startY)}`];
  const starts: Array<{ x: number; y: number }> = [];
  let curX = 0;
  let curY = startY;

  for (let i = 0; i < segments.length; i += 1) {
    const seg = segments[i];
    if (!seg) {
      continue;
    }
    starts.push({ x: curX, y: curY });
    if (seg.type === 'L') {
      parts.push(`L ${roundCoord(cx + seg.x)} ${roundCoord(seg.y)}`);
      curX = seg.x;
      curY = seg.y;
    } else {
      parts.push(
        `C ${roundCoord(cx + seg.x1)} ${roundCoord(seg.y1)} ${roundCoord(cx + seg.x2)} ${roundCoord(seg.y2)} ${roundCoord(cx + seg.x)} ${roundCoord(seg.y)}`,
      );
      curX = seg.x;
      curY = seg.y;
    }
  }

  for (let i = segments.length - 1; i >= 0; i -= 1) {
    const seg = segments[i];
    const prev = starts[i];
    if (!seg || !prev) {
      continue;
    }
    if (seg.type === 'L') {
      parts.push(`L ${roundCoord(cx - prev.x)} ${roundCoord(prev.y)}`);
    } else {
      parts.push(
        `C ${roundCoord(cx - seg.x2)} ${roundCoord(seg.y2)} ${roundCoord(cx - seg.x1)} ${roundCoord(seg.y1)} ${roundCoord(cx - prev.x)} ${roundCoord(prev.y)}`,
      );
    }
  }

  parts.push('Z');
  return parts.join(' ');
};

const UPPER_BODY_SILHOUETTE_SEGMENTS: readonly SymmetricSegment[] = [
  { type: 'C', x1: 10.5, y1: 14, x2: 16.5, y2: 21, x: 16.5, y: 33.5 },
  { type: 'C', x1: 18.6, y1: 35, x2: 18.6, y2: 43.5, x: 16, y: 45.5 },
  { type: 'C', x1: 15, y1: 51, x2: 12.5, y2: 55.5, x: 10.5, y: 58 },
  { type: 'C', x1: 10.2, y1: 65, x2: 11.4, y2: 72, x: 15.2, y: 76.5 },
  { type: 'C', x1: 24, y1: 80.5, x2: 36, y2: 84, x: 46.5, y: 86.5 },
  { type: 'C', x1: 56.5, y1: 89.5, x2: 62, y2: 96.5, x: 62.5, y: 108 },
  { type: 'C', x1: 62.8, y1: 118, x2: 63.5, y2: 125, x: 65, y: 133 },
  { type: 'C', x1: 68, y1: 144, x2: 69, y2: 157, x: 70.5, y: 168 },
  { type: 'C', x1: 75.5, y1: 176, x2: 78.5, y2: 186, x: 78.5, y: 197 },
  { type: 'C', x1: 79.5, y1: 206, x2: 80.5, y2: 214, x: 81.5, y: 221 },
  { type: 'C', x1: 85, y1: 229, x2: 87, y2: 238, x: 85.5, y: 248 },
  { type: 'C', x1: 84, y1: 255.5, x2: 79.5, y2: 258.5, x: 75.5, y: 256.5 },
  { type: 'C', x1: 72.5, y1: 253, x2: 71, y2: 246, x: 69.5, y: 241.5 },
  { type: 'C', x1: 67.5, y1: 237, x2: 68, y2: 229, x: 69.5, y: 222 },
  { type: 'C', x1: 65, y1: 209, x2: 60.5, y2: 196, x: 57.5, y: 185 },
  { type: 'C', x1: 55, y1: 175, x2: 53.5, y2: 166, x: 50, y: 156 },
  { type: 'C', x1: 46.5, y1: 144, x2: 43.5, y2: 130, x: 41.2, y: 117 },
  { type: 'C', x1: 44, y1: 128, x2: 43.2, y2: 145, x: 38.5, y: 160 },
  { type: 'C', x1: 34.5, y1: 171, x2: 32.5, y2: 180, x: 34, y: 189 },
  { type: 'C', x1: 36.5, y1: 199, x2: 40.5, y2: 210, x: 41.5, y: 224 },
  { type: 'C', x1: 43.5, y1: 242, x2: 43, y2: 265, x: 39.5, y: 289 },
  { type: 'C', x1: 37.5, y1: 303, x2: 34.8, y2: 314, x: 33.8, y: 325 },
  { type: 'C', x1: 35.5, y1: 338, x2: 36.8, y2: 353, x: 35.2, y: 369 },
  { type: 'C', x1: 33.5, y1: 383, x2: 31, y2: 396, x: 29.5, y: 407 },
];

const FRONT_LOWER_FOOT_SEGMENTS: readonly SymmetricSegment[] = [
  { type: 'C', x1: 33.5, y1: 413, x2: 37.8, y2: 419.5, x: 36.5, y: 424.5 },
  { type: 'C', x1: 33, y1: 428.5, x2: 23.5, y2: 428.5, x: 18.5, y: 425 },
  { type: 'C', x1: 17, y1: 421, x2: 18.2, y2: 414, x: 19, y: 407 },
  { type: 'C', x1: 17.5, y1: 394, x2: 14.2, y2: 378, x: 12.6, y: 362 },
  { type: 'C', x1: 12.2, y1: 348, x2: 13.8, y2: 336, x: 14.8, y: 325 },
  { type: 'C', x1: 13.5, y1: 312, x2: 11.2, y2: 294, x: 8.5, y: 275 },
  { type: 'C', x1: 6, y1: 256, x2: 4, y2: 239, x: 2.2, y: 228 },
  { type: 'L', x: 0, y: 228 },
];

const REAR_LOWER_FOOT_SEGMENTS: readonly SymmetricSegment[] = [
  { type: 'C', x1: 31.8, y1: 413.5, x2: 35, y2: 419.5, x: 33.8, y: 424 },
  { type: 'C', x1: 30.5, y1: 427.5, x2: 22.5, y2: 428, x: 19, y: 424.5 },
  { type: 'C', x1: 17.8, y1: 420.5, x2: 18.4, y2: 414, x: 19, y: 407 },
  { type: 'C', x1: 17.5, y1: 394, x2: 14.2, y2: 378, x: 12.6, y: 362 },
  { type: 'C', x1: 12.2, y1: 348, x2: 13.8, y2: 336, x: 14.8, y: 325 },
  { type: 'C', x1: 13.5, y1: 312, x2: 11.2, y2: 294, x: 8.5, y: 275 },
  { type: 'C', x1: 6, y1: 256, x2: 4, y2: 239, x: 2.2, y: 231 },
  { type: 'L', x: 0, y: 231 },
];

const FRONT_HEAD_SEGMENTS: readonly SymmetricSegment[] = [
  { type: 'C', x1: 10.5, y1: 14, x2: 16.4, y2: 21, x: 16.4, y: 33.5 },
  { type: 'C', x1: 16.2, y1: 42, x2: 15, y2: 49, x: 12.4, y: 54 },
  { type: 'C', x1: 9.2, y1: 58.5, x2: 5.2, y2: 62.5, x: 0, y: 63 },
];

const REAR_HEAD_SEGMENTS: readonly SymmetricSegment[] = [
  { type: 'C', x1: 10.5, y1: 14, x2: 16.4, y2: 21, x: 16.4, y: 34 },
  { type: 'C', x1: 16.2, y1: 43, x2: 14.2, y2: 51, x: 10.5, y: 56.5 },
  { type: 'C', x1: 6.5, y1: 59, x2: 3.2, y2: 59.8, x: 0, y: 60 },
];

const FRONT_PELVIS_SEGMENTS: readonly SymmetricSegment[] = [
  { type: 'C', x1: 8.5, y1: 212.5, x2: 18, y2: 209.5, x: 26, y: 205 },
  { type: 'C', x1: 24, y1: 214, x2: 19, y2: 221, x: 11, y: 224.5 },
  { type: 'C', x1: 6.5, y1: 226.5, x2: 3, y2: 228, x: 0, y: 228 },
];

const FRONT_SILHOUETTE_PATH = buildSymmetricClosedPath(
  14,
  [...UPPER_BODY_SILHOUETTE_SEGMENTS, ...FRONT_LOWER_FOOT_SEGMENTS],
  FRONT_CX,
);

const REAR_SILHOUETTE_PATH = buildSymmetricClosedPath(
  14,
  [...UPPER_BODY_SILHOUETTE_SEGMENTS, ...REAR_LOWER_FOOT_SEGMENTS],
  REAR_CX,
);

const FRONT_HEAD_PATH = buildSymmetricClosedPath(14, FRONT_HEAD_SEGMENTS, FRONT_CX);
const REAR_HEAD_PATH = buildSymmetricClosedPath(14, REAR_HEAD_SEGMENTS, REAR_CX);
const FRONT_PELVIS_PATH = buildSymmetricClosedPath(212, FRONT_PELVIS_SEGMENTS, FRONT_CX);

const FRONT_RAW_MUSCLES: readonly RawMusclePiece[] = [
  {
    id: 'traps',
    d: 'M 11.4 67.5 C 18 73.5 28 79.5 41.2 85.2 C 33 85.8 22.5 83.8 14.5 79.8 C 12.2 76 11.2 71.5 11.4 67.5 Z',
    fibers: [
      'M 13 73 C 20 77.5 28.5 81.5 36.5 84',
      'M 12.5 70.5 C 18.5 74.5 26 78.5 33 81.8',
    ],
  },
  {
    id: 'delts',
    d: 'M 41 86.5 C 49 87 54.5 92 56.5 101 C 57 110 54.5 119 51 124 C 46 121 42.5 116 40.5 108 C 39.5 100 39.5 92 41 86.5 Z',
    fibers: [
      'M 44 90 C 48.5 97 50.5 106 50.2 117',
      'M 48 91 C 52.2 98 53.8 106.5 52.8 117.5',
    ],
  },
  {
    id: 'delts',
    d: 'M 49.5 87.5 C 57.5 90.5 61.5 97 62 106 C 62.5 115 62 123 59.5 128 C 55.5 127 52.5 125 51.5 123.5 C 55.5 117 57.5 108 56.5 99 C 55.5 93 52.5 89 49.5 87.5 Z',
    fibers: [
      'M 55 93 C 58.5 101 59.5 111 58.2 123',
      'M 58 97 C 60.5 105 61 114 59.8 124',
    ],
  },
  {
    id: 'chest',
    d: 'M 2.2 86.5 C 12 85.5 26 86 38.5 89.5 C 39.2 93.5 39.5 97.5 39.2 101.5 C 27 98.5 13 96 2.2 96.5 Z',
    fibers: [
      'M 5.5 91.2 C 16 90.8 27 92.2 37.5 95.5',
    ],
  },
  {
    id: 'chest',
    d: 'M 2.2 98 C 13 97.5 27 100 39.5 103.5 C 40.5 111 40.5 119 38.5 126.5 C 34 132.5 23 135 12 134 C 6.5 133.5 3 131.5 2.2 128 Z',
    fibers: [
      'M 5 105 C 16.5 105.5 28 106.8 38.2 108',
      'M 5 114 C 16.5 114.8 28 113.8 38.2 112',
      'M 6.5 124 C 17 125.5 28 123 36.8 117.5',
    ],
  },
  {
    id: 'lats',
    d: 'M 40.5 117.5 C 43 123 43.8 131 42.5 140 C 41.2 148 39.2 155 36.8 161 C 35.2 154 35 145 36.2 135 C 37.5 128 39 122 40.5 117.5 Z',
    fibers: [
      'M 37.5 153 C 39.5 144 40.8 134 40.8 124',
    ],
  },
  {
    id: 'abs',
    d: 'M 1.6 136.5 C 6.5 135.5 13 136.5 16.5 139.5 C 17.5 143 17.2 147.5 15.5 150.5 C 11 151.5 5.5 151.5 1.6 150.2 Z',
    fibers: ['M 9.2 138.8 L 9 148.5'],
  },
  {
    id: 'abs',
    d: 'M 1.6 152.5 C 6.5 153 12.5 152.8 16 154.5 C 16.8 158.5 16.4 163.5 15 167 C 10.5 168.2 5.5 168 1.6 167 Z',
    fibers: ['M 8.8 155 L 8.5 165.2'],
  },
  {
    id: 'abs',
    d: 'M 1.6 169.2 C 6.5 169.8 11.8 169.8 14.8 171.2 C 15.4 175.5 14.8 180.5 13.5 184.5 C 9.5 185.5 5.2 185.2 2.2 183.8 C 1.7 180 1.6 174 1.6 169.2 Z',
    fibers: ['M 8.2 171.8 L 7.8 182.2'],
  },
  {
    id: 'abs',
    d: 'M 2 187 C 6 187.5 10.5 187.2 13.2 188.5 C 12.6 196.5 10.2 204.5 6.8 211.5 C 4.5 213 2.5 213 1.6 211.5 Z',
    fibers: ['M 7.2 190 C 6.5 197 5.5 203.5 4.2 209.5'],
  },
  {
    id: 'obliques',
    d: 'M 20 135.5 C 26 135.5 32.5 134 35.8 131.5 C 35.5 136 34.8 140.5 33.8 143.5 C 29 144.5 23.5 144 19 142 Z',
    fibers: ['M 22 139.2 L 33.2 138'],
  },
  {
    id: 'obliques',
    d: 'M 18.5 144.5 C 24 146 29.5 146 33.8 145.5 C 33.5 150.5 32.8 155 31.8 158.5 C 27 157.5 22 156 18 153.5 Z',
    fibers: ['M 20.5 150.2 L 31.8 151.5'],
  },
  {
    id: 'obliques',
    d: 'M 17.8 156.5 C 23.5 158.5 29.5 159.5 35.5 159 C 34.5 167 33 175 32.8 183 C 33.2 190 35 196.5 36.2 201 C 30.5 204.5 22 208 13.5 208.5 C 14.8 200 16.2 190 16.8 180 C 17.5 171 17.8 163 17.8 156.5 Z',
    fibers: [
      'M 32.8 165.5 C 28 171 23 176.5 18.5 182',
      'M 31.8 178 C 27 184 22 190 17 195.5',
      'M 32.5 191 C 27.5 196 22 200.5 16.2 204.5',
    ],
  },
  {
    id: 'biceps',
    d: 'M 54 125.5 C 58 127 61.5 129 63.5 131.5 C 66.5 140 67.5 150 65.5 159.5 C 63.5 164 60.5 166 57.5 165.5 C 58.5 155 57.5 142 54 125.5 Z',
    fibers: [
      'M 59 131 C 61.8 141 62.5 152 61.2 162',
      'M 62 135 C 64.5 144 64.8 153 63.5 160.5',
    ],
  },
  {
    id: 'biceps',
    d: 'M 44 121 C 48 122.5 51.5 124 53 126 C 56 140 57 153 56.2 164.5 C 53 163.5 50 160 48.2 154 C 46 146 44 134 44 121 Z',
    fibers: [
      'M 48.5 126 C 51 138 52.5 150 53.2 160.5',
    ],
  },
  {
    id: 'forearms',
    d: 'M 65.5 166 C 70.5 171 75.5 178 77.2 187.5 C 78.5 197 79.8 209 80.5 220 C 78 220.5 75.8 220 74.5 219 C 72.5 206 69.5 193 65 181 C 63.5 175.5 64 170 65.5 166 Z',
    fibers: [
      'M 68.5 173 C 72.5 184 75.2 199 77.5 216',
      'M 72.5 180 C 75.5 191 77.5 204 79 216.5',
    ],
  },
  {
    id: 'forearms',
    d: 'M 55.5 170 C 59 169 62.5 172 64.5 179.5 C 68.5 192 71.5 205 73.2 219.5 C 71.2 220 69.5 219.5 68.5 218.5 C 65 207 61 196 58 186 C 55.8 179 54.8 174 55.5 170 Z',
    fibers: [
      'M 59.5 175 C 63.5 188 67.5 202 70.8 216.5',
    ],
  },
  {
    id: 'quads',
    d: 'M 36.5 211 C 40.5 219 42.8 232 43 247 C 43 265 40.5 286 36.2 306 C 34 311 31.5 313 29.2 312 C 30.8 294 32.5 272 33 250 C 33.2 234 34 221 36.5 211 Z',
    fibers: [
      'M 37.5 223 C 38.8 245 38 271 34.5 299',
      'M 40.2 238 C 40.5 259 38.8 281 35.8 302',
    ],
  },
  {
    id: 'quads',
    d: 'M 25.5 217 C 29.5 216 33 216 34.8 218.5 C 33.5 235 32.2 256 30.5 278 C 29.2 294 27.8 307 25.5 313 C 22.8 313 20.8 308 19.5 298 C 19 278 20.5 252 22.5 232 C 23.5 224 24.5 219 25.5 217 Z',
    fibers: [
      'M 28.5 222 C 27.8 248 26.5 277 25.2 308',
      'M 24.5 232 C 23.2 255 22.5 279 22.8 303',
    ],
  },
  {
    id: 'quads',
    d: 'M 18.8 263 C 19.2 278 19.2 294 20.5 307 C 19 313 15.8 315 13.2 312.5 C 11 308 10.5 298 11.8 286 C 13.2 275 16 267 18.8 263 Z',
    fibers: [
      'M 16.8 273 C 15.2 285 15.2 298 16.8 309',
    ],
  },
  {
    id: 'adductors',
    d: 'M 5.5 227 C 11.5 224 18 221.5 22.5 221 C 21.5 236 20 250 18.2 261 C 15.2 266 12.2 275 10.6 286 C 8.5 278 6.5 266 5 253 C 4 242 4.2 233 5.5 227 Z',
    fibers: [
      'M 11.5 228 C 11.8 242 12 256 12.2 272',
      'M 16.5 226 C 16 239 15.2 251 14.2 263',
    ],
  },
  {
    id: 'calves',
    d: 'M 32.5 335 C 35 344 36 355 34.8 368 C 33.5 381 31.2 394 29 404 C 27.2 404 26 402 25.5 399 C 26.5 384 27.5 367 28 350 C 28.5 342 30 337 32.5 335 Z',
    fibers: [
      'M 31.8 342 C 32.5 359 31.2 379 28.5 398',
    ],
  },
  {
    id: 'calves',
    d: 'M 16.5 337 C 18.8 342 20.5 351 20.8 363 C 21 376 20.8 389 20.5 401 C 19.2 400 18 396 16.5 388 C 14.5 377 12.5 368 12.8 358 C 13.2 349 14.5 341 16.5 337 Z',
    fibers: [
      'M 16.8 344 C 16.5 358 17.2 375 18.8 394',
    ],
  },
];

const REAR_RAW_MUSCLES: readonly RawMusclePiece[] = [
  {
    id: 'traps',
    d: 'M 1.4 63 C 7 63.5 11.5 66 15 71 C 23 77 33 82 42.5 86.5 C 39 91.5 34 95 27 97 C 18 100 9 102 1.4 103 Z',
    fibers: [
      'M 4 71 C 13 77 24 83 37 88',
      'M 3.5 82 C 13 85 23 88 33 90.5',
      'M 3.5 93 C 12 94.5 21 94.8 29 93.5',
    ],
  },
  {
    id: 'traps',
    d: 'M 1.4 104.5 C 9.5 103.5 18 101.5 25.5 99 C 24 108 20.5 119 15.5 130 C 11 139.5 6 146 1.4 149 Z',
    fibers: [
      'M 3.8 112 C 10.5 110.5 17 108 22 104.5',
      'M 3.8 125 C 9.5 122 14.5 118 18.5 113.5',
      'M 3.5 138 C 7.5 134 11.2 129 14 123.5',
    ],
  },
  {
    id: 'delts',
    d: 'M 42.5 87.5 C 49.5 88.5 55 93 57 101 C 57.5 110 55.5 118.5 52 124 C 46.5 120 43 114 41.5 106 C 40.5 98 41 92 42.5 87.5 Z',
    fibers: [
      'M 44.5 92 C 48.5 99 50.8 108 50.8 118',
      'M 48.8 92.5 C 52.8 99.5 54.2 108 53.2 118',
    ],
  },
  {
    id: 'delts',
    d: 'M 50.5 88.5 C 58 91.5 61.8 97.5 62.2 106.5 C 62.5 115 62 122.5 59.5 127.5 C 56 126.5 53.5 124.5 52.8 123 C 56.5 116.5 58 108 57.2 99.5 C 56.2 93.5 53.5 90 50.5 88.5 Z',
    fibers: [
      'M 55.5 94 C 58.8 102 59.8 112 58.5 123',
      'M 58.5 98 C 60.8 106 61.2 115 59.8 124.5',
    ],
  },
  {
    id: 'upperBack',
    d: 'M 26.8 98.5 C 33.5 96.5 38.5 94 40.5 96 C 41.2 103 41.2 110 40.2 115.5 C 34 117.5 26 119.5 19.5 120.5 C 22.5 113 25 105.5 26.8 98.5 Z',
    fibers: [
      'M 25.5 108 C 30.5 106.5 35.5 104.5 39.2 102.5',
      'M 22.5 115.5 C 28.5 114.2 34.5 112.2 39.2 110',
    ],
  },
  {
    id: 'upperBack',
    d: 'M 18.8 122.5 C 26 121.2 34 119 40.5 117.5 C 41.8 122 42.2 126.5 41.5 130.5 C 33 132.5 23 134 14.8 134.5 C 16.5 130.5 17.8 126.5 18.8 122.5 Z',
    fibers: [
      'M 18.2 129 C 25.5 127.8 33 126.2 39.8 124.2',
    ],
  },
  {
    id: 'lats',
    d: 'M 14 136.5 C 23 136 33 134.5 41.8 132 C 43.5 140 42.2 150 39.2 160 C 36.8 168 34.5 174.5 32.5 180 C 26 177 19.5 173 14.5 167 C 10.5 162 6.5 156.5 2.5 151.5 C 6.8 147.5 10.8 142.5 14 136.5 Z',
    fibers: [
      'M 8.5 151 C 18.5 148 29 144.5 39.5 139.5',
      'M 14 160 C 23 156 31.5 151.5 39.2 146.5',
      'M 20.5 168 C 27.5 164.5 33 160.5 37.2 155.5',
    ],
  },
  {
    id: 'lowerBack',
    d: 'M 1.8 154 C 5.8 158 10 163.5 14 169 C 16.5 175 18.2 183 18.5 191 C 14.5 196 8.5 199.5 1.8 201 Z',
    fibers: [
      'M 6.2 162 C 7.8 173 8.2 184 7.2 196',
      'M 11.2 170 C 13 178 13.5 186 12.2 193.5',
    ],
  },
  {
    id: 'obliques',
    d: 'M 16.2 171 C 21.5 175.5 27.5 179.5 32.5 182 C 33.5 188 35.2 194 36.5 199 C 31 198 24.5 195.5 19.8 192 C 19.2 184.5 18 177.5 16.2 171 Z',
    fibers: [
      'M 21 179 C 25.5 183 29.8 186.5 33.8 189.5',
      'M 21.2 187 C 25.8 190 30 192.8 34.2 195',
    ],
  },
  {
    id: 'triceps',
    d: 'M 54.5 126 C 58.5 128 61.5 129.5 63.2 132 C 66.8 140 68.5 149 67.5 157.5 C 64.5 155 60.5 152.5 57.5 149.5 C 57.5 141 56.5 133 54.5 126 Z',
    fibers: [
      'M 59.5 131.5 C 62 139 63.2 146.5 63.5 153.5',
    ],
  },
  {
    id: 'triceps',
    d: 'M 44 121.5 C 48 123.5 51.5 125 53.2 126.5 C 55.5 134 56.2 142.5 56 150.5 C 53 153 50.5 155 48.5 156.5 C 46 147 44 134 44 121.5 Z',
    fibers: [
      'M 48.8 127 C 51 136 52 144.5 52.2 152',
    ],
  },
  {
    id: 'triceps',
    d: 'M 57 151.5 C 60.5 154.5 64 157 67 159 C 66.2 163 64 166 60.5 167 C 56 166.5 52 163 49.5 158.5 C 52 156.5 54.5 154 57 151.5 Z',
    fibers: ['M 54.5 159 L 62.5 161.5'],
  },
  {
    id: 'forearms',
    d: 'M 66.5 168.5 C 71.5 173 76 180 77.5 189 C 78.8 198 80 209 80.5 220 C 78.2 220.5 76 220 74.8 219 C 72.8 206 70 194 66 182.5 C 64.8 177 65 172 66.5 168.5 Z',
    fibers: [
      'M 69.5 175 C 73.2 186 75.8 200 77.8 216',
      'M 73.2 182 C 76 193 77.8 205 79.2 216.5',
    ],
  },
  {
    id: 'forearms',
    d: 'M 56.5 171.5 C 60 171 63.2 174 65 181 C 68.8 193 71.8 206 73.5 219.5 C 71.5 220 69.8 219.5 68.8 218.5 C 65.2 207 61.5 196 58.5 186.5 C 56.5 180 55.5 175 56.5 171.5 Z',
    fibers: [
      'M 60.2 176.5 C 64 189 67.8 203 71 216.5',
    ],
  },
  {
    id: 'glutes',
    d: 'M 20.5 194 C 26 197.5 32 199.8 37.2 201 C 39.2 206.5 40.5 212.5 40.8 218.5 C 34.5 213.5 27.5 208 21.5 203.5 C 20.8 200 20.5 197 20.5 194 Z',
    fibers: ['M 24.5 200.5 C 29.5 203.8 34.5 207.2 38.8 211'],
  },
  {
    id: 'glutes',
    d: 'M 1.8 203.5 C 8.5 202 15 199.5 19.5 204.5 C 26.5 209.5 34.5 215 41 220.5 C 41.5 229 39.8 237.5 36.2 243.5 C 29 248.5 18 249.5 9.5 246.5 C 4.5 244.5 2 241 1.6 236 C 1.4 226 1.5 214 1.8 203.5 Z',
    fibers: [
      'M 5.5 212 C 15.5 215.5 26 220.5 37.5 225.5',
      'M 5 224 C 15 227.5 25.5 231.5 36.5 234',
      'M 6 236 C 14.5 239 23.5 241 33 240.5',
    ],
  },
  {
    id: 'hamstrings',
    d: 'M 37.5 244 C 40.8 242 42 246 42.2 254 C 41.5 272 39 292 34.8 312 C 32.5 316 30 316.5 28.2 314 C 28.5 296 29 276 28.5 256 C 28.5 251 32 248 37.5 244 Z',
    fibers: [
      'M 34.2 252 C 34.5 272 33.5 293 31.2 311',
      'M 38.2 251 C 38.2 271 36.5 291 33.8 308.5',
    ],
  },
  {
    id: 'hamstrings',
    d: 'M 14.5 248.5 C 19.5 250 24.5 250 27 251.5 C 27.5 271 27 293 26.2 313.5 C 23 316 19.5 316 16.8 313.5 C 15.2 296 14 275 13.8 256 C 13.8 252 14 250 14.5 248.5 Z',
    fibers: [
      'M 20.2 254 C 20.5 273 20.8 293 21.2 311',
      'M 24 255 C 24.2 274 24.2 293 24 310.5',
    ],
  },
  {
    id: 'adductors',
    d: 'M 5 245.5 C 8 247.5 11 248.5 13 249 C 12.6 266 13.2 283 14.2 298 C 11.8 294 9.5 285 7.5 274 C 5.8 264 4.8 254 5 245.5 Z',
    fibers: ['M 9 252 C 9.5 264 10.5 277 11.8 289'],
  },
  {
    id: 'calves',
    d: 'M 25.5 333 C 29 332 32.5 334.5 34.5 341 C 36.2 348.5 36.2 358 34.5 366.5 C 32.5 372 29.2 374.5 26 373 C 25.2 361 25 346 25.5 333 Z',
    fibers: [
      'M 29.5 337 C 31.2 348 31.2 359 29.2 369.5',
      'M 32.5 342 C 33.8 351 33.5 360 31.8 367',
    ],
  },
  {
    id: 'calves',
    d: 'M 23.8 334 C 20 334.5 16.2 338 14 345 C 12 353 12 363 14.2 371.5 C 16.5 377.5 20.5 380 23.8 377.5 C 24.4 365 24.4 349 23.8 334 Z',
    fibers: [
      'M 19.5 339 C 17.8 350 18 363 20.2 374.5',
      'M 16.2 345 C 15 354 15.2 364 17.2 372',
    ],
  },
  {
    id: 'calves',
    d: 'M 15.5 375 C 18 380 21.5 381.5 24.5 381.5 C 27.5 381.5 30.8 379 33 372.5 C 32 384 30.2 395 28.2 403.5 C 26.8 403 26 398 25.8 391 C 25.5 387 23.5 387 23.2 391 C 22.8 398 21.8 403 20.2 403.5 C 18.2 395 16.6 385 15.5 375 Z',
    fibers: [
      'M 18.5 383 L 20.2 398',
      'M 30.2 382 L 28.4 398',
    ],
  },
];

const FRONT_DETAIL_LOCAL_PATHS: readonly string[] = [
  'M 12.2 57.5 C 9.5 67 6.5 74.5 3 80.5',
  'M 4.5 82.2 C 15.5 80.2 28.5 81.5 41.2 86.2',
  'M 10.5 31.5 C 8 30.5 4.5 30.2 1.5 31',
  'M 11.2 48.5 C 8 52.5 4.5 55.5 1.5 56.5',
  'M 18.8 317 C 21.5 315 26 315 28.8 317.5 C 30.2 321.5 29.8 327.5 27.5 330.5 C 24.8 332 21.5 332 19.2 330 C 17.6 326.8 17.5 321 18.8 317 Z',
  'M 23.6 334 C 23.2 355 23.2 380 23.8 404',
  'M 75 238 L 76 254.5',
  'M 79.5 239 L 80.5 255.5',
  'M 83.2 240.5 L 83.8 251',
];

const REAR_DETAIL_LOCAL_PATHS: readonly string[] = [
  'M 12.2 45.5 C 8.5 48.5 4.5 50 1.2 50.5',
  'M 57 167.5 C 60.5 169.5 64 169.5 66.5 167.5',
  'M 17.5 322 C 21.5 320.5 26.5 320.5 30.5 322.5',
  'M 24.5 385 C 24.5 397 24.5 408 24.5 419',
  'M 75.5 239 L 76.5 254.5',
  'M 80 240 L 81 255',
];

const compileMuscles = (
  raw: readonly RawMusclePiece[],
  cx: number,
  prefix: string,
): readonly CompiledMusclePiece[] => {
  const result: CompiledMusclePiece[] = [];
  for (let i = 0; i < raw.length; i += 1) {
    const piece = raw[i];
    if (!piece) {
      continue;
    }
    result.push({
      key: `${prefix}_r_${piece.id}_${i}`,
      id: piece.id,
      d: transformLocalPath(piece.d, cx, false),
      fibers: piece.fibers.map((f) => transformLocalPath(f, cx, false)),
    });
    result.push({
      key: `${prefix}_l_${piece.id}_${i}`,
      id: piece.id,
      d: transformLocalPath(piece.d, cx, true),
      fibers: piece.fibers.map((f) => transformLocalPath(f, cx, true)),
    });
  }
  return result;
};

const compileDetails = (
  raw: readonly string[],
  cx: number,
): readonly string[] => {
  const result: string[] = [];
  for (let i = 0; i < raw.length; i += 1) {
    const d = raw[i];
    if (!d) {
      continue;
    }
    result.push(transformLocalPath(d, cx, false));
    result.push(transformLocalPath(d, cx, true));
  }
  return result;
};

const COMPILED_FRONT_MUSCLES = compileMuscles(FRONT_RAW_MUSCLES, FRONT_CX, 'f');
const COMPILED_REAR_MUSCLES = compileMuscles(REAR_RAW_MUSCLES, REAR_CX, 'r');
const COMPILED_FRONT_DETAILS = compileDetails(FRONT_DETAIL_LOCAL_PATHS, FRONT_CX);
const COMPILED_REAR_DETAILS = compileDetails(REAR_DETAIL_LOCAL_PATHS, REAR_CX);

const getMuscleState = (
  id: MuscleId,
  primarySet: ReadonlySet<string>,
  secondarySet: ReadonlySet<string>,
): MuscleState => {
  if (primarySet.has(id)) {
    return 'primary';
  }
  if (secondarySet.has(id)) {
    return 'secondary';
  }
  return 'default';
};

function MuscleMapInner({
  atlas = false,
  primary,
  secondary,
  recoveryStates,
  height = 240,
  onSelect,
}: MuscleMapProps): React.ReactElement {
  const rawUid = useId();
  const uid = useMemo(() => rawUid.replace(/[^a-zA-Z0-9_-]/g, ''), [rawUid]);

  const primarySet = useMemo(() => new Set<string>(primary), [primary]);
  const secondarySet = useMemo(() => new Set<string>(secondary), [secondary]);

  const pressHandlers = useMemo(() => {
    const map: Partial<Record<MuscleId, () => void>> = {};
    if (onSelect) {
      for (let i = 0; i < MUSCLE_IDS.length; i += 1) {
        const id = MUSCLE_IDS[i];
        if (id) {
          map[id] = () => onSelect(id);
        }
      }
    }
    return map;
  }, [onSelect]);

  const svgWidth = Math.round(height * (VIEWBOX_WIDTH / VIEWBOX_HEIGHT));
  if(atlas && height <= 60) {
    const pieces = [...COMPILED_FRONT_MUSCLES, ...COMPILED_REAR_MUSCLES];
    return <Svg width={svgWidth} height={height} viewBox={`0 0 ${VIEWBOX_WIDTH} ${VIEWBOX_HEIGHT}`}>
      <Path fill="#C5C9CE" d={[FRONT_HEAD_PATH,REAR_HEAD_PATH,FRONT_SILHOUETTE_PATH,REAR_SILHOUETTE_PATH].join(' ')}/>
      <Path stroke="#20252B" strokeWidth={3} fill="#C5C9CE" d={pieces.map(p=>p.d).join(' ')}/>
      <Path fill="#FF443B" d={pieces.filter(p=>primarySet.has(p.id)).map(p=>p.d).join(' ')}/>
    </Svg>;
  }

  const bodyShellId = `mm_${uid}_body`;
  const headShellId = `mm_${uid}_head`;
  const cavityId = `mm_${uid}_cavity`;
  const defaultMuscleId = `mm_${uid}_def`;
  const primaryMuscleId = `mm_${uid}_pri`;
  const secondaryMuscleId = `mm_${uid}_sec`;
  const freshMuscleId = `mm_${uid}_fresh`;
  const midMuscleId = `mm_${uid}_mid`;
  const highMuscleId = `mm_${uid}_high`;
  const shadowId = `mm_${uid}_shd`;
  const haloId = `mm_${uid}_halo`;

  const renderMusclePiece = (piece: CompiledMusclePiece): React.ReactElement => {
    const recState = recoveryStates?.[piece.id];
    const state: MuscleState =
      primarySet.has(piece.id)
        ? 'primary'
        : recState
          ? recState
          : getMuscleState(piece.id, primarySet, secondarySet);
    const handlePress = pressHandlers[piece.id];

    const fill =
      state === 'primary'
        ? `url(#${primaryMuscleId})`
        : state === 'fresh'
          ? `url(#${freshMuscleId})`
          : state === 'recovering'
            ? `url(#${midMuscleId})`
            : state === 'fatigued'
              ? `url(#${highMuscleId})`
              : state === 'secondary'
                ? `url(#${secondaryMuscleId})`
                : `url(#${defaultMuscleId})`;

    const stroke =
      state === 'primary'
        ? '#0D1706'
        : state === 'fresh'
          ? '#052E16'
          : state === 'recovering'
            ? '#451A03'
            : state === 'fatigued'
              ? '#4C0519'
              : state === 'secondary'
                ? '#081826'
                : '#090C10';

    const fiberStroke =
      state === 'primary'
        ? '#3E6410'
        : state === 'fresh'
          ? '#047857'
          : state === 'recovering'
            ? '#92400E'
            : state === 'fatigued'
              ? '#9F1239'
              : state === 'secondary'
                ? '#0E3F6B'
                : '#0C1016';

    const fiberOpacity =
      state === 'default' ? 0.44 : 0.34;

    return (
      <G key={piece.key}>
        <Path
          d={piece.d}
          fill={fill}
          stroke={stroke}
          strokeWidth={1.15}
          strokeLinejoin="round"
          onPress={handlePress}
        />
        {piece.fibers.map((fiberD, idx) => (
          <Path
            key={`${piece.key}_f${idx}`}
            d={fiberD}
            fill="none"
            stroke={fiberStroke}
            strokeWidth={0.65}
            strokeLinecap="round"
            opacity={fiberOpacity}
            onPress={handlePress}
          />
        ))}
      </G>
    );
  };

  return (
    <View
      style={styles.container}
      accessible
      accessibilityLabel="Anatomická mapa svalů"
    >
      <Svg
        width={svgWidth}
        height={height}
        viewBox={`0 0 ${VIEWBOX_WIDTH} ${VIEWBOX_HEIGHT}`}
      >
        <Defs>
          <RadialGradient id={haloId} cx="50%" cy="42%" rx="50%" ry="50%">
            <Stop offset="0%" stopColor="#1D2530" stopOpacity="0.45" />
            <Stop offset="100%" stopColor="#080A0C" stopOpacity="0" />
          </RadialGradient>

          <RadialGradient id={shadowId} cx="50%" cy="50%" rx="50%" ry="50%">
            <Stop offset="0%" stopColor="#000000" stopOpacity="0.65" />
            <Stop offset="100%" stopColor="#000000" stopOpacity="0" />
          </RadialGradient>

          <LinearGradient id={bodyShellId} x1="15%" y1="0%" x2="85%" y2="100%">
            <Stop offset="0%" stopColor="#232B36" />
            <Stop offset="48%" stopColor="#171D25" />
            <Stop offset="100%" stopColor="#0F1319" />
          </LinearGradient>

          <LinearGradient id={headShellId} x1="25%" y1="0%" x2="75%" y2="100%">
            <Stop offset="0%" stopColor="#2A3340" />
            <Stop offset="55%" stopColor="#1A2029" />
            <Stop offset="100%" stopColor="#11151C" />
          </LinearGradient>

          <LinearGradient id={cavityId} x1="0%" y1="0%" x2="0%" y2="100%">
            <Stop offset="0%" stopColor="#0E1218" />
            <Stop offset="100%" stopColor="#080A0C" />
          </LinearGradient>

          <LinearGradient id={defaultMuscleId} x1="12%" y1="0%" x2="88%" y2="100%">
            <Stop offset="0%" stopColor={atlas ? "#F3F4F7" : "#343F4E"} />
            <Stop offset="48%" stopColor={atlas ? "#BBC2CA" : "#232B35"} />
            <Stop offset="100%" stopColor={atlas ? "#707780" : "#161B22"} />
          </LinearGradient>

          <LinearGradient id={primaryMuscleId} x1="12%" y1="0%" x2="88%" y2="100%">
            <Stop offset="0%" stopColor={atlas ? "#FF9884" : "#DCFFA0"} />
            <Stop offset="46%" stopColor={atlas ? "#F34530" : "#B6F361"} />
            <Stop offset="100%" stopColor={atlas ? "#A3211B" : "#7AB52E"} />
          </LinearGradient>

          <LinearGradient id={secondaryMuscleId} x1="12%" y1="0%" x2="88%" y2="100%">
            <Stop offset="0%" stopColor="#8EE0FF" />
            <Stop offset="48%" stopColor="#38BDF8" />
            <Stop offset="100%" stopColor="#1A65A3" />
          </LinearGradient>

          <LinearGradient id={freshMuscleId} x1="12%" y1="0%" x2="88%" y2="100%">
            <Stop offset="0%" stopColor="#6EE7B7" />
            <Stop offset="50%" stopColor="#10B981" />
            <Stop offset="100%" stopColor="#047857" />
          </LinearGradient>

          <LinearGradient id={midMuscleId} x1="12%" y1="0%" x2="88%" y2="100%">
            <Stop offset="0%" stopColor="#FDE68A" />
            <Stop offset="50%" stopColor="#F59E0B" />
            <Stop offset="100%" stopColor="#B45309" />
          </LinearGradient>

          <LinearGradient id={highMuscleId} x1="12%" y1="0%" x2="88%" y2="100%">
            <Stop offset="0%" stopColor="#FDA4AF" />
            <Stop offset="50%" stopColor="#F43F5E" />
            <Stop offset="100%" stopColor="#9F1239" />
          </LinearGradient>
        </Defs>

        <Ellipse cx={FRONT_CX} cy={205} rx={88} ry={170} fill={`url(#${haloId})`} />
        <Ellipse cx={REAR_CX} cy={205} rx={88} ry={170} fill={`url(#${haloId})`} />

        <Ellipse cx={FRONT_CX} cy={428} rx={48} ry={7.5} fill={`url(#${shadowId})`} />
        <Ellipse cx={REAR_CX} cy={428} rx={46} ry={7.5} fill={`url(#${shadowId})`} />

        <G>
          <Path
            d={FRONT_SILHOUETTE_PATH}
            fill={`url(#${bodyShellId})`}
            stroke="#06080A"
            strokeWidth={1.6}
            strokeLinejoin="round"
          />
          <Path
            d={FRONT_HEAD_PATH}
            fill={`url(#${headShellId})`}
            stroke="#0A0D12"
            strokeWidth={1.1}
          />
          <Path
            d={FRONT_PELVIS_PATH}
            fill={`url(#${cavityId})`}
            stroke="#07090C"
            strokeWidth={1}
          />
          <Path
            d={`M ${FRONT_CX} 84 L ${FRONT_CX} 181`}
            fill="none"
            stroke="#0A0D12"
            strokeWidth={1.1}
            opacity={0.75}
          />
          <Ellipse
            cx={FRONT_CX}
            cy={184.5}
            rx={1.4}
            ry={1.9}
            fill="#080A0C"
            opacity={0.9}
          />
          {COMPILED_FRONT_DETAILS.map((detailD, idx) => (
            <Path
              key={`fd_${idx}`}
              d={detailD}
              fill="none"
              stroke="#0B0F14"
              strokeWidth={0.95}
              strokeLinecap="round"
              opacity={0.75}
            />
          ))}
          {COMPILED_FRONT_MUSCLES.map(renderMusclePiece)}
        </G>

        <G>
          <Path
            d={REAR_SILHOUETTE_PATH}
            fill={`url(#${bodyShellId})`}
            stroke="#06080A"
            strokeWidth={1.6}
            strokeLinejoin="round"
          />
          <Path
            d={REAR_HEAD_PATH}
            fill={`url(#${headShellId})`}
            stroke="#0A0D12"
            strokeWidth={1.1}
          />
          <Path
            d={`M ${REAR_CX} 68 L ${REAR_CX} 204`}
            fill="none"
            stroke="#090C10"
            strokeWidth={1.3}
            strokeLinecap="round"
            opacity={0.85}
          />
          <Path
            d={`M ${REAR_CX - 3.5} 199 L ${REAR_CX} 206 L ${REAR_CX + 3.5} 199`}
            fill="none"
            stroke="#090C10"
            strokeWidth={0.9}
            strokeLinecap="round"
            strokeLinejoin="round"
            opacity={0.75}
          />
          {COMPILED_REAR_DETAILS.map((detailD, idx) => (
            <Path
              key={`rd_${idx}`}
              d={detailD}
              fill="none"
              stroke="#0B0F14"
              strokeWidth={0.95}
              strokeLinecap="round"
              opacity={0.75}
            />
          ))}
          {COMPILED_REAR_MUSCLES.map(renderMusclePiece)}
        </G>
      </Svg>
    </View>
  );
}

const MuscleMap = React.memo(MuscleMapInner);
export default MuscleMap;

const styles = StyleSheet.create({
  container: {
    alignItems: 'center',
    justifyContent: 'center',
  },
});
