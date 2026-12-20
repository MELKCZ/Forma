import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import ts from 'typescript';
import {exercises} from '../apps/mobile/src/exercises.ts';

// Inspect the generated vector trees without mounting any Android views.
test('all exercise illustrations are distinct, finite and highlight a target',()=>{
  const src=readFileSync(new URL('../apps/mobile/src/Pose.tsx',import.meta.url),'utf8');
  const {outputText}=ts.transpileModule(src,{compilerOptions:{
    jsx:ts.JsxEmit.React,module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,
  }});
  const react={
    createElement:(tag,props,...children)=>({tag,props,children}),
    memo:fn=>fn, useMemo:fn=>fn(), useId:()=>'preview',
  };
  const exports={};
  runInNewContext(outputText,{exports,require:id=>{
    if(id==='./exercises')return {exercises};
    if(id==='react')return {default:react,...react};
    if(id==='react-native-svg'||id==='react-native')return new Proxy({},{get:(_,key)=>String(key)});
    throw Error(id);
  }});
  const drawings=new Set();
  for(const exercise of exercises){
    const tree=exports.default({exercise,height:160});
    const svg=JSON.stringify(tree);
    assert.ok(!/NaN|Infinity|undefined/.test(svg),exercise.name);
    assert.ok(svg.includes('url(#primary'),exercise.name);
    assert.ok(!drawings.has(svg),exercise.name);
    drawings.add(svg);
  }
});
