import {test} from 'node:test';
import assert from 'node:assert/strict';
import worker from '../worker.mjs';
import {setup,origin,game} from './library-helper.mjs';
const oauthState='s'.repeat(43),verifier='v'.repeat(43);
function callback(){return new Request(origin+'/api/migration/auth/google/callback?state='+oauthState+'&code=test',{headers:{Cookie:'__Host-poklik-oauth='+oauthState+'.'+verifier}});}
function authEnv(f,DB=f.DB){return {...f.env,DB,GOOGLE_CLIENT_ID:'test',GOOGLE_CLIENT_SECRET:'test',GOOGLE_REDIRECT_URI:origin+'/api/migration/auth/google/callback'};}
async function google(profile,fn){const saved=globalThis.fetch;globalThis.fetch=async url=>Response.json(String(url).includes('/token')?{access_token:'test-token'}:profile);try{return await fn();}finally{globalThis.fetch=saved;}}
function simpleD1(f){const sql=[];return {sql,prepare(query){sql.push(query);assert.doesNotMatch(query,/account_profiles|site_account_bans|RETURNING|CREATE TABLE/i);return f.DB.prepare(query);},batch:statements=>f.DB.batch(statements)};}
test('OAuth login uses simple D1 writes and preserves existing account, nickname, role and room',async()=>{
 const f=setup(),db=simpleD1(f);f.DB.db.prepare("UPDATE site_users SET display_name='Моє ім’я' WHERE id='keeper'").run();
 await google({sub:'google-keeper',email:'updated@example.com',email_verified:true,name:'Google name'},async()=>{
  for(let n=0;n<2;n++){const r=await worker.fetch(callback(),authEnv(f,db));assert.equal(r.status,303);assert.equal(r.headers.get('Location'),'/migration/');assert.match(r.headers.get('Set-Cookie'),/__Host-poklik-session=/);assert.match(r.headers.get('Set-Cookie'),/HttpOnly/);assert.equal(r.headers.get('Cache-Control'),'no-store');}
 });
 const user=f.DB.db.prepare("SELECT * FROM site_users WHERE google_subject='google-keeper'").get();assert.equal(user.id,'keeper');assert.equal(user.email,'updated@example.com');assert.equal(user.display_name,'Моє ім’я');assert.equal(f.DB.db.prepare('SELECT COUNT(*) AS n FROM site_users').get().n,4);assert.equal(f.DB.db.prepare("SELECT role FROM account_roles WHERE user_id='keeper'").get().role,'keeper');assert.ok(f.DB.db.prepare('SELECT 1 FROM game_members WHERE game_id=? AND user_id=?').get(game,'keeper'));
});
test('new verified Google account signs in without profile or ban table creation and can use its session',async()=>{
 const f=setup(),db=simpleD1(f);await google({sub:'new-google-user',email:'new@example.com',email_verified:true,name:'Новий гравець'},async()=>{
  const r=await worker.fetch(callback(),authEnv(f,db));assert.equal(r.status,303);const token=/__Host-poklik-session=([^;]+)/.exec(r.headers.get('Set-Cookie'))[1];const session=await worker.fetch(new Request(origin+'/api/migration/auth/session',{headers:{Cookie:'__Host-poklik-session='+token}}),authEnv(f,db));assert.equal(session.status,200);assert.equal((await session.json()).user.display_name,'Новий гравець');
 });assert.equal(f.DB.db.prepare('SELECT COUNT(*) AS n FROM site_users').get().n,5);
});
test('D1 account write failure cannot issue a session and reports its stage without leaking database details',async()=>{
 const f=setup();const before=f.DB.db.prepare('SELECT COUNT(*) AS n FROM site_sessions').get().n;const db={prepare(sql){if(sql.startsWith('INSERT INTO site_users'))return {bind(){return this;},async run(){throw Error('private database error');}};return f.DB.prepare(sql);},batch:statements=>f.DB.batch(statements)};
 await google({sub:'google-alice',email:'alice@example.com',email_verified:true,name:'Alice'},async()=>{const r=await worker.fetch(callback(),authEnv(f,db));assert.equal(r.status,503);const body=await r.json();assert.equal(body.stage,'d1-account-write');assert.ok(!JSON.stringify(body).includes('private database error'));assert.doesNotMatch(r.headers.get('Set-Cookie'),/__Host-poklik-session=/);});assert.equal(f.DB.db.prepare('SELECT COUNT(*) AS n FROM site_sessions').get().n,before);
});
