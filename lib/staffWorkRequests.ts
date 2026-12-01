import type {portalDb} from './portalAuth';
import {createHash} from 'node:crypto';
export async function replyToQueuedWork(db:ReturnType<typeof portalDb>,question:{id:string;task_id:string}) {
  const queued=await db.from('staff_work_requests').select('id,status,target_thread_id')
    .eq('source_kind','comment').eq('source_id',question.id).eq('task_id',question.task_id).order('created_at',{ascending:false}).limit(1).maybeSingle();
  if(queued.error)throw Error('댓글은 저장됐지만 작업 접수 상태를 확인하지 못했습니다.');
  if(!queued.data)return null;
  const states:Record<string,string>={queued:'작업 요청을 접수했습니다. 아직 작업 채팅의 수신 확인 전입니다.',dispatched:'작업 채팅으로 전달됐습니다. 아직 작업 시작 또는 완료를 확인한 상태는 아닙니다.',running:'담당 작업에서 시작을 확인했습니다. 결과는 이 업무에 이어서 남기겠습니다.',completed:'처리 결과가 등록됐습니다. 이 업무의 결과 댓글을 확인해주세요.',failed:'전달 또는 처리 중 오류가 확인됐습니다. 확인되지 않은 작업을 완료로 표시하지 않겠습니다.',superseded:'후속 요청에 반영된 내용입니다. 최신 결과 댓글을 확인해주세요.'};
  const hex=createHash('sha256').update('dream-work:'+queued.data.id).digest('hex');
  const id=[hex.slice(0,8),hex.slice(8,12),'5'+hex.slice(13,16),'8'+hex.slice(17,20),hex.slice(20,32)].join('-');
  const target=queued.data.target_thread_id==='01a0fb44-5f3f-74a1-bc87-50df9717c23e'?'구글 앱 등록 업무 이어서 하기':'직원홈과 담당예약 검토';
  const text=`${states[queued.data.status]||states.queued}\n담당 작업: ${target}. 같은 업무의 후속 댓글은 태그 없이도 연결됩니다.`;
  const saved=await db.from('staff_task_comments').upsert({id,task_id:question.task_id,from_id:'system',parent_id:question.id,text,ts:Date.now(),files:[],mention_ids:[]},{onConflict:'id',ignoreDuplicates:true});
  if(saved.error)throw Error('작업은 접수됐지만 접수 댓글을 저장하지 못했습니다.');
  const read=await db.from('staff_task_comments').select('id,task_id,from_id,text,ts,files,parent_id,mention_ids').eq('id',id).single();
  if(read.error||read.data?.from_id!=='system')throw Error('접수 댓글을 확인하지 못했습니다.');
  return read.data;
}
