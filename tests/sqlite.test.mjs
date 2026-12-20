import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {test} from 'node:test';
import assert from 'node:assert/strict';
const src=readFileSync('apps/mobile/src/store.ts','utf8');
const schema=src.match(/CREATE TABLE journal[\s\S]*?PRAGMA user_version=1;/)[0];
const upsert=src.match(/INSERT INTO journal[\s\S]*?deleted=NULL/)[0];
const history=src.match(/INSERT INTO history[^']+/)[0];
test('schema and revision history preserve one row after rollback',()=>{
 const db=new DatabaseSync(':memory:');
 db.exec(schema);
 assert.equal(db.prepare('PRAGMA user_version').get().user_version,1);
 const save=db.prepare(upsert), log=db.prepare(history);
 for(const kg of [50,60,70]){
   db.exec('BEGIN');
   save.run('A','2026-12-18','set',12,JSON.stringify({kg}));
   log.run('A');
   db.exec(kg===70?'ROLLBACK':'COMMIT');
 }
 assert.equal(db.prepare('SELECT count(*) n FROM journal').get().n,1);
 assert.equal(db.prepare('SELECT count(*) n FROM history').get().n,2);
 assert.equal(JSON.parse(db.prepare('SELECT body FROM journal').get().body).kg,60);
 assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(),[]);
 db.close();
});
