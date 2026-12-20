import test from 'node:test';
import assert from 'node:assert/strict';
import {RECIPES,INGS} from '../packages/domain/recipes.ts';
import {consume} from '../apps/mobile/src/pantry.ts';
import {validate,summary} from '../packages/domain/journal.ts';
import {fromOff,productImage} from '../packages/domain/barcode.ts';

test('cooking is atomic across ingredients, honors portions and never changes the original pantry',()=>{
 for(const r of RECIPES){
   const pantry=Object.fromEntries(r.items.map(([id,g])=>[id,g*2]));
   const snapshot={...pantry};
   const after=consume(pantry,r.items,1);
   for(const [id,g] of r.items){assert.ok(INGS[id]);assert.equal(after[id],g)}
   assert.deepEqual(consume(after,r.items,1),{});
   assert.equal(consume(after,r.items,2),null);
   assert.deepEqual(pantry,snapshot);
 }
});
test('OFF portion totals scale without changing the product label',()=>{
 const code='3017620422003';
 const d=fromOff(code,{status:'success',product:{code,product_name:'Test',nutrition:{aggregated_set:{per:'100ml',nutrients:{
  'energy-kcal':{unit:'kcal',value:88},proteins:{unit:'g',value:3.2},sugars:{unit:'g',value:5},salt:{unit:'mg',value:50}
 }}}}});
 assert.equal(d.salt,0.05);assert.equal(d.sugars,5);
 assert.equal(d.unit,'ml'); assert.equal(summary([{...d,qty:250}],'protein').value,8);
 assert.equal(summary([{...d,qty:250}],'kcal').value,220);
 assert.equal(d.protein,3.2);
 assert.equal(productImage('file:///secret'),undefined);
 assert.ok(productImage('https://images.openfoodfacts.org/images/products/301/762/042/2003/front_en.879.200.jpg'));
});
test('new set types keep the same weight and repetition validation',()=>{
 for(const setType of ['left','right','negative']){
  const d={kind:'set',name:'Curl',setType,kg:10,reps:8};
  validate(d);assert.throws(()=>validate({...d,reps:0}));
 }
});
