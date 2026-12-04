import {randomBytes,randomInt} from 'node:crypto';
import {portalDb} from '@/lib/portalAuth';
import {chooseQuestions,SPEAKING_VERSION,validName,isSpeakingAge,speakingAgeBand,audioFormat,SPEAKING_MAX_BYTES} from '@/lib/speakingCheck';
import {hash,ipHash,originOK,reply,unavailable,ownSession,BUCKET,uuid} from '@/lib/speakingCheckServer';
export const runtime='nodejs';
export async function GET(req:Request){try{
 const own=await ownSession(req,new URL(req.url).searchParams.get('id'));if(!own)return reply({error:'이 기기에서 시작한 테스트를 찾을 수 없어요.'},401);
 const s=own.session;if(s.status==='draft'&&new Date(s.expires_at).getTime()<Date.now())return reply({error:'이어하기 기간(3일)이 지났어요. 새로 시작해 주세요.'},410);
 const {data,error}=await own.db.from('speaking_check_answers').select('question_id,kind,duration,translation_used').eq('session_id',s.id);if(error)throw error;
 return reply({id:s.id,name:s.student_name,status:s.status,questions:s.questions,answers:data,submittedAt:s.submitted_at});
 }catch{return unavailable();}}
export async function POST(req:Request){try{
 if(!originOK(req))return reply({error:'허용되지 않은 요청입니다.'},403);
 if(req.headers.get('content-type')?.startsWith('multipart/form-data'))return await saveAnswer(req);
 if(Number(req.headers.get('content-length'))>3000)return reply({error:'요청이 너무 큽니다.'},413);
 const b=await req.json().catch(()=>null);
 if(b?.action==='submit'){
  const own=await ownSession(req,b.id);if(!own)return reply({error:'테스트 연결을 확인해 주세요.'},401);
  const {data,error}=await own.db.rpc('speaking_check_submit',{p_id:own.session.id,p_token:own.tokenHash});
  if(error){if(/incomplete|expired/.test(error.message))return reply({error:'아직 답하지 않은 문항이 있거나 이어하기 기간이 지났어요.'},409);throw error;}
  return reply({submittedAt:data,id:own.session.id});
 }
 if(b?.action !== 'start' || !validName(b.name) || b.consent !== true) {
  return reply({error:'아이 이름과 보호자 동의를 확인해 주세요.'},400);
 }
 if(!isSpeakingAge(b.ageYears)) {
  const message = b.age === 'younger' || b.age === 'older'
   ? '화면을 새로고침한 뒤 아이의 만 나이를 입력해 주세요.'
   : '아이의 현재 만 나이를 정수로 입력해 주세요.';
  return reply({error:message},400);
 }
 const token = randomBytes(32).toString('hex');
 const questions = chooseQuestions(speakingAgeBand(b.ageYears), randomInt(0,300));
 const {data,error} = await portalDb().rpc('speaking_check_start_with_age', {
  p_name:b.name.trim(), p_age_years:b.ageYears, p_version:SPEAKING_VERSION,
  p_questions:questions, p_token:hash(token), p_ip:ipHash(req),
 });
 if(error){if(error.message.includes('rate_limit'))return reply({error:'시작 요청이 많아요. 잠시 후 다시 시도해 주세요.'},429);throw error;}
 return reply({id:data,token,questions,name:b.name.trim(),status:'draft',answers:[]});
 }catch{return unavailable();}}
async function saveAnswer(req:Request){
 if(Number(req.headers.get('content-length'))>SPEAKING_MAX_BYTES+20000)return reply({error:'녹음은 3MB 이하로 남겨 주세요.'},413);
 const f=await req.formData();const id=f.get('id'),qid=f.get('questionId'),kind=f.get('kind'),attempt=f.get('attemptId');
 const own=await ownSession(req,id);if(!own)return reply({error:'테스트 연결이 만료되었어요.'},401);
 const {db,session:s,tokenHash}=own;
 if(s.status!=='draft'||new Date(s.expires_at).getTime()<Date.now())return reply({error:'이미 제출했거나 이어하기 기간이 지났어요.'},409);
 if(typeof qid!=='string'||!s.questions.some((q:{id:string})=>q.id===qid)||!['recorded','skipped'].includes(String(kind))||!uuid(attempt))return reply({error:'문항을 다시 확인해 주세요.'},400);
 const {data:old,error:readError}=await db.from('speaking_check_answers').select('attempt_id,object_path').eq('session_id',s.id).eq('question_id',qid).maybeSingle();if(readError)throw readError;
 if(old?.attempt_id===attempt)return reply({saved:true});
 let path:string|null=null,mime:string|null=null,size:number|null=null,duration:number|null=null;
 if(kind==='recorded'){
  const file=f.get('file');duration=Number(f.get('duration'));
  if(!(file instanceof File)||file.size<1000||file.size>SPEAKING_MAX_BYTES||!Number.isFinite(duration)||duration<1||duration>90)return reply({error:'1~90초 길이로 다시 녹음해 주세요.'},400);
  const bytes=new Uint8Array(await file.arrayBuffer());const format=audioFormat(file.type,bytes);
  if(!format)return reply({error:'지원하지 않는 녹음 형식이에요. Safari 또는 Chrome에서 다시 열어 주세요.'},400);
  path=`${s.id}/${qid}/${attempt}.${format}`;mime=file.type.split(';')[0];size=file.size;
  const {error}=await db.storage.from(BUCKET).upload(path,bytes,{contentType:mime,upsert:false});
  if(error&&error.message!=='The resource already exists'&&String((error as {statusCode?:string}).statusCode)!=='409')throw error;
 }
 const {error}=await db.rpc('speaking_check_answer',{p_id:s.id,p_token:tokenHash,p_question:qid,p_kind:kind,p_path:path,p_mime:mime,p_bytes:size,p_duration:duration,p_attempt:attempt,p_translation:f.get('translationUsed')==='true'});
 if(error){if(path&&/closed|unknown_question|unauthorized/.test(error.message))await db.storage.from(BUCKET).remove([path]);if(error.message.includes('closed'))return reply({error:'이미 제출된 테스트입니다.'},409);throw error;}
 if(old?.object_path&&old.object_path!==path)await db.storage.from(BUCKET).remove([old.object_path]);
 return reply({saved:true});
}
