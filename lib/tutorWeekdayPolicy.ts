// 모든 토요일 신규 신청 차단. 기간의 시작/종료일은 수업일과 구분합니다.
export const TUTOR_SATURDAY_MESSAGE = '토요일에는 튜터수업을 운영하지 않습니다. 월~금 중 선택해 주세요.';
export function hasTutorSaturdayDays(value: unknown): boolean {
 if(Array.isArray(value)) return value.some(hasTutorSaturdayDays);
 if(typeof value==='number') return value===6;
 if(typeof value!=='string') return false;
 return value.toLowerCase().split(/[\s,;/|\[\]"']+/).some(d=>['sat','saturday','토','토요일','6'].includes(d));
}
export function hasTutorSaturdayRequest(body: Record<string,unknown>): boolean {
 if([body.preferred_days,body.preferred_days_arr,body.class_days].some(hasTutorSaturdayDays))return true;
 return Array.isArray(body.schedule_blocks)&&body.schedule_blocks.some((b:any)=>hasTutorSaturdayDays(b?.days));
}

export const TUTOR_WINTER_NOTICE = '12월 24일~1월 4일은 학원 방학으로 튜터수업 신청이 불가합니다. 1월 5일~2월 28일은 오후 4시부터 가능합니다. (필리핀 시간)';
export function tutorWinterMinimum(start: string, end: string = start): number {
 return start && end && start <= '2027-02-28' && end >= '2027-01-05' ? 16 : 10;
}
function tutorStartMinutes(value: unknown): number | null {
 if(typeof value !== 'string')return null;
 const m=value.trim().match(/^(오전|오후|am|pm)?\s*(\d{1,2})(?::(\d{2})|시(?:\s*(\d{1,2})분)?)?\s*(am|pm)?/i);
 if(!m)return null;
 let h=Number(m[2]),minute=Number(m[3]||m[4]||0);const marker=(m[1]||m[5]||'').toLowerCase();
 if(marker==='오후'||marker==='pm'){if(h<12)h+=12;}else if((marker==='오전'||marker==='am')&&h===12)h=0;
 return h<=23&&minute<=59?h*60+minute:null;
}
const tutorDays=['sun','mon','tue','wed','thu','fri','sat'];
function tutorDayTokens(value:unknown):string[]{return (Array.isArray(value)?value:[value]).flatMap(v=>String(v||'').toLowerCase().split(/[\s,;/|\[\]"']+/)).map(v=>({월:'mon',화:'tue',수:'wed',목:'thu',금:'fri',토:'sat',일:'sun',월요일:'mon',화요일:'tue',수요일:'wed',목요일:'thu',금요일:'fri',토요일:'sat',일요일:'sun'} as Record<string,string>)[v]||v);}
/** Validate requested lesson dates, never the date the form is submitted. */
export function tutorWinterRequestError(body: Record<string,unknown>): string | null {
 const start=String(body.start_date||''),end=String(body.end_date||start);
 if(!/^\d{4}-\d{2}-\d{2}$/.test(start)||!/^\d{4}-\d{2}-\d{2}$/.test(end))return null;
 const blocks=Array.isArray(body.schedule_blocks)&&body.schedule_blocks.length?body.schedule_blocks:[{days:body.preferred_days_arr||body.preferred_days||body.class_days,time:body.confirmed_time||body.preferred_time||body.class_time}];
 const skips=Array.isArray(body.skip_dates)?body.skip_dates:[];
 for(const block of blocks){
  const days=tutorDayTokens(block.days),time=tutorStartMinutes(block.time);let n=0;
  for(let d=new Date(start+'T00:00:00Z');d.toISOString().slice(0,10)<=end&&n<3700;d.setUTCDate(d.getUTCDate()+1),n++){
   const date=d.toISOString().slice(0,10);if(skips.includes(date)||days.length&&days.some(Boolean)&&!days.includes(tutorDays[d.getUTCDay()]))continue;
   if(date>='2026-12-24'&&date<='2027-01-04')return '12월 24일~1월 4일은 학원 방학으로 튜터수업을 신청할 수 없습니다. 1월 5일부터 선택해 주세요.';
   if(date>='2027-01-05'&&date<='2027-02-28'&&(time===null||time<16*60))return '1월 5일~2월 28일 튜터수업은 오후 4시(16:00)부터만 신청할 수 있습니다. 시간을 다시 선택해 주세요.';
  }
 }
 return null;
}
