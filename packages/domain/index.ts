export type Day = string;
export type Entry = {
  id: string; day: Day; created: number; updated: number; zone: string; offset: number;
  kind: 'food'|'set'|'height'|'mass'|'sleep'|'workout'|'mobility'|'template'|'planner';
  moves?:string[]; settings?:string;
  setType?:'normal'|'warmup'|'failure'|'drop'|'cardio'|'timed'|'left'|'right'|'negative';
  image?:string; fiber?:number; sugars?:number; salt?:number; saturated?:number;
  seconds?:number; km?:number;
  barcode?:string; ingredients?:string; nova?:number; source?:string;
  brand?:string; pack?:string; recipeId?:string; mealCategory?:string;
  vitaminD?:number; zinc?:number; magnesium?:number; phosphorus?:number; iron?:number;
  name: string;
  qty?: number; unit?: 'g'|'ml'; kcal?: number; protein?: number; carbs?: number; fat?: number; calcium?: number; cost?: number;
  kg?: number; reps?: number; rpe?: number; rest?: number; deadline?: number; session?: string; ended?: number;
  value?: number; period?: 'am'|'pm'; minutesAwake?: number;
};
export type Draft = Omit<Entry,'id'|'day'|'created'|'updated'|'zone'|'offset'> & {id?:string};
export type ScreenProps = {
  day: Day; entries: Entry[]; all: Entry[];
  save: (draft: Draft) => Promise<Entry>;
  remove: (id:string) => Promise<void>;


  edit: (entry:Entry) => void; add: (kind:Entry['kind'], preset?:Partial<Draft>) => void;
};
