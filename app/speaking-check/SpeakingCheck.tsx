'use client';
import {useEffect,useRef,useState} from 'react';
import type {SpeakingQuestion} from '@/lib/speakingCheck';
import {isSpeakingAge, SPEAKING_MAX_AGE, SPEAKING_CHECK_TITLE, speakingTopic} from '@/lib/speakingCheck';
import css from './speaking.module.css';
type Answer={question_id:string;kind:string};
type Session={id:string;token:string;name:string;status:string;questions:SpeakingQuestion[];answers:Answer[]};
const KEY='dream-speaking-check-v1';
export default function SpeakingCheck(){
 const [session,setSession]=useState<Session|null>(null),[name,setName]=useState(''),[ageInput,setAgeInput]=useState(''),[consent,setConsent]=useState(false);
 const [screen,setScreen]=useState<'intro'|'practice'|'question'|'review'|'done'>('intro');
 const [index,setIndex]=useState(0),[busy,setBusy]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState('');
 const [recording,setRecording]=useState(false),[speaking,setSpeaking]=useState(false),[seconds,setSeconds]=useState(0),[clip,setClip]=useState<{blob:Blob;url:string;duration:number;attempt:string}|null>(null),[translated,setTranslated]=useState(false);
 const recorder=useRef<MediaRecorder|null>(null),stream=useRef<MediaStream|null>(null),voice=useRef<HTMLAudioElement|null>(null),timer=useRef<ReturnType<typeof setInterval>|null>(null),voiceRun=useRef(0);
 const reviewReturn=useRef(false);
 const mounted=useRef(true),busyRef=useRef(false),clipRef=useRef(clip);
 const q=session?.questions[index];clipRef.current=clip;
 const topic = q && speakingTopic(q.id);
 const ageYears = /^[0-9]{1,3}$/.test(ageInput) ? Number(ageInput) : null;
 const validAge = isSpeakingAge(ageYears);
 function stopVoice(){voiceRun.current++;voice.current?.pause();window.speechSynthesis?.cancel();setSpeaking(false);}
 function clearClip(){if(clipRef.current)URL.revokeObjectURL(clipRef.current.url);clipRef.current=null;setClip(null);setSeconds(0);}
 function stopRecord(){if(recorder.current?.state==='recording')recorder.current.stop();}
 useEffect(()=>{mounted.current=true;return()=>{mounted.current=false;voiceRun.current++;voice.current?.pause();window.speechSynthesis?.cancel();if(timer.current)clearInterval(timer.current);stream.current?.getTracks().forEach(t=>t.stop());if(clipRef.current)URL.revokeObjectURL(clipRef.current.url);};},[]);
 useEffect(()=>{const leave=(e:BeforeUnloadEvent)=>{if(recording||clip||busy){e.preventDefault();e.returnValue='';}};
 const hidden=()=>{if(document.hidden&&recorder.current?.state==='recording'){stopRecord();setNotice('화면을 벗어나 녹음을 멈췄어요. 녹음 내용을 확인해 주세요.');}};
 window.addEventListener('beforeunload',leave);document.addEventListener('visibilitychange',hidden);
 return()=>{window.removeEventListener('beforeunload',leave);document.removeEventListener('visibilitychange',hidden);};},[recording,clip,busy]);
 async function api(body:FormData|object|undefined,s=session){
  const res=await fetch('/api/speaking-check'+(!body&&s?'?id='+s.id:''),{method:body?'POST':'GET',headers:{...(s?{Authorization:'Bearer '+s.token}:{}),...(body&&!(body instanceof FormData)?{'Content-Type':'application/json'}:{})},body:body instanceof FormData?body:body?JSON.stringify(body):undefined,cache:'no-store',signal:AbortSignal.timeout(45000)});
  const data=await res.json();if(!res.ok)throw new Error(data.error||'저장하지 못했어요. 다시 시도해 주세요.');return data;
 }
 useEffect(()=>{let active=true;try{const saved=sessionStorage.getItem(KEY);if(saved){const old=JSON.parse(saved) as Session;setBusy(true);void api(undefined,old).then(data=>{if(!active)return;const s={...data,token:old.token};setSession(s);setName(s.name);setScreen(s.status==='draft'?'intro':'done');setNotice(s.status==='draft'?'저장된 테스트가 있어요. 이어서 할 수 있어요.':'');}).catch(e=>{if(active)setError(e.message);}).finally(()=>{if(active)setBusy(false);});}}catch{setNotice('이 브라우저에서는 창을 닫으면 이어하기가 어려울 수 있어요.');}return()=>{active=false;};},[]);
 async function guard(fn:()=>Promise<void>){if(busyRef.current)return;busyRef.current=true;setBusy(true);setError('');try{await fn();}catch(e){setError(e instanceof Error?e.message:'연결을 확인하고 다시 시도해 주세요.');}finally{busyRef.current=false;if(mounted.current)setBusy(false);}}
 async function play(question:SpeakingQuestion){
  stopVoice();setError('');setSpeaking(true);const run=voiceRun.current;
  const tracks = [{url: question.audio, rate: 0.93}];
  if (question.image) tracks.push({url: '/speaking-check/audio/picture-ko.mp3', rate: 1});

  for(const track of tracks){if(run!==voiceRun.current)break;try{
    await new Promise<void>((resolve,reject)=>{
     const audio = new Audio(track.url);
     audio.defaultPlaybackRate = track.rate;
     audio.playbackRate = track.rate;
     audio.preservesPitch = true;
     voice.current = audio;
     audio.onended = () => resolve();
     audio.onerror = () => reject(new Error('audio'));
     void audio.play().catch(reject);
    });
   }catch{if(run!==voiceRun.current)break;setNotice('음성 재생을 다시 눌러 주세요. 소리가 안 나면 기기의 소리 설정을 확인해 주세요.');break;}}
  if(run===voiceRun.current)setSpeaking(false);
 }
 async function record(){
  stopVoice();setError('');setNotice('');
  if(!navigator.mediaDevices?.getUserMedia||!window.MediaRecorder){setError('이 브라우저는 녹음을 지원하지 않아요. 링크를 Safari 또는 Chrome에서 열어 주세요.');return;}
  await guard(async()=>{
   let mic:MediaStream;try{mic=await navigator.mediaDevices.getUserMedia({audio:{echoCancellation:true,noiseSuppression:true},video:false});}catch{throw new Error('마이크를 사용할 수 없어요. 브라우저 설정에서 마이크를 허용하거나 Safari·Chrome에서 링크를 열어 주세요.');}
   if(!mounted.current){mic.getTracks().forEach(t=>t.stop());return;}stream.current=mic;clearClip();
   const mime=['audio/webm;codecs=opus','audio/mp4','audio/webm','audio/ogg;codecs=opus'].find(t=>MediaRecorder.isTypeSupported(t));
   let r:MediaRecorder;try{r=new MediaRecorder(mic,mime?{mimeType:mime,audioBitsPerSecond:64000}:{audioBitsPerSecond:64000});}catch{mic.getTracks().forEach(t=>t.stop());throw new Error('녹음을 시작할 수 없어요. 브라우저를 다시 확인해 주세요.');}
   recorder.current=r;const chunks:BlobPart[]=[];const start=performance.now();let bytes=0,failed=false;
   r.ondataavailable=e=>{if(e.data.size){chunks.push(e.data);bytes+=e.data.size;if(bytes>3*1024*1024&&r.state==='recording')r.stop();}};
   r.onerror=()=>{failed=true;setError('녹음 중 오류가 생겼어요. 다시 녹음해 주세요.');if(r.state==='recording')r.stop();};
   r.onstop=()=>{if(timer.current)clearInterval(timer.current);mic.getTracks().forEach(t=>t.stop());if(!mounted.current)return;setRecording(false);const duration=Math.min(90,(performance.now()-start)/1000);const blob=new Blob(chunks,{type:r.mimeType||mime||'audio/webm'});
    if(failed||duration<1||blob.size<1000||blob.size>3*1024*1024){setError('녹음이 너무 짧거나 저장 크기를 넘었어요. 다시 녹음해 주세요.');return;}
    setClip({blob,url:URL.createObjectURL(blob),duration,attempt:crypto.randomUUID()});
   };
   r.start(500);setRecording(true);setSeconds(0);timer.current=setInterval(()=>{setSeconds(Math.min(90,Math.floor((performance.now()-start)/1000)));if(performance.now()-start>=89000)stopRecord();},250);
  });
 }
 function goQuestion(s:Session,i:number){clearClip();setTranslated(false);setNotice('');setIndex(i);setScreen('question');void play(s.questions[i]);}
 function begin(){void guard(async()=>{let s=session;if(!s){if(!validAge)throw new Error('아이의 현재 만 나이를 숫자로 입력해 주세요.');s=await api({action:'start',name,ageYears,consent},null);setSession(s);try{sessionStorage.setItem(KEY,JSON.stringify({id:s!.id,token:s!.token}));}catch{setNotice('창을 닫지 않고 끝까지 진행해 주세요.');}}setScreen('practice');});}
 function first(){if(!session)return;stopVoice();const i=session.questions.findIndex(x=>!session.answers.some(a=>a.question_id===x.id));if(i<0){clearClip();setScreen('review');}else goQuestion(session,i);}
 function save(kind:'recorded'|'skipped'){if(!session||!q)return;if(kind==='skipped'&&clip&&!confirm('녹음을 사용하지 않고 “잘 모르겠어요”로 남길까요?'))return;
 void guard(async()=>{stopVoice();const f=new FormData();f.set('id',session.id);f.set('questionId',q.id);f.set('kind',kind);f.set('attemptId',kind==='recorded'&&clip?clip.attempt:crypto.randomUUID());f.set('translationUsed',String(translated||!!q.image));
 if(kind==='recorded'){if(!clip)throw new Error('먼저 녹음해 주세요.');f.set('file',clip.blob,'answer');f.set('duration',String(clip.duration));}
 await api(f);const s={...session,answers:[...session.answers.filter(a=>a.question_id!==q.id),{question_id:q.id,kind}]};setSession(s);clearClip();setTranslated(false);
 if(reviewReturn.current){reviewReturn.current=false;stopVoice();setScreen('review');}else if(index+1<session.questions.length)goQuestion(s,index+1);else{stopVoice();setScreen('review');}
 });}
 function reset(){stopVoice();clearClip();try{sessionStorage.removeItem(KEY);}catch{}setSession(null);setScreen('intro');setName('');setAgeInput('');setConsent(false);setError('');setNotice('');}
 const categories:Record<string,string>={personal:'나의 이야기',explain:'단어 설명하기',sentence:'문장 만들기',compare:'그림 설명하기',roleplay:'그림 설명하기'};
 return <main className={css.root}><header className={css.header}><a href="/">✦ DREAM ACADEMY</a><span lang="en">{SPEAKING_CHECK_TITLE}</span></header>
 <div className={css.shell}>{screen!=='intro'&&screen!=='done'&&<div className={css.progress}><span>{session?.name} · {screen==='practice'?'마이크 준비':screen==='review'?'제출 확인':`${index+1} / 10`}</span><progress max={10} value={session?.answers.length||0}/></div>}
 {error&&<div role="alert" className={css.error}>{error}</div>}{notice&&<p role="status" className={css.notice}>{notice}</p>}
 {screen==='intro'&&<div className={css.intro}><div><span className={css.eyebrow}>HELLO, EXPLORER!</span><h1>드림이와 먼저<br/>이야기해 볼까요?</h1><p>아카데미에 오기 전, 아이의 영어 말하기를 살펴보고 수업을 준비하는 짧은 체크예요.</p><div className={css.tags}><span>10문항</span><span>약 5~10분</span><span>설치 없이 시작</span></div><img className={css.hero} src="/learning/tree-house/dreamy-wave.webp" alt="손을 흔드는 드림이"/></div><section className={css.card}>
 <h2>아이의 목소리로 들려주세요</h2><p>드림이 질문을 듣고 → 영어로 녹음하고 → 제출해요.<br/>모르는 질문은 “잘 모르겠어요”로 남겨도 괜찮아요.</p><p className={css.small}>보호자님은 기기 조작만 도와주세요. 정답을 알려주거나 대신 답하지 않아도 괜찮아요. 점수로 합격·불합격을 정하는 시험이 아닙니다.</p>
 {session?<><p><strong>{session.name}</strong> · {session.answers.length}/10문항 저장됨</p><button className={css.primary} disabled={busy} onClick={begin}>이어서 하기 →</button><button className={css.textButton} disabled={busy} onClick={()=>{if(confirm('저장된 테스트를 떠나 다른 아이로 시작할까요?'))reset();}}>다른 아이로 시작</button></>:<form onSubmit={e=>{e.preventDefault();begin();}}><label>아이 이름<input value={name} onChange={e=>setName(e.target.value)} required maxLength={80} autoComplete="off" placeholder="예약 시 기재한 아이 이름"/></label><label>아이의 만 나이
  <input type="text" inputMode="numeric" value={ageInput} onChange={e=>setAgeInput(e.target.value)} required maxLength={3} pattern="[0-9]{1,3}" placeholder="예: 8" aria-invalid={ageInput!==''&&!validAge} aria-describedby="speaking-age-help"/>
 </label>
 <p className={css.small} id="speaking-age-help">{ageInput!==''&&!validAge
  ? '만 나이를 0~'+SPEAKING_MAX_AGE+' 사이의 정수로 입력해 주세요.'
  : '오늘 기준으로 아이의 만 나이를 숫자로 입력해 주세요.'}</p><label className={css.consent}><input type="checkbox" checked={consent} onChange={e=>setConsent(e.target.checked)} required/><span>보호자로서 아이의 이름·만 나이·녹음 답변을 아카데미 직원이 수업 준비를 위해 확인하는 데 동의합니다.</span></label><p className={css.small}>녹음은 공개되지 않습니다. 제출 내용 확인·삭제는 아카데미에 아이 이름과 접수번호로 문의해 주세요.</p><button className={css.primary} disabled={busy||!name.trim()||!validAge||!consent}>{busy?'준비 중…':'드림이 만나기 →'}</button></form>}
 </section></div>}
 {screen==='practice'&&<section className={css.card}><h1>먼저, 마이크를 확인해요</h1><p>아무 말이나 짧게 녹음하고 내 목소리가 잘 들리는지 확인해 주세요. 이 연습 녹음은 제출하지 않아요.</p><img className={css.mascot} src="/learning/tree-house/dreamy-wave.webp" alt="드림이"/><div className={css.controls}>{recording?<button className={css.recording} onClick={stopRecord}>■ 녹음 끝내기 · {seconds}초</button>:<button disabled={busy} onClick={()=>void record()}>● {clip?'다시 연습하기':'마이크 확인하기'}</button>}{clip&&<audio controls src={clip.url}/>}</div><button className={css.primary} disabled={!clip||busy||recording} onClick={first}>잘 들려요 · 시작하기 →</button><p className={css.small}>마이크 허용 창이 나오면 ‘허용’을 눌러 주세요. 소리가 없으면 기기의 마이크 설정을 확인해 주세요.</p></section>}
 {screen==='question'&&q&&<section className={css.card}><div className={css.dreamy}><img className={speaking?css.talking:css.mascot} src="/learning/tree-house/dreamy-wave.webp" alt="드림이"/><div><span className={css.eyebrow}>DREAMY · {q.id==='home'||q.id==='home-like'?'Easy':categories[q.kind]}</span>{topic&&<p className={css.topic} lang="en">{topic}</p>}<h1 className={css.prompt}>{q.prompt}</h1>{q.image?<p>{q.ko}</p>:<><button className={css.textButton} disabled={busy||recording} onClick={()=>setTranslated(true)}>한국어 안내 보기</button>{translated&&<p>{q.ko}</p>}</>}<button disabled={busy||recording} onClick={()=>void play(q)}>{speaking?'↻ 처음부터 듣기':'♪ 질문 다시 듣기'}</button></div></div>
 {q.image&&<img className={css.picture} src={q.image} alt={q.id==='compare'?'영어로 설명할 두 도시 그림':'영어로 설명할 상황 그림'}/>}
 {q.word&&<div className={css.word}>{q.word}</div>}
 <div className={css.controls}>{recording?<button className={css.recording} onClick={stopRecord}>■ 녹음 끝내기 · {seconds} / 90초</button>:<button disabled={busy||speaking} onClick={()=>void record()}>● {clip?'다시 녹음하기':'내 목소리 녹음하기'}</button>}{clip&&<audio controls src={clip.url}/>}</div>
 <p className={css.small}>{recording?'편하게 말한 뒤 녹음 끝내기를 눌러 주세요.':speaking?'드림이의 안내가 끝나면 녹음을 시작해요.':clip?'내 목소리를 들어보고 다음으로 넘어가요.':'생각할 시간이 필요하면 천천히 준비해도 좋아요.'}</p>
 <div className={css.actions}><button className={css.skipButton} disabled={busy||recording||speaking} onClick={()=>save('skipped')}>잘 모르겠어요</button><button className={css.primary} disabled={!clip||busy||recording||speaking} onClick={()=>save('recorded')}>{busy?'녹음 저장 중…':index===9?'저장하고 확인하기 →':'저장하고 Next →'}</button></div></section>}
 {screen==='review'&&session&&<section className={css.card}><h1>이제 선생님께 보내볼까요?</h1><p>녹음한 답변 {session.answers.filter(a=>a.kind==='recorded').length}개 · 잘 모르겠어요 {session.answers.filter(a=>a.kind==='skipped').length}개</p><div className={css.review}>{session.questions.map((x,i)=><button key={x.id} disabled={busy} onClick={()=>{reviewReturn.current=true;goQuestion(session,i);}}><span>{i+1}. {categories[x.kind]} {x.word||''}</span><span>{session.answers.find(a=>a.question_id===x.id)?.kind==='recorded'?'녹음됨 · 다시 답하기':'모름 · 다시 답하기'}</span></button>)}</div><button className={css.primary} disabled={busy||session.answers.length!==10} onClick={()=>void guard(async()=>{await api({action:'submit',id:session.id});setScreen('done');setSession({...session,status:'submitted'});})}>{busy?'제출 중…':'선생님께 제출하기 →'}</button></section>}
 {screen==='done'&&session&&<section className={css.card}><img className={css.hero} src="/learning/tree-house/dreamy-wave.webp" alt="드림이"/><span className={css.eyebrow}>THANK YOU!</span><h1>{session.name}, 잘했어요!</h1><p>답변이 아카데미에 전달되었어요.<br/>선생님이 확인하고 아이에게 맞는 수업을 준비할게요.</p><p className={css.small}>접수번호: {session.id}</p><button onClick={reset}>다른 아이도 참여하기</button></section>}
 </div><footer className={css.footer}>DREAM ACADEMY · 아이의 첫 이야기를 기다려요.</footer></main>;
}
