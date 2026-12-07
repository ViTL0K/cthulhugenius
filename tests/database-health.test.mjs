import {test} from 'node:test';
import assert from 'node:assert/strict';
import worker from '../worker.mjs';
import {databaseErrorCode,safeDatabaseDetail} from '../database-errors.mjs';
const request=()=>new Request('https://portal.test/api/site-health');
test('health probes a bounded table query without returning account records',async()=>{
 const DB={prepare(sql){assert.equal(sql,'SELECT 1 AS ok FROM site_users LIMIT 1');return {first:async()=>({ok:1})};}};const r=await worker.fetch(request(),{DB});assert.equal(r.status,200);assert.deepEqual(await r.json(),{ok:true,component:'database'});assert.equal(r.headers.get('Cache-Control'),'no-store');
});
test('D1 daily limits in nested provider errors have a reset time without exposing raw error text',async()=>{
 for(const type of ['read','write']){const message="Your account has exceeded D1's free tier daily row "+type+" limit. Upgrade to a paid plan or wait until tomorrow (midnight UTC) to continue.";const error=new Error('D1_ERROR',{cause:new Error(message)});const r=await worker.fetch(request(),{DB:{prepare(){return {async first(){throw error;}};}}});const body=await r.json();assert.equal(body.code,'DATABASE_DAILY_'+type.toUpperCase()+'_LIMIT');assert.equal(r.status,503);assert.ok(Date.parse(body.retry_at)>Date.now());assert.equal(body.detail,undefined);}
});
test('missing bindings and unknown provider faults are diagnosed without SQL or private values',async()=>{
 const missing=await worker.fetch(request(),{});assert.equal((await missing.json()).code,'DATABASE_BINDING_MISSING');const detail=safeDatabaseDetail(Error("Unexpected failure alice@example.com https://secret.example/token SELECT * FROM users WHERE id='private'"));assert.ok(!detail.includes('alice@example.com'));assert.ok(!detail.includes('private'));assert.ok(!detail.includes('secret.example'));assert.equal(databaseErrorCode(Error('D1 DB is overloaded. Too many requests queued.')),'DATABASE_BUSY');
});
