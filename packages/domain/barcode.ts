import type {Draft} from './index';

export function normalize(raw:string,type:string|number){
 let code=raw.trim();
 if(!/^(?:\d{8}|\d{12,14})$/.test(code))throw Error('Zadej 8, 12, 13 nebo 14 číslic.');
 // Android ML Kit also sends numeric format identifiers through Expo's event bridge.
 if(String(type)==='1024'||String(type).toLowerCase().replace(/[-_]/g,'')==='upce'){
   if(!/^[01]\d{7}$/.test(code))throw Error('Neplatný UPC-E.');
   const [n,a,b,c,d,e,f,k]=code;
   code=n+(+f<3?a+b+f+'0000'+c+d+e:f==='3'?a+b+c+'00000'+d+e:f==='4'?a+b+c+d+'00000'+e:a+b+c+d+e+'0000'+f)+k;
 }
 const sum=Array.from(code).reverse().reduce((s,c,i)=>s+Number(c)*(i%2?3:1),0);
 if(sum%10!==0||/^0+$/.test(code))throw Error('Nesouhlasí kontrolní číslice. Zkus kód znovu.');
 return code;
}
export function fromOff(code:string,data:any):Draft{
 const p=data?.product;
 if(data?.status!=='success'||String(p?.code??'').padStart(14,'0')!==code.padStart(14,'0'))throw Error('Nesouhlasí identita produktu.');
 const a=p.nutrition?.aggregated_set;
 function nutrient(key:string,unit:string){
   if(!['100g','100ml'].includes(a?.per))return;
   const n=a.nutrients?.[key];
   if(typeof n?.value!=='number'||n.value<0||(n.modifier&&n.modifier!=='='))return;
   if(n.unit===unit)return n.value;
   const scale:Record<string,number>={g:1e6,mg:1e3,'µg':1,ug:1,'μg':1};
   if(scale[n.unit]&&scale[unit])return Math.round(n.value*scale[n.unit]/scale[unit]*1000)/1000;
 }
 return {kind:'food',barcode:code,name:String(p.product_name_cs||p.product_name||p.brands||'').slice(0,96),qty:100,
  brand:typeof p.brands==='string'&&p.brands.split(',')[0]?.trim()?p.brands.split(',')[0].trim().slice(0,64):undefined,
  pack:typeof p.quantity==='string'&&p.quantity.trim()?p.quantity.trim().slice(0,40):undefined,
  unit:a?.per==='100ml'?'ml':a?.per==='100g'?'g':undefined,
  source:'Open Food Facts · '+new Date().toLocaleDateString('cs-CZ'),
  image:productImage(p.image_front_small_url||p.image_front_url),
  fiber:nutrient('fiber','g'),sugars:nutrient('sugars','g'),salt:nutrient('salt','g'),saturated:nutrient('saturated-fat','g'),
  ingredients:String(p.ingredients_text_cs||p.ingredients_text||'').slice(0,3000),
  nova:[1,2,3,4].includes(+p.nova_group)?+p.nova_group:undefined,
  kcal:nutrient('energy-kcal','kcal'),protein:nutrient('proteins','g'),fat:nutrient('fat','g'),carbs:nutrient('carbohydrates','g'),
  calcium:nutrient('calcium','mg'),magnesium:nutrient('magnesium','mg'),zinc:nutrient('zinc','mg'),iron:nutrient('iron','mg'),
  phosphorus:nutrient('phosphorus','mg'),vitaminD:nutrient('vitamin-d','µg')};
}
export function productImage(url:unknown){
 return typeof url==='string' && /^https:\/\/images\.openfoodfacts\.org\/images\/products\/[\w./-]+$/.test(url)?url:undefined;
}
export function foodPhoto(url:unknown){
 if(typeof url!=='string')return undefined;
 if(/^https:\/\/images\.openfoodfacts\.org\/images\/products\/[\w./-]+$/.test(url))return url;
 if(/^https:\/\/www\.themealdb\.com\/images\/(?:media\/meals|ingredients)\/[\w.%/-]+$/.test(url))return url;
 return undefined;
}
