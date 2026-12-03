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
