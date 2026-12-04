import {portalDb} from '@/lib/portalAuth';
import {reply,reviewer,BUCKET,uuid} from '@/lib/speakingCheckServer';
import type {SpeakingQuestion} from '@/lib/speakingCheck';

function unavailable() {
 return reply({error:'The placement test review service is unavailable. Please try again.'},503);
}

export async function GET(req:Request){try{
 if(!await reviewer(req))return reply({error:'Staff sign-in required.'},401);
 const db=portalDb();const p=new URL(req.url).searchParams;const id=p.get('id');
 if(id){if(!uuid(id))return reply({error:'Invalid submission.'},400);
  const {data:s,error}=await db.from('speaking_check_sessions').select('id,student_name,age_years,age_band,status,questions,version,submitted_at,reviewed_at,review_note,updated_at').eq('id',id).neq('status','draft').maybeSingle();if(error)throw error;if(!s)return reply({error:'Submission not found.'},404);
  const {data:answers,error:e}=await db.from('speaking_check_answers').select('question_id,kind,duration,translation_used,object_path').eq('session_id',id);if(e)throw e;
  const rows=await Promise.all((s.questions as SpeakingQuestion[]).map(async q=>{
   const a=answers?.find(x=>x.question_id===q.id);let url=null;
   if(a?.object_path){const r=await db.storage.from(BUCKET).createSignedUrl(a.object_path,600);if(r.error)throw r.error;url=r.data.signedUrl;}
   return {question:q,kind:a?.kind||'missing',duration:a?.duration,translationUsed:a?.translation_used,url};
  }));return reply({session:s,answers:rows});
 }
 const page=Math.min(10000,Math.max(0,Number(p.get('page'))||0));let q=db.from('speaking_check_sessions').select('id,student_name,age_years,age_band,status,submitted_at,reviewed_at',{count:'exact'}).neq('status','draft').order('submitted_at',{ascending:false}).range(page*25,page*25+24);
 const search=(p.get('search')||'').trim().slice(0,80).replace(/[%_\\]/g,'');if(search)q=q.ilike('student_name',`%${search}%`);
 const {data,error,count}=await q;if(error)throw error;return reply({items:data,total:count,page});
 }catch{return unavailable();}}
export async function PATCH(req:Request){try{
 const staff=await reviewer(req);if(!staff)return reply({error:'Staff sign-in required.'},401);
 const b=await req.json().catch(()=>null);if(!b||!uuid(b.id)||typeof b.note!=='string'||b.note.length>5000||typeof b.updatedAt!=='string'||!['submitted','reviewed'].includes(b.status))return reply({error:'Please check the review.'},400);
 const {data,error}=await portalDb().from('speaking_check_sessions').update({review_note:b.note,status:b.status,reviewed_by:staff.id,reviewed_at:b.status==='reviewed'?new Date().toISOString():null,updated_at:new Date().toISOString()}).eq('id',b.id).eq('updated_at',b.updatedAt).neq('status','draft').select('updated_at,status').maybeSingle();
 if(error)throw error;if(!data)return reply({error:'Another staff member updated this review. Reload before saving.'},409);return reply(data);
 }catch{return unavailable();}}
