import { useMemo } from 'react';
import {Pressable,Text,View} from 'react-native';
import type {ScreenProps,Draft} from '@forma/domain';
import {summary} from '@forma/domain/journal';
import { useApp } from './AppContext';
import { AppIcon, type IconName } from './icons';
const foods: [number,string,...number[]][]=[
 [175167,'Losos atlantský · chovaný',208,20.42,0,13.42,9,11,0.36,27,240,0.34],
 [171287,'Vejce · bez skořápky',143,12.56,0.72,9.51,56,2,1.29,12,198,1.75],
 [171077,'Kuřecí prsa · bez kůže',120,22.5,0,2.62,5,0,0.68,28,213,0.37],
 [171265,'Plnotučné mléko · s přidaným D',61,3.15,4.8,3.25,113,1.3,0.37,10,84,0.03],
 [173418,'Čerstvý smetanový sýr',350,6.15,5.52,34.44,97,0,0.5,9,107,0.11]
];
const nutrients: readonly [
  'vitaminD' | 'zinc' | 'magnesium' | 'phosphorus' | 'iron',
  string,
  string,
  IconName,
  string,
][] = [
  ['vitaminD', 'Vitamin D', 'µg', 'sun', '#FBBF24'],
  ['zinc', 'Zinek', 'mg', 'zinc', '#4ECDC4'],
  ['magnesium', 'Hořčík', 'mg', 'magnesium', '#A78BFA'],
  ['phosphorus', 'Fosfor', 'mg', 'phosphorus', '#FB923C'],
  ['iron', 'Železo', 'mg', 'iron', '#F87171'],
];
export default function Nutrition({entries,add}:ScreenProps){
 const { theme } = useApp();
 const muted={color:theme.textMuted,fontSize:13,lineHeight:19};
 return <View style={{backgroundColor:theme.surfaceSubtle,borderWidth:1,borderColor:theme.border,padding:14,borderRadius:16,gap:10}}>
 <Text style={{color:theme.text,fontSize:17,fontWeight:'800'}}>Živiny pro tělo</Text>
 <Text style={muted}>Dnešní součet. Vpravo je počet jídel s vyplněným údajem.</Text>
 {nutrients.map(([key,label,unit,icon,color])=>{const s=summary(entries,key);const col=key==='vitaminD'?theme.warn:color;return <View key={key} style={{flexDirection:'row',gap:12,alignItems:'center'}}>
  <View style={{width:28,height:28,borderRadius:8,alignItems:'center',justifyContent:'center',backgroundColor:col+'1F',borderWidth:1,borderColor:col+'55'}}>
    <AppIcon name={icon} size={15} color={col}/>
  </View>
  <Text style={{color:theme.text,flex:1,fontSize:14,fontWeight:'600'}}>{label}</Text><Text style={{color:theme.accent,fontWeight:'700',fontVariant:['tabular-nums']}}>{s.value===undefined?'—':s.value.toLocaleString('cs-CZ',{maximumFractionDigits:2})+' '+unit}</Text><Text style={muted}>{s.known}/{s.count}</Text>
 </View>})}
 <Text style={{color:theme.text,fontSize:16,fontWeight:'800',marginTop:6}}>Přidat surovinu</Text>
 <Text style={muted}>Orientační hodnoty USDA FoodData Central na 100 g jedlé části. Maso, ryba a vejce se váží před tepelnou úpravou. U mléka ověř obohacení na etiketě.</Text>
 {foods.map(([id,name,kcal,protein,carbs,fat,calcium,vitaminD,zinc,magnesium,phosphorus,iron])=>{
 const draft:Draft={kind:'food',name,kcal,protein,carbs,fat,calcium,vitaminD,zinc,magnesium,phosphorus,iron,qty:100,unit:'g',source:'USDA FDC '+id};
 return <Pressable key={id} style={{flexDirection:'row',alignItems:'center',minHeight:54,borderTopWidth:1,borderColor:theme.borderSubtle,paddingTop:8,gap:8}} onPress={()=>add('food',draft)}>
 <View style={{flex:1}}><Text style={{color:theme.text,fontSize:14.5,fontWeight:'700'}}>{name}</Text><Text style={muted}>{protein.toLocaleString('cs-CZ')} g bílkovin · {calcium} mg Ca · {vitaminD.toLocaleString('cs-CZ')} µg D</Text></View><AppIcon name="plus" size={20} color={theme.accent} strokeWidth={2.5}/></Pressable>})}
 </View>
}
