import type {Draft,Entry} from './index';

export function dayKey(date=new Date()){
  return [date.getFullYear(),String(date.getMonth()+1).padStart(2,'0'),String(date.getDate()).padStart(2,'0')].join('-');
}
export function shiftDay(day:string,n:number){
  const date=new Date(day+'T12:00:00');
  date.setDate(date.getDate()+n);
  return dayKey(date);
}
export function parseInput(text:string){
  const v=text.trim().replace(',','.');
  if(!v)return undefined;
  if(!/^\d{1,8}(\.\d{1,3})?$/.test(v))throw Error('Zadej nezáporné číslo s nejvýše třemi desetinnými místy.');
  return Number(v);
}
export function validate(e:Draft){
  const limit=(v:number|undefined,min:number,max:number,name:string)=>{
    if(v===undefined||!Number.isFinite(v)||v<min||v>max)throw Error(name+' musí být v rozmezí '+min+' až '+max+'.');
  };
  if(typeof e.name!=='string'||!e.name.trim()||e.name.length>96)throw Error('Doplň název.');
  switch(e.kind){
    case 'planner':
      if(!e.settings||e.settings.length>100000||typeof JSON.parse(e.settings)!=='object')throw Error('Chybí nastavení jídelníčku.');
      break;
    case 'mobility': limit(e.value,1,3600,'Délka');break;
    case 'food':
      limit(e.qty,0.001,100000,'Porce');
      if(e.unit!=='g'&&e.unit!=='ml')throw Error('Zkontroluj jednotku.');
      for(const field of ['kcal','protein','carbs','fat','calcium','cost','vitaminD','zinc','magnesium','phosphorus','iron','fiber','sugars','salt','saturated'] as const) {
        if(e[field]!==undefined)limit(e[field],0,field==='cost'?100000000:100000,'Hodnota');
      }
      if(e.cost!==undefined&&!Number.isSafeInteger(e.cost))throw Error('Cena musí být v haléřích.');
      break;
    case 'set':
      if(e.setType&&!['normal','warmup','failure','drop','cardio','timed','left','right','negative'].includes(e.setType))throw Error('Neznámý typ série.');
      if(e.setType==='cardio'||e.setType==='timed'){
        limit(e.seconds,1,86400,'Trvání');
        if(e.km!==undefined)limit(e.km,0,1000,'Vzdálenost');
      }else{
      limit(e.kg,0,2000,'Váha'); limit(e.reps,1,10000,'Počet opakování');
      if(!Number.isInteger(e.reps))throw Error('Počet opakování musí být celé číslo.');
      }
      if(e.rpe!==undefined){ limit(e.rpe,1,10,'RPE');if(!Number.isInteger(e.rpe*2))throw Error('RPE zadej po půlbodech.');}
      if(e.rest!==undefined)limit(e.rest,0,3600,'Pauza');
      if(e.deadline!==undefined)limit(e.deadline,0,1e14,'Konec pauzy');
      break;
    case 'template':
    case 'workout':
      if(e.ended!==undefined)limit(e.ended,0,1e14,'Konec');
      if(e.kind==='template'&&!e.moves?.length)throw Error('Přidej do šablony cvik.');
      if(e.moves&&(!Array.isArray(e.moves)||e.moves.some(m=>typeof m!=='string'||!m.trim()||m.length>96)))throw Error('Neplatné cviky.');
      break;
    case 'height':
      limit(e.value,10,300,'Výška');
      if(e.period!=='am'&&e.period!=='pm')throw Error('Zvol dobu měření.');
      if(e.minutesAwake!==undefined)limit(e.minutesAwake,0,1440,'Minut od probuzení');
      break;
    case 'mass': limit(e.value,0.1,1000,'Hmotnost');break;
    case 'sleep':limit(e.value,0,24,'Spánek');break;
    default:throw Error('Neznámý typ záznamu.');
  }
}
export function scalePer100(per100: number | undefined, qty: number | undefined): number | undefined {
  if (per100 === undefined || qty === undefined || !Number.isFinite(per100) || !Number.isFinite(qty) || per100 < 0 || qty < 0) {
    return undefined;
  }
  return (Math.round(per100 * 1000) * Math.round(qty * 1000)) / 100000000;
}
export function summary(entries:Entry[],key:'protein'|'fat'|'carbs'|'kcal'|'calcium'|'cost'|'vitaminD'|'zinc'|'magnesium'|'phosphorus'|'iron'){
  const foods=entries.filter(e=>e.kind==='food');
  let known=0,total=0;
  for(const f of foods){
    const value=f[key];
    if(value===undefined)continue;
    known++;
    total+=key==='cost'?value:Math.round(value*1000)*Math.round(f.qty!*1000);
  }
  return {known,count:foods.length,value:known?total/(key==='cost'?100:100000000):undefined};
}
export function checkImport(entries:Entry[]){
  if(!Array.isArray(entries)||!entries.length||entries.length>50000)throw Error('Neplatná záloha.');
  const ids=new Map<string,Entry>();
  for(const e of entries){
    validate(e);
    if(!/^[0-9a-f-]{36}$/i.test(e.id)||ids.has(e.id)||!/^\d{4}-\d{2}-\d{2}$/.test(e.day)||dayKey(new Date(e.day+'T12:00:00'))!==e.day||!Number.isSafeInteger(e.created)||!Number.isSafeInteger(e.updated)||typeof e.zone!=='string'||!Number.isFinite(e.offset))throw Error('Chyba dat v záloze.');
    ids.set(e.id,e);
  }
  for(const e of entries)if(e.session&&ids.get(e.session)?.kind!=='workout')throw Error('Chybí trénink v záloze.');
  return entries;
}
