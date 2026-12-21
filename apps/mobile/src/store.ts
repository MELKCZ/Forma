import { exerciseName } from './exercises';
import * as SQLite from 'expo-sqlite';
import * as SecureStore from 'expo-secure-store';
import * as Crypto from 'expo-crypto';
import type {Draft,Entry} from '@forma/domain';
import type {SyncRow} from '@forma/domain/cloudSync';
import {validate,checkImport} from '@forma/domain/journal';

const keyName='forma.db.key.v1';
const RECONNECT_ERR_RE=/NullPointerException|AccessClosedResource|NativeDatabase|closed/i;

async function openAndUnlock(key:string):Promise<SQLite.SQLiteDatabase>{
  const conn=await SQLite.openDatabaseAsync('forma.db',{useNewConnection:true});
  try{
    await conn.execAsync("PRAGMA key = \"x'"+key+"'\";");
    const cipher=await conn.getFirstAsync('PRAGMA cipher_version');
    if(!cipher)throw Error('Šifrování není dostupné.');
    await conn.execAsync('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;');
    return conn;
  }catch(err){
    await conn.closeAsync().catch(()=>{});
    throw err;
  }
}

async function runTx(conn:SQLite.SQLiteDatabase,fn:()=>Promise<void>):Promise<void>{
  await conn.execAsync('BEGIN');
  try{
    await fn();
    await conn.execAsync('COMMIT');
  }catch(err){
    await conn.execAsync('ROLLBACK').catch(()=>{});
    throw err;
  }
}

export async function openJournal(){
  let key=await SecureStore.getItemAsync(keyName);
  if(!key){
    key=await (await Crypto.AESEncryptionKey.generate(256)).encoded('hex');
    await SecureStore.setItemAsync(keyName,key);
  }
  if(!/^[a-f0-9]{64}$/i.test(key))throw Error('Chybí klíč k deníku.');
  const verifiedKey=key;
  let db=await openAndUnlock(verifiedKey);
  const version=await db.getFirstAsync<{user_version:number}>('PRAGMA user_version');
  if(!version||version.user_version>1)throw Error('Nepodporovaná verze.');
  if(version.user_version===0)await runTx(db,async()=>{
    await db.execAsync(`
      CREATE TABLE journal(id TEXT PRIMARY KEY NOT NULL, day TEXT NOT NULL, kind TEXT NOT NULL,
        created INTEGER NOT NULL, body TEXT NOT NULL, revision INTEGER NOT NULL DEFAULT 1, deleted INTEGER);
      CREATE INDEX journal_day ON journal(day,created) WHERE deleted IS NULL;
      CREATE TABLE history(seq INTEGER PRIMARY KEY, entity TEXT NOT NULL REFERENCES journal(id),
        version INTEGER NOT NULL, body TEXT NOT NULL, deleted INTEGER, UNIQUE(entity,version));
      PRAGMA user_version=1;
    `);
  });
  let tail=Promise.resolve();
  function serial<T>(run:()=>Promise<T>){
    const task=tail.then(run);
    tail=task.then(()=>{},()=>{});
    return task;
  }
  async function withDb<T>(fn:(conn:SQLite.SQLiteDatabase)=>Promise<T>):Promise<T>{
    try{
      return await fn(db);
    }catch(err){
      const msg=err instanceof Error?err.message:String(err);
      if(!RECONNECT_ERR_RE.test(msg))throw err;
      await db.closeAsync().catch(()=>{});
      db=await openAndUnlock(verifiedKey);
      return await fn(db);
    }
  }
  async function remember(conn:SQLite.SQLiteDatabase,id:string){
    await conn.runAsync('INSERT INTO history(entity,version,body,deleted) SELECT id,revision,body,deleted FROM journal WHERE id=?',id);
  }
  async function record(conn:SQLite.SQLiteDatabase,e:Entry){
    await conn.runAsync(`INSERT INTO journal(id,day,kind,created,body) VALUES(?,?,?,?,?)
      ON CONFLICT(id) DO UPDATE SET body=excluded.body,revision=revision+1, deleted=NULL`,
      e.id,e.day,e.kind,e.created,JSON.stringify(e));
    await remember(conn,e.id);
  }
  return {
    list:()=>serial(()=>withDb(async(conn)=>(await conn.getAllAsync<{body:string}>('SELECT body FROM journal WHERE deleted IS NULL ORDER BY created DESC,id')).map(r=>{
      const entry = JSON.parse(r.body) as Entry;
      if(entry.kind === 'set') entry.name = exerciseName(entry.name);
      if(entry.moves) entry.moves = entry.moves.map(exerciseName);
      return entry;
    }))),
    save:(day:string,draft:Draft)=>serial(async()=>{
      validate(draft);
      const newId=draft.id??Crypto.randomUUID();
      return withDb(async(conn)=>{
        let working=draft;
        if(working.kind==='planner'&&!working.id){
          const existing=await conn.getFirstAsync<{id:string}>("SELECT id FROM journal WHERE kind='planner' AND json_extract(body,'$.name')=? AND deleted IS NULL LIMIT 1",working.name);
          if(existing)working={...working,id:existing.id};
        }
        const old=working.id?await conn.getFirstAsync<{body:string}>('SELECT body FROM journal WHERE id=? AND deleted IS NULL',working.id):null;
        const prev:Entry|undefined=old?JSON.parse(old.body):undefined;
        if(working.id&&(!prev||prev.kind!==working.kind))throw Error('Záznam už není dostupný.');
        if(working.session&&!(await conn.getFirstAsync("SELECT id FROM journal WHERE id=? AND kind='workout' AND deleted IS NULL",working.session)))throw Error('Trénink se nenašel.');
        const now=Date.now();
        const entry:Entry={...working,id:prev?.id??newId,day:prev?.day??day,created:prev?.created??now,updated:now,
          zone:prev?.zone??Intl.DateTimeFormat().resolvedOptions().timeZone,offset:prev?.offset??-new Date().getTimezoneOffset()};
        await runTx(conn,()=>record(conn,entry));
        return entry;
      });
    }),
    remove:(id:string)=>serial(()=>withDb((conn)=>runTx(conn,async()=>{
      const linked=await conn.getFirstAsync("SELECT id FROM journal WHERE deleted IS NULL AND json_extract(body,'$.session')=?",id);
      if(linked)throw Error('Nejdřív odstraň série tohoto tréninku.');
      const result=await conn.runAsync('UPDATE journal SET deleted=?,revision=revision+1 WHERE id=? AND deleted IS NULL',Date.now(),id);
      if(result.changes)await remember(conn,id);
    }))),
    restore:(entries:Entry[])=>serial(()=>withDb((conn)=>runTx(conn,async()=>{
      checkImport(entries);
      if(await conn.getFirstAsync('SELECT id FROM journal WHERE deleted IS NULL LIMIT 1'))throw Error('Obnova vyžaduje prázdný deník.');
      for(const entry of entries)await record(conn,entry);
    }))),
    listRawForSync:():Promise<SyncRow[]>=>serial(()=>withDb(async(conn)=>{
      const rows=await conn.getAllAsync<{id:string;day:string;kind:string;created:number;body:string;deleted:number|null;revision:number}>(
        'SELECT id,day,kind,created,body,deleted,revision FROM journal',
      );
      return rows.map((r)=>{
        let updated=r.deleted??r.created;
        try{
          const parsed=JSON.parse(r.body) as {updated?:unknown};
          if(typeof parsed?.updated==='number'&&Number.isFinite(parsed.updated)){
            updated=r.deleted!==null?Math.max(parsed.updated,r.deleted):parsed.updated;
          }
        }catch{
          // fallback to created/deleted
        }
        return {
          id:r.id,
          day:r.day,
          kind:r.kind,
          created:r.created,
          updated:Math.round(updated),
          body:r.body,
          deleted:r.deleted,
          revision:r.revision,
        };
      });
    })),
    applyRemoteRows:(rows:readonly SyncRow[]):Promise<number>=>serial(()=>withDb(async(conn)=>{
      let applied=0;
      await runTx(conn,async()=>{
        for(const row of rows){
          if(!row||!row.id||!row.body)continue;
          const cur=await conn.getFirstAsync<{body:string;created:number;deleted:number|null}>(
            'SELECT body,created,deleted FROM journal WHERE id=?',
            row.id,
          );
          let curUpdated=-1;
          if(cur){
            curUpdated=cur.deleted??cur.created;
            try{
              const parsed=JSON.parse(cur.body) as {updated?:unknown};
              if(typeof parsed?.updated==='number'&&Number.isFinite(parsed.updated)){
                curUpdated=cur.deleted!==null?Math.max(parsed.updated,cur.deleted):parsed.updated;
              }
            }catch{
              // ignore
            }
            if(row.updated<curUpdated)continue;
            if(row.updated===curUpdated&&!(row.deleted!==null&&cur.deleted===null))continue;
          }
          await conn.runAsync(
            `INSERT INTO journal(id,day,kind,created,body,deleted,revision) VALUES(?,?,?,?,?,?,1)
             ON CONFLICT(id) DO UPDATE SET day=excluded.day,kind=excluded.kind,body=excluded.body,deleted=excluded.deleted,revision=revision+1`,
            row.id,row.day,row.kind,row.created,row.body,row.deleted,
          );
          await remember(conn,row.id);
          applied+=1;
        }
      });
      return applied;
    })),
  };
}
export type Journal=Awaited<ReturnType<typeof openJournal>>;
