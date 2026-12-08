import {test} from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8'),html=read('public/migration/index.html');
function engine(integer){const window={};const context=vm.createContext({window});vm.runInContext(read('public/check-random.js'),context);vm.runInContext(html.slice(html.indexOf('  function classifyRoll('),html.indexOf('  const rollCheckValue=')),context);return {roll:window.createCheckRandom({integer,classify:context.classifyRoll}),classify:context.classifyRoll};}
test('weighted checks favor regular success and keep extreme and critical outcomes rare',()=>{
 let seed=987654321;const integer=n=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return Math.floor(seed/2**32*n)+1;};const {roll,classify}=engine(integer),counts={};
 for(let i=0;i<100000;i++){const value=roll(59);assert.ok(value>=1&&value<=100);const outcome=classify(value,59);counts[outcome]=(counts[outcome]||0)+1;}
 for(const [name,expected]of Object.entries({regular:.55,hard:.15,extreme:.04,critical:.005,failure:.25,fumble:.005}))assert.ok(Math.abs(counts[name]/100000-expected)<.006,`${name}: ${counts[name]}`);
});
test('small random discounts stay in the chosen outcome and within 1–100',()=>{
 for(const [adjustment,expected]of [[1,49],[2,54],[3,59]]){const inputs=[1,30,adjustment],{roll,classify}=engine(n=>{const v=inputs.shift();assert.ok(v>=1&&v<=n);return v;});assert.equal(roll(59),expected);assert.equal(classify(expected,59),'regular');}
 for(const target of [0,1,2,5,49,50,99,100])for(const choose of [n=>1,n=>n]){const value=engine(choose).roll(target);assert.ok(Number.isInteger(value)&&value>=1&&value<=100);}
});
test('sheet and quick checks share weighted sampling; plain dice remain uniform',()=>{
 assert.match(html,/makeCheckRoll\(skill,rollCheckValue\(target\),target\)/);assert.match(html,/const result=rollCheckValue\(target\);\s*const roll=makeCheckRoll\(name,result,target/);assert.match(html,/Array.from\(\{length:count\},\(\)=>rollDie\(sides\)\)/);
});
