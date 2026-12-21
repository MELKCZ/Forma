import type { ImageSourcePropType } from 'react-native';

/**
 * Bundled 3D Lyfta-style exercise renders (21/40 generated, 512x512 q84).
 * Additional exercises fall back cleanly to refined vector Pose silhouettes
 * until their 3D renders are generated and placed in assets/exercises/.
 */
export const EXERCISE_IMAGES: Partial<Record<string, ImageSourcePropType>> = {
  'Bench Press': require('../assets/exercises/bench-press.jpg'),
  'Incline Dumbbell Press': require('../assets/exercises/incline-dumbbell-press.jpg'),
  'Machine Chest Press': require('../assets/exercises/machine-chest-press.jpg'),
  'Cable Fly': require('../assets/exercises/cable-fly.jpg'),
  'Push-Up': require('../assets/exercises/push-up.jpg'),
  'Chest Dip': require('../assets/exercises/chest-dip.jpg'),
  'Barbell Overhead Press': require('../assets/exercises/barbell-overhead-press.jpg'),
  'Dumbbell Lateral Raise': require('../assets/exercises/dumbbell-lateral-raise.jpg'),
  'Cable Face Pull': require('../assets/exercises/cable-face-pull.jpg'),
  'Pull-Up': require('../assets/exercises/pull-up.jpg'),
  'Wide-Grip Lat Pulldown': require('../assets/exercises/wide-grip-lat-pulldown.jpg'),
  'Bent-Over Barbell Row': require('../assets/exercises/bent-over-barbell-row.jpg'),
  'One-Arm Dumbbell Row': require('../assets/exercises/one-arm-dumbbell-row.jpg'),
  'Seated Cable Row': require('../assets/exercises/seated-cable-row.jpg'),
  'Seated Machine Row': require('../assets/exercises/seated-machine-row.jpg'),
  'Dumbbell Shrug': require('../assets/exercises/dumbbell-shrug.jpg'),
  'Back Extension': require('../assets/exercises/back-extension.jpg'),
  'EZ-Bar Curl': require('../assets/exercises/ez-bar-curl.jpg'),
  'Dumbbell Hammer Curl': require('../assets/exercises/dumbbell-hammer-curl.jpg'),
  'Rope Triceps Pushdown': require('../assets/exercises/rope-triceps-pushdown.jpg'),
  'Barbell Back Squat': require('../assets/exercises/barbell-back-squat.jpg'),
};
