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
 await google({sub:'brand-new-google',email:'brand-new@example.com',email_verified:true,name:'Alice'},async()=>{const r=await worker.fetch(callback(),authEnv(f,db));assert.equal(r.status,503);const body=await r.json();assert.equal(body.stage,'d1-account-create');assert.ok(!JSON.stringify(body).includes('private database error'));assert.doesNotMatch(r.headers.get('Set-Cookie'),/__Host-poklik-session=/);});assert.equal(f.DB.db.prepare('SELECT COUNT(*) AS n FROM site_sessions').get().n,before);
});

test('existing Google account signs in even when account inserts would fail, without changing its identity',async()=>{
 const f=setup(),queries=[];const db={prepare(sql){queries.push(sql);if(/INSERT INTO site_users|UPDATE site_users/.test(sql))throw Error('Account write should not be attempted');return f.DB.prepare(sql);},batch:statements=>f.DB.batch(statements)};
 await google({sub:'google-alice',email:'alice@example.com',email_verified:true,name:'Different Google name'},async()=>{const r=await worker.fetch(callback(),authEnv(f,db));assert.equal(r.status,303);});assert.equal(f.DB.db.prepare("SELECT id FROM site_users WHERE google_subject='google-alice'").get().id,'alice');assert.equal(f.DB.db.prepare('SELECT COUNT(*) AS n FROM site_users').get().n,4);
});
test('legacy schema without a Google-subject unique index works for both returning and new accounts',async()=>{
 const {DatabaseSync}=await import('node:sqlite'),{readFileSync}=await import('node:fs');const f=setup();f.DB.db=new DatabaseSync(':memory:');f.DB.db.exec(readFileSync(new URL('../schema.sql',import.meta.url),'utf8').replace('google_subject TEXT NOT NULL UNIQUE','google_subject TEXT NOT NULL'));f.DB.db.prepare('INSERT INTO site_users(id,google_subject,email,display_name) VALUES(?,?,?,?)').run('existing','legacy-google','legacy@example.com','Збережене ім’я');
 assert.throws(()=>f.DB.db.prepare("INSERT INTO site_users(id,google_subject,email,display_name) VALUES('x','legacy-google','legacy@example.com','X') ON CONFLICT(google_subject) DO UPDATE SET email=excluded.email").run(),/ON CONFLICT clause does not match/);
 for(const profile of [{sub:'legacy-google',email:'legacy@example.com',email_verified:true,name:'Google'},{sub:'new-google',email:'new@example.com',email_verified:true,name:'New'}])await google(profile,async()=>{assert.equal((await worker.fetch(callback(),authEnv(f))).status,303);assert.equal((await worker.fetch(callback(),authEnv(f))).status,303);});
 assert.equal(f.DB.db.prepare('SELECT COUNT(*) AS n FROM site_users').get().n,2);assert.equal(f.DB.db.prepare("SELECT display_name FROM site_users WHERE id='existing'").get().display_name,'Збережене ім’я');
});
test('a concurrent creation recovers only by the verified Google subject, never by email',async()=>{
 const f=setup();let race=true;const db={prepare(sql){if(sql.startsWith('INSERT INTO site_users'))return {bind(id,subject,email,name){this.values=[id,subject,email,name];return this;},async run(){if(race){race=false;f.DB.db.prepare('INSERT INTO site_users(id,google_subject,email,display_name) VALUES(?,?,?,?)').run(...this.values);throw Error('UNIQUE constraint failed: site_users.google_subject');}}};return f.DB.prepare(sql);},batch:statements=>f.DB.batch(statements)};
 await google({sub:'racing-google',email:'race@example.com',email_verified:true,name:'New'},async()=>assert.equal((await worker.fetch(callback(),authEnv(f,db))).status,303));assert.equal(f.DB.db.prepare("SELECT COUNT(*) AS n FROM site_users WHERE google_subject='racing-google'").get().n,1);
 const blocked={prepare(sql){if(sql.startsWith('INSERT INTO site_users'))return {bind(){return this;},async run(){throw Error('UNIQUE constraint failed: private email');}};return f.DB.prepare(sql);},batch:statements=>f.DB.batch(statements)};
 const before=f.DB.db.prepare('SELECT COUNT(*) AS n FROM site_sessions').get().n;
 await google({sub:'different-verified-subject',email:'alice@example.com',email_verified:true,name:'Imposter'},async()=>{const r=await worker.fetch(callback(),authEnv(f,blocked));assert.equal(r.status,503);const body=await r.json();assert.equal(body.code,'ACCOUNT_UNIQUE_CONSTRAINT');assert.ok(!JSON.stringify(body).includes('private email'));});assert.equal(f.DB.db.prepare('SELECT COUNT(*) AS n FROM site_sessions').get().n,before);
});
test('unverified profiles and expired OAuth state never reach the account database',async()=>{
 const f=setup(),db={prepare(){assert.fail('Unverified login accessed the database');}};
 await google({sub:'google-alice',email:'alice@example.com',email_verified:false,name:'Alice'},async()=>assert.equal((await worker.fetch(callback(),authEnv(f,db))).status,503));
 const bad=new Request(origin+'/api/migration/auth/google/callback?state=wrong&code=test',{headers:{Cookie:'__Host-poklik-oauth='+oauthState+'.'+verifier}});const r=await worker.fetch(bad,authEnv(f,db));assert.equal(r.status,303);assert.match(r.headers.get('Location'),/signin=expired/);
});

test('a daily D1 limit returns users to a readable login notice with the reset time and no session',async()=>{
 const f=setup(),db={prepare(){return {bind(){return this;},async all(){throw new Error("Your account has exceeded D1's free tier daily row read limit. Upgrade to a paid plan or wait until tomorrow (midnight UTC) to continue.");}};}};
 await google({sub:'google-alice',email:'alice@example.com',email_verified:true,name:'Alice'},async()=>{const r=await worker.fetch(callback(),authEnv(f,db));assert.equal(r.status,303);const target=new URL(r.headers.get('Location'),origin);assert.equal(target.pathname,'/migration/');assert.equal(target.searchParams.get('signin'),'database-limit');assert.ok(Date.parse(target.searchParams.get('retry_at'))>Date.now());assert.doesNotMatch(r.headers.get('Set-Cookie'),/__Host-poklik-session=/);});
});
