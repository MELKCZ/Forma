import type {Entry} from './index';

const DUAL_DUMBBELL_SET = new Set([
  'incline dumbbell press',
  'dumbbell lateral raise',
  'dumbbell shrug',
  'dumbbell hammer curl',
  'dumbbell romanian deadlift',
  'dumbbell lunge',
  'dumbbell bulgarian split squat',
]);

export function isDualDumbbellExercise(name: string): boolean {
  const low = (name ?? '').trim().toLowerCase();
  if (!low) return false;
  if (DUAL_DUMBBELL_SET.has(low)) return true;
  if (/one-arm|single-arm|single arm|jednou rukou|jednonoz|jednonož|unilateral/.test(low)) {
    return false;
  }
  return /dumbbell|jednoru[cč]/.test(low);
}

export function weightMultiplier(name: string): 1 | 2 {
  return isDualDumbbellExercise(name) ? 2 : 1;
}

export function estimateE1rm(kg: number, reps: number): number {
  if (!Number.isFinite(kg) || !Number.isFinite(reps) || kg <= 0 || reps <= 0) return 0;
  if (reps === 1) return kg;
  return kg * (1 + Math.min(reps, 30) / 30);
}

export function estimate(values:number[],min=7){
 if(values.length<min||!values.every(Number.isFinite))return;
 // One step ahead, median of recent consecutive changes, evaluated with expanding cutoffs.
 const predict=(series:number[])=>{
   const tail=series.slice(-5);
   const slopes=tail.slice(1).map((v,i)=>v-tail[i]).sort((a,b)=>a-b);
   const mid=slopes.length>>1;
   return tail[tail.length-1]+(slopes[mid]+slopes[slopes.length-1-mid])/2;
 };
 let base=0,model=0;
 for(let i=4;i<values.length;i++){
   base+=Math.abs(values[i]-values[i-1]);
   model+=Math.abs(predict(values.slice(0,i))-values[i]);
 }
 const next=predict(values);
 return {mae:model/(values.length-4),baseline:base/(values.length-4),next:model<base&&next>0?next:undefined};
}
export function series(all:Entry[],day:string){
 const mass=new Map<string,number[]>(), volume=new Map<string,number>(), strength=new Map<string,Map<string,number>>();
 const week=(date:string)=>Math.floor((Date.parse(date+'T00:00:00Z')-Date.UTC(1970,0,5))/604800000);
 for(const e of all){
  if(e.day>day)continue;
  if(e.kind==='mass'&&e.value){
    const key=String(week(e.day));
    const list=mass.get(key)??[];list.push(e.value);mass.set(key,list);
  }
  if(e.kind!=='set'||!e.kg||!e.reps||e.setType==='warmup'||e.setType==='cardio'||e.setType==='timed')continue;
  const w=String(week(e.day));
  const mult=weightMultiplier(e.name);
  volume.set(w,(volume.get(w)??0)+e.kg*mult*e.reps);
  if(e.reps<2||e.reps>5||e.setType==='drop'||(e.setType!=='failure'&&(e.rpe??0)<9))continue;
  const list=strength.get(e.name)??new Map<string,number>();
  const id=e.day+'|'+(e.session??'');
  list.set(id,Math.max(list.get(id)??0,estimateE1rm(e.kg*mult,e.reps))); strength.set(e.name,list);
 }
 const weights:number[]=[],loads:number[]=[];
 for(let i=week(day)-1;i>=week(day)-12;i--){
   const list=mass.get(String(i))?.sort((a,b)=>a-b);
   if(list&&weights.length===week(day)-i-1){
     weights.unshift((list[list.length>>1]+list[(list.length-1)>>1])/2);
   }
   if(volume.has(String(i))&&loads.length===week(day)-i-1)loads.unshift(volume.get(String(i))!);
 }
 return {weights,loads,lifts:[...strength].map(([name,map])=>({name,values:[...map].sort(([a],[b])=>a.localeCompare(b)).map(([,v])=>v).slice(-12)}))};
}
