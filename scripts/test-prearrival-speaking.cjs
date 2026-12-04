const fs=require('node:fs'),assert=require('node:assert/strict'),ts=require('typescript');
const m={exports:{}};new Function('module','exports',ts.transpile(fs.readFileSync('lib/speakingCheck.ts','utf8'),{module:ts.ModuleKind.CommonJS}))(m,m.exports);
const {questionBank,chooseQuestions,audioFormat,validName,isSpeakingAge,speakingAgeBand,speakingTopic}=m.exports;
const markedIds=[
  'home','home-like','home-important','travel-favorite','travel-least',
  'weekday','study-tools','smartphones',
  ...['tiptoe','melt','drip','blunt','portable','whisk'].map(word=>'explain-'+word),
  ...['bunch','bite','stir','stale','shrink','fray'].map(word=>'sentence-'+word),
  'compare','lost-mom',
];
assert.deepEqual(questionBank.map(q=>q.id),markedIds);
const reachableIds=new Set();
for(const age of ['younger','older'])for(let seed=0;seed<6;seed++){
  for(const q of chooseQuestions(age,seed)) reachableIds.add(q.id);
}
assert.deepEqual(reachableIds,new Set(markedIds));
for(const id of ['home','home-like','home-important'])assert.equal(speakingTopic(id),'Topic 1 · Home & Accommodation');
assert.equal(speakingTopic('travel-favorite'),'Travel Experiences');
assert.equal(speakingTopic('smartphones'),'Weekdays & Technology');
assert.equal(speakingTopic('compare'),undefined);
const compare=questionBank.find(q=>q.id==='compare');
assert.equal(compare.prompt,'Please describe the differences between the two pictures in English.');
assert.equal(compare.audio,'/speaking-check/audio/compare-en-v2.mp3');
const scenario=questionBank.find(q=>q.id==='lost-mom');
assert.match(scenario.prompt,/amusement park/);
assert.match(scenario.prompt,/ask them to help you find your mother/);
assert.equal(scenario.audio,'/speaking-check/audio/lost-mom-en-v2.mp3');
assert(questionBank.every(q=>!('ko' in q)&&!('koAudio' in q)));
for(const age of ['younger','older'])for(let seed=0;seed<30;seed++){const q=chooseQuestions(age,seed);assert.equal(q.length,10);assert.equal(new Set(q.map(x=>x.id)).size,10);assert.equal(q.filter(x=>x.image).length,2);assert.deepEqual(q.slice(0,2).map(x=>x.id),['home','home-like']);assert.equal(q[2].group,age);assert(q.slice(3).every(x=>x.group==='both'));}
for(const q of questionBank){assert(fs.statSync('public'+q.audio).size>1000);if(q.image)assert(fs.existsSync('public'+q.image));}
for(const age of [0,5,10,11,17,120])assert(isSpeakingAge(age));
for(const age of [null,undefined,'8','',10.5,-1,121,Infinity])assert(!isSpeakingAge(age));
assert.equal(speakingAgeBand(10),'younger');
assert.equal(speakingAgeBand(11),'older');
assert(!validName('<script>'));assert(!validName('   '));assert(validName('Test Child'));
assert.equal(audioFormat('audio/webm',new Uint8Array([26,69,223,163])),'webm');assert.equal(audioFormat('audio/webm',new Uint8Array([0,0,0,0])),null);
console.log('PASS: 60 age/seed selections; 22 marked-source prompts; audio/image assets; validation.');
