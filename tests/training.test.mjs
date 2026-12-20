import test from 'node:test';
import assert from 'node:assert/strict';
import {estimate,isDualDumbbellExercise,series,weightMultiplier} from '../packages/domain/prediction.ts';
import {exercises,templates,muscles} from '../apps/mobile/src/exercises.ts';
import {validate} from '../packages/domain/journal.ts';
import {exerciseName} from '../apps/mobile/src/exercises.ts';
import {workoutMessage,readWorkout} from '../apps/mobile/src/workoutShare.ts';
test('English titles retain existing journal links',()=>{
 assert.equal(new Set(exercises.map(x=>x.name)).size,exercises.length);
 for(const ex of exercises)assert.equal(exerciseName(ex.legacy),ex.name);
 assert.equal(exerciseName('Vlastní cvik'),'Vlastní cvik');
});
test('friend workout keeps order, excludes results and rejects malformed messages',()=>{
 const moves=['Bench Press','Výpady'];
 const msg=workoutMessage('Push',moves,'42 min',()=>['90 kg × 3']);
 assert.deepEqual(readWorkout(msg.replaceAll('\n','\r\n')),{name:'Push',moves});
 assert.equal(readWorkout('Forma • Test'),null);
 assert.equal(readWorkout('Forma • Test\n◆ '+'x'.repeat(97)),null);
 assert.equal(readWorkout('Bla\n◆ Test'),null);
});
test('template links, exercise technique and map labels',()=>{
 assert.ok(exercises.length>=40);
 for(const item of templates){
  validate({...item,kind:'template'});
  for(const name of item.moves)assert.ok(exercises.some(e=>e.name===name),name);
 }
 for(const ex of exercises){
  assert.ok(ex.steps.length>=2&&ex.primary.length);
  for(const muscle of [...ex.primary,...ex.secondary])assert.ok(muscles[muscle]);
 }
});
test('duration instead of reps, working set constraints',()=>{
 const s={name:'Kolo',kind:'set',setType:'cardio',seconds:1200,km:8};
 validate(s);
 assert.throws(()=>validate({...s,seconds:0}));
 assert.throws(()=>validate({...s,setType:'normal'}));
 validate({...s,setType:'timed',km:undefined});
});
test('training volume and e1RM ignore warmup and future',()=>{
 const s={name:'Bench',day:'2026-04-04',kind:'set',kg:60,reps:5,rpe:10};
 const stats=series([s,{...s,setType:'warmup',kg:100},{...s,day:'2026-04-17',kg:150}], '2026-04-06');
 assert.deepEqual(stats.loads,[300]);
 assert.deepEqual(stats.lifts[0].values,[70]);
});
test('forecast abstains on sparse and flat samples',()=>{
 assert.equal(estimate([5,6]),undefined);
 assert.equal(estimate(Array(9).fill(5)).next,undefined);
 assert.equal(estimate([1,2,3,4,5,6,7]).next,8);
});
test('dual-dumbbell exercises multiply volume by 2 while unilateral and barbell stay 1',()=>{
 assert.equal(isDualDumbbellExercise('Incline Dumbbell Press'),true);
 assert.equal(isDualDumbbellExercise('Dumbbell Lateral Raise'),true);
 assert.equal(isDualDumbbellExercise('One-Arm Dumbbell Row'),false);
 assert.equal(isDualDumbbellExercise('Bench Press'),false);
 assert.equal(weightMultiplier('Dumbbell Hammer Curl'),2);
 assert.equal(weightMultiplier('One-Arm Dumbbell Row'),1);
 const s={name:'Incline Dumbbell Press',day:'2026-04-04',kind:'set',kg:20,reps:10,rpe:9};
 const stats=series([s],'2026-04-06');
 assert.deepEqual(stats.loads,[400]);
});
