const fs=require('node:fs'),assert=require('node:assert/strict'),ts=require('typescript');
const m={exports:{}};new Function('module','exports',ts.transpile(fs.readFileSync('lib/speakingCheck.ts','utf8'),{module:ts.ModuleKind.CommonJS}))(m,m.exports);
const {questionBank,chooseQuestions,audioFormat,validName}=m.exports;
assert.equal(questionBank.length,22);
for(const age of ['younger','older'])for(let seed=0;seed<30;seed++){const q=chooseQuestions(age,seed);assert.equal(q.length,10);assert.equal(new Set(q.map(x=>x.id)).size,10);assert.equal(q.filter(x=>x.image).length,2);assert(q.every(x=>x.group===age||x.group==='both'));}
for(const q of questionBank){assert(fs.statSync('public'+q.audio).size>1000);if(q.image)assert(fs.existsSync('public'+q.image));}
assert(!validName('<script>'));assert(!validName('   '));assert(validName('Test Child'));
assert.equal(audioFormat('audio/webm',new Uint8Array([26,69,223,163])),'webm');assert.equal(audioFormat('audio/webm',new Uint8Array([0,0,0,0])),null);
console.log('PASS: 60 age/seed selections; 22 marked-source prompts; audio/image assets; validation.');
