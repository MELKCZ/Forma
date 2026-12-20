import {test} from 'node:test';
import assert from 'node:assert/strict';
import {normalize,fromOff} from '../packages/domain/barcode.ts';
import {summary,validate} from '../packages/domain/journal.ts';
test('EAN/UPC keeps leading zeros, expands UPC-E and rejects typos',()=>{
 for(const id of ['8593803224015','8593803614014','8593803225036','036000291452','96385074'])assert.equal(normalize(id,'manual'),id);
 assert.equal(normalize('04252614','upc_e'),'042100005264');
 assert.equal(normalize('04252614',1024),'042100005264');
 assert.equal(normalize('8593803224015',32),'8593803224015');
 assert.throws(()=>normalize('8593803224019','ean13'));
 assert.throws(()=>normalize('00000000','ean8'));
});
test('OFF 3.6 reads 100 ml, preserves NOVA unknown, scales minerals and avoids fake zeros',()=>{
 const code='8593803224015';
 const data={status:'success',product:{code,product_name:'Mléko',nutrition:{aggregated_set:{per:'100ml',nutrients:{proteins:{value:3.2,unit:'g'},'energy-kcal':{value:64,unit:'kcal'},zinc:{value:0.0004,unit:'g'},iron:{value:0,unit:'mg'},calcium:{modifier:'<',value:1,unit:'mg'}}}}}};
 const food=fromOff(code,data);
 validate(food);
 assert.equal(food.unit,'ml'); assert.equal(food.kcal,64); assert.equal(food.nova,undefined);
 assert.equal(food.calcium,undefined); assert.equal(food.iron,0);
 const entries=[{...food,qty:250}];
 assert.equal(summary(entries,'protein').value,8);
 assert.equal(summary(entries,'zinc').value,1);
 assert.throws(()=>fromOff('8593803614014',data));
 data.product.nutrition.aggregated_set.per='serving';
 assert.equal(fromOff(code,data).protein,undefined);
});
test('mobility stores duration separately from strength work',()=>{
 validate({name:'Postoj u zdi',kind:'mobility',value:60});
 assert.throws(()=>validate({name:'Postoj u zdi',kind:'mobility',value:0}));
});
