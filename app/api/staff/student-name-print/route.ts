import {NextResponse} from 'next/server';
import {getStaffIdentity,portalDb} from '@/lib/portalAuth';
import {isCommuteBooking} from '@/lib/bookingTypes';
export const dynamic='force-dynamic';
const reply=(body:unknown,status=200)=>NextResponse.json(body,{status,headers:{'Cache-Control':'private, no-store',Vary:'Cookie'}});
export async function GET(req:Request){
 try{
  const staff=await getStaffIdentity(req);
  if(!staff)return reply({error:'Please sign in to the Local Staff Hub.'},401);
  if(!['local_teacher','korean_admin','korean_staff'].includes(staff.role))return reply({error:'Staff access required.'},403);
  const {data,error}=await portalDb().from('bookings').select('id,students,academy_start,checkin_date,booking_type,accom_type').in('status',['영수증발행','결제완료','완료']);
  if(error)throw error;
  const students=(data||[]).flatMap(b=>{
   let list;try{list=typeof b.students==='string'?JSON.parse(b.students):b.students;}catch{return [];}
   if(!Array.isArray(list))return [];
   return list.map((s:Record<string,string>,i:number)=>{
    let start=(s.academyStart||s.academy_start||b.academy_start||'').slice(0,10);
    if(!start&&b.checkin_date){const d=new Date(b.checkin_date+'T00:00:00Z');if(!isCommuteBooking(b))d.setUTCDate(d.getUTCDate()+(8-d.getUTCDay())%7);if(!isNaN(d.getTime()))start=d.toISOString().slice(0,10);}
    return {key:b.id+'_'+i,academyStart:start,korName:s.korName||s.name_kr||s.name||s.kor_name||s.korean_name||'',engName:s.engName||s.name_en||s.eng_name||s.english_name||''};
   });
  });
  return reply({students});
 }catch{return reply({error:'Could not load student names. Please try again.'},503);}
}
