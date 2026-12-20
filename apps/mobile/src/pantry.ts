import type {IngId} from './recipeData';
export function consume(stock:Partial<Record<IngId,number>>,items:[IngId,number][],mult:number){
 if(!Number.isFinite(mult)||mult<=0)return null;
 const next={...stock};
 for(const [id,g] of items){
   const left=(next[id]??0)-Math.round(g*mult);
   if(!Number.isFinite(left)||left<0)return null;
   if(left===0)delete next[id];else next[id]=left;
 }
 return next;
}
