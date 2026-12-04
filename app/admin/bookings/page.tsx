"use client";
import { StudentViews, StudentTimeline, StudentMonthCalendar } from "../students/StudentViews";
import { Suspense, useState, useEffect, useCallback, useRef } from "react";
import { copyBookingUrl } from "@/lib/bookingCopy";
import { fetchDhAvailRooms } from "@/lib/dhRooms";
import { ensureUniqueBookerName } from "@/lib/bookerName";
import { toastOk, toastErr } from "@/lib/toast";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { supabase } from "@/lib/supabase";
import { isAdminAuthed } from "@/lib/adminAuth";
import EstimateCalc from "./EstimateCalc";
import * as XLSX from "xlsx";
import StudentIntakeExport from "@/components/StudentIntakeExport";
import { ADMIN_BOOKING_TYPES as BOOKING_TYPES, type BookingTypeValue, isCommuteBooking, getBookingCategory } from "@/lib/bookingTypes";
import { fmtAge, ageNum } from "@/lib/format";
import { agencyShort, AGENCY_PRESETS } from "@/lib/agencies";

interface Booking {
  id:string; reservation_no:string; status:string; booker_name:string; students:any;
  checkin_date:string; checkout_date?:string; accom_type:string; created_at:string; assignee?:string; care_assignee?:string;
  base_price?:number; final_price?:number; balance_date?:string; updated_at?:string;
  flight_in?:string; flight_out?:string; house_no?:string; pickup?:string; drop_off?:string;
  pickup_place?:string; special_request?:string; agency?:string; accom_room?:string;
  paid_amount?:number;
  billing_items?:any; locals?:any; confirmed?:boolean;
  booking_type?:string; accom_weeks?:number;
  is_all_in_one?:boolean;
  academy_start?:string; academy_end?:string;
}

const isCancelledBooking=(b:Booking)=>/취소|cancelled|canceled/i.test(b.status||'');
const paidCancellation=(b:Booking)=>isCancelledBooking(b)&&Number(b.paid_amount)>0;
const excludedDepositCancellation=(b:Booking)=>isCancelledBooking(b)&&Number(b.paid_amount)===500000;
const cancelBadge=(b:Booking)=>paidCancellation(b)?<strong className="cancel-label">취소</strong>:null;

const SC:Record<string,{bg:string;color:string}>={
  "취소":{bg:"#fee2e2",color:"#b91c1c"},
  "접수":{bg:"#fef3c7",color:"#92400e"},
  "인보이스발행":{bg:"#dbeafe",color:"#1e40af"},
  "영수증발행":{bg:"#dcfce7",color:"#166534"},
  "결제완료":{bg:"#d1fae5",color:"#065f46"},
  "완료":{bg:"#f1f5f9",color:"#64748b"},
};

function stuNames(s:any):string{
  try{
    const a=typeof s==="string"?JSON.parse(s):s;
    if(!Array.isArray(a)||a.length===0)return "";
    // 학생 객체의 이름 필드 체인: korName(legacy JSONB) → name_kr(students 테이블/신규) → koreanName → name
    return a.map((x:any)=>x?.korName||x?.name_kr||x?.koreanName||x?.name||"").filter(Boolean).join(", ");
  }catch{return "";}
}
function stuWeeks(s:any):string{
  try{const a=typeof s==="string"?JSON.parse(s):s;if(!Array.isArray(a))return "";return a.map((x:any)=>x.weeks?x.weeks+"주":"").filter(Boolean).join(", ");}catch{return "";}
}
function stuCount(s:any):number{
  try{const a=typeof s==="string"?JSON.parse(s):s;if(!Array.isArray(a))return 0;return a.length;}catch{return 0;}
}
function fmt(n?:number){return n?n.toLocaleString("ko-KR")+"원":"-";}
function fDateTime(d?:string){ if(!d)return""; const dt=new Date(d); return isNaN(dt.getTime())?d:`${String(dt.getMonth()+1).padStart(2,"0")}-${String(dt.getDate()).padStart(2,"0")} ${String(dt.getHours()).padStart(2,"0")}:${String(dt.getMinutes()).padStart(2,"0")}`; }
function fDate(d?:string){ if(!d)return""; const dt=new Date(d); return isNaN(dt.getTime())?d:`${dt.getFullYear()}-${String(dt.getMonth()+1).padStart(2,"0")}-${String(dt.getDate()).padStart(2,"0")}`; }
function shortNo(no:string){return no?no.replace("DA-","").slice(-7):"-";}
function addWeeks(dateStr:string,weeks:number):string{
  const d=new Date(dateStr);d.setDate(d.getDate()+weeks*7);return d.toISOString().slice(0,10);
}
// 학원 종료일 계산: start + (weeks-1)*7 + 4 (월~금 운영, invoice/page.tsx와 동일)
function calcAcademyEnd(startStr:string,weeks:number|string):string{
  if(!startStr)return"";
  const w=Number(weeks);
  if(!w||w<1)return"";
  const d=new Date(startStr);d.setDate(d.getDate()+(w-1)*7+4);
  return d.toISOString().slice(0,10);
}
// 다음 월요일 (입력이 월요일이면 그 날 그대로). 저장값·체크인 무엇이든 월요일로 보정
function getNextMonday(dateStr:string):string{
  if(!dateStr)return"";
  const d=new Date(dateStr.split("T")[0]);
  if(isNaN(d.getTime()))return"";
  const day=d.getDay();
  const offset=(8-day)%7; // Mon→0, Tue→6, Wed→5, Thu→4, Fri→3, Sat→2, Sun→1
  d.setDate(d.getDate()+offset);
  return d.toISOString().slice(0,10);
}
// 금요일 또는 직전 금요일 (checkout_date 기준 아카데미 종료일)
function getLastFriday(dateStr:string):string{
  if(!dateStr)return"";
  const d=new Date(dateStr.split("T")[0]);
  if(isNaN(d.getTime()))return"";
  const dow=d.getDay(); // 0=일 ... 5=금 6=토
  d.setDate(d.getDate()-((dow+2)%7)); // Fri→0, Sat→1, Sun→2, Mon→3, Tue→4, Wed→5, Thu→6
  return d.toISOString().slice(0,10);
}
// 달력용 helper: timezone-safe YYYY-MM-DD
function calYmd(d:Date):string{
  const y=d.getFullYear();
  const m=String(d.getMonth()+1).padStart(2,"0");
  const dd=String(d.getDate()).padStart(2,"0");
  return `${y}-${m}-${dd}`;
}
// 잔금 납부일 = DB balance_date, 없으면 체크인(통학형은 수업시작) 2개월 전으로 자동 계산 (인보이스 규칙과 동일)
function balanceDateOf(b:{balance_date?:string|null;checkin_date?:string|null;academy_start?:string|null}):string{
  if(b.balance_date)return String(b.balance_date).slice(0,10);
  const base=b.checkin_date||b.academy_start; if(!base)return "";
  const [y,m,d]=String(base).slice(0,10).split("-").map(Number); if(!y||!m||!d)return "";
  const dt=new Date(y,m-1,d); dt.setMonth(dt.getMonth()-2); return calYmd(dt);
}
// 월~일 주별로 분할. month는 1~12. 해당 월의 첫날을 포함하는 월요일부터 시작.
function genCalWeeks(year:number,month:number):Date[][]{
  const firstDay=new Date(year,month-1,1);
  const lastDay=new Date(year,month,0);
  const cursor=new Date(firstDay);
  while(cursor.getDay()!==1)cursor.setDate(cursor.getDate()-1);
  const weeks:Date[][]=[];
  while(cursor<=lastDay){
    const week:Date[]=[];
    for(let i=0;i<7;i++){week.push(new Date(cursor));cursor.setDate(cursor.getDate()+1);}
    weeks.push(week);
  }
  return weeks;
}
// 학생 age 필드 → 나이 숫자 추출 (달력/요약 표시용)
// 지원 형식: '2016년'/'2016' (출생년도) / '20190825' (YYYYMMDD) / '만3세' / '7'/'7살'
function getStudentAge(s:{age?:string}):string{
  const n=ageNum(s.age); // 공용 헬퍼(만 나이) — YYYYMMDD/YYYY/만N세/숫자 모두 처리
  return n!==null?String(n):"";
}
// 나이 셀 원본 표기 (리스트 뷰 — YYYYMMDD는 연도만, 그 외는 그대로)
function fmtStudentAge(rawAge?:string):string{ return fmtAge(rawAge); }
function acaStart(b:any):string{
  if(!b.checkin_date)return"-";
  const isCommute=isCommuteBooking(b);
  if(isCommute){
    // 통학형: JSONB academyStart 우선, 없으면 checkin_date 그대로
    try{
      const a=typeof b.students==="string"?JSON.parse(b.students):b.students;
      if(Array.isArray(a)&&a[0]?.academyStart)return a[0].academyStart;
    }catch{}
    return b.checkin_date;
  }
  // 비통학형: 다음 월요일
  return getNextMonday(b.checkin_date)||"-";
}
function acaEnd(b:any):string{
  const start=acaStart(b);if(start==="-"||!start)return"-";
  // 통학형: checkout_date 그대로
  const isCommute=isCommuteBooking(b);
  if(isCommute&&b.checkout_date)return b.checkout_date;
  // 비통학형 우선순위:
  //   1) students[0].academyEnd (직접 저장된 날짜)
  //   2) students[0].academyWeeks 로 calcAcademyEnd
  //   3) b.accom_weeks 로 calcAcademyEnd (마지막 폴백 — booking-level이 stale일 수 있음)
  try{
    const a=typeof b.students==="string"?JSON.parse(b.students):b.students;
    if(Array.isArray(a)&&a[0]){
      const s0=a[0];
      if(s0.academyEnd)return s0.academyEnd;
      const sWeeks=Number(s0.academyWeeks)||0;
      if(sWeeks>0)return calcAcademyEnd(start,sWeeks)||"-";
    }
  }catch{}
  const bWeeks=Number(b.accom_weeks)||0;
  if(bWeeks>0)return calcAcademyEnd(start,bWeeks)||"-";
  return "-";
}
function fmtAccom(b:any):string{
  const t=b.accom_type||"";
  if(isCommuteBooking(b)){
    const _rm=String(b.house_no||b.accom_room||"").replace(/\s+/g,"").replace(/^dh/i,"").toUpperCase();
    if(/^B\d{1,2}L\d{1,2}$/.test(_rm))return "DH "+_rm; // 통학형+드하 룸 배정(드하+드아) — 룸 표시
    return "통학형";
  }
  // 콤보: 숙소 구간(seg1/seg2) 순서대로 짧은 코드 (예: JP+DH)
  const SHORT:Record<string,string>={jaypark:"JP",dreamhouse:"DH",cubenine:"CUBE9"};
  if(b.seg1_type&&b.seg2_type){
    return `${SHORT[b.seg1_type]||b.seg1_type}+${SHORT[b.seg2_type]||b.seg2_type}`;
  }
  if(t.includes("+")){
    // seg 없는 옛 콤보: accom_type 텍스트 순서로 추정
    const order:string[]=[];
    t.split("+").forEach((p:string)=>{
      if(/제이파크/.test(p))order.push("JP");
      else if(/드림하우스|드하/.test(p))order.push("DH");
      else if(/큐브/.test(p))order.push("CUBE9");
    });
    if(order.length>=2)return order.join("+");
  }
  if(t.includes("드림하우스")||t.includes("드하")){
    const room=(b.house_no||b.accom_room||"").toString().replace(/\s+/g,"").replace(/^dh/i,"").toUpperCase();
    return room?`DH ${room}`:"DH";
  }
  const room2=(b.accom_room||"").toString().replace(/\s+/g,"").toUpperCase();
  if(t.includes("제이파크"))return room2?`JPARK ${room2}`:"JPARK";
  if(t.includes("큐브나인")||t.includes("큐브"))return room2?`CUBE9 ${room2}`:"CUBE9";
  return t||"-";
}

type StudentCareTarget={bookingId:string;sourceIndex:number;sourceId:string;name:string;start:string;end:string};

function BookingRouteSync({onChange}:{onChange:(pathname:string,tab:string)=>void}){
  const pathname=usePathname()||"";
  const searchParams=useSearchParams();
  const tab=searchParams.get("tab")||"";
  useEffect(()=>{onChange(pathname,tab);},[pathname,tab,onChange]);
  return null;
}

function StudentCareDialog({student,onClose}:{student:StudentCareTarget;onClose:()=>void}){
  const dialog=useRef<HTMLDialogElement>(null);
  useEffect(()=>{const el=dialog.current;el?.showModal();return()=>{el?.close();};},[]);
  const params=new URLSearchParams({bookingId:student.bookingId,sourceIndex:String(student.sourceIndex),embedded:"1"});
  if(student.sourceId)params.set("sourceId",student.sourceId);
  return <dialog ref={dialog} className="student-care-dialog" aria-labelledby="student-care-title" onCancel={e=>{e.preventDefault();onClose();}}>
    <header><div><h2 id="student-care-title">{student.name} · 학생케어</h2><p>{student.start||"시작일 미등록"} ~ {student.end||"종료일 미등록"}</p></div><button type="button" onClick={onClose} aria-label="학생케어 닫기">닫기 ✕</button></header>
    <iframe title={`${student.name} 학생케어`} src={`/staff/students?${params.toString()}`}/>
  </dialog>;
}

export default function AdminBookingsPage(){
  const router=useRouter();
  const [authed,setAuthed]=useState(false);
  const [bookings,setBookings]=useState<Booking[]>([]);
  const [filter,setFilter]=useState("전체");
  const [listPeriod,setListPeriod]=useState<"현재"|"지난"|"전체">("현재");
  const [listSearch,setListSearch]=useState("");
  const [checkinMonth,setCheckinMonth]=useState("");
  const [receiptMonth,setReceiptMonth]=useState("");
  const [confirmFilter]=useState("전체");
  const [confirmAssignee,setConfirmAssignee]=useState("전체");
  const [confirmType,setConfirmType]=useState<"전체"|"리조트"|"통학형">("전체");
  const [confirmPeriod,setConfirmPeriod]=useState<"전체"|"진행중"|"예정"|"이번주"|"지난">("진행중");
  const [loading,setLoading]=useState(false);
  const [mainTab,setMainTab]=useState<"newlist"|"list"|"receipt"|"confirm"|"estimate"|"students">("newlist");
  const [newSearch,setNewSearch]=useState("");
  const [stuOnly,setStuOnly]=useState(false); // /admin/students 독립 페이지 모드
  const [confirmSearch,setConfirmSearch]=useState("");
  const [rcpUnpaidOnly,setRcpUnpaidOnly]=useState(false);
  const [receiptSearch,setReceiptSearch]=useState("");
  const [confirmSort,setConfirmSort]=useState<{key:string;asc:boolean}>({key:"checkin_date",asc:true});
  const [showAllCols,setShowAllCols]=useState(false); // 확정예약 전체 컬럼 토글
  const [assignees,setAssignees]=useState<string[]>([]);
  const statusFilters=["전체","접수","인보이스발행","영수증발행","완료","취소"];

  /* ── STEP 22: 예약 유형 선택 모달 ── */
  const [showNewBooking,setShowNewBooking]=useState(false);
  const [modalTab,setModalTab]=useState<'allInOne'|'nonPackage'>('allInOne');
  const [npType,setNpType]=useState<'dh_only'|'jp_only'|'cn_only'|'commute'>('dh_only');
  const [bType,setBType]=useState<BookingTypeValue>("dreamhouse");
  const [newForm,setNewForm]=useState({booker_name:"",booker_english:"",booker_phone:"",check_in:"",check_out:"",
    dh_weeks:2,jp_weeks:1,cn_period:"1주",jp_room_type:"디럭스",cn_room_type:"디럭스",room_accom:"dreamhouse",room_weeks:1,
    pickup_place:"",drop_place:"",agency:"",special_request:""});
  const [savingNew,setSavingNew]=useState(false);
  // 콤보 숙소 구간 (순서대로): seg[0] 먼저 → seg[1] 다음
  const [newSegs,setNewSegs]=useState<{type:string;checkin:string;checkout:string}[]>([
    {type:"jaypark",checkin:"",checkout:""},{type:"dreamhouse",checkin:"",checkout:""}]);
  const nbIsCombo = bType==="dreamhouse_jaypark"||bType==="dreamhouse_cubenine";
  useEffect(()=>{
    if(!nbIsCombo) return;
    const a = bType==="dreamhouse_cubenine"?["cubenine","dreamhouse"]:["jaypark","dreamhouse"];
    setNewSegs(prev=>[{...prev[0],type:a[0]},{...prev[1],type:a[1]}]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  },[bType]);
  const NB_ACC_KR:Record<string,string>={jaypark:"제이파크",dreamhouse:"드림하우스",cubenine:"큐브나인"};

  const CN_PERIODS=[...Array.from({length:16},(_,i)=>String(i+1)+"주"),"6일"];
  const ROOM_ACCOMS=[{v:"dreamhouse",l:"드림하우스"},{v:"jaypark",l:"제이파크"},{v:"cubenine",l:"큐브나인"}];
  const NP_TYPES=[
    {v:'dh_only' as const, label:'드림하우스', desc:'숙소만 이용'},
    {v:'jp_only' as const, label:'제이파크',   desc:'숙소만 이용'},
    {v:'cn_only' as const, label:'큐브나인',   desc:'숙소만 이용'},
    {v:'commute' as const, label:'통학형',     desc:'숙소 없이 학원만'},
  ];

  /* ── STEP 23: 항공권 + 학생 ── */
  const emptyFlight={airline:"",flight_no:"",date:"",time:"",place:""};
  const [flightIn,setFlightIn]=useState({...emptyFlight,undecided:false});
  const [flightOut,setFlightOut]=useState({...emptyFlight,undecided:false});
  const emptyStudent={name_kr:"",name_en:"",birth_date:"",gender:"",level:""};
  const [students23,setStudents23]=useState<typeof emptyStudent[]>([{...emptyStudent}]);
  function addStudent(){if(students23.length<5)setStudents23([...students23,{...emptyStudent}]);}
  function removeStudent(i:number){setStudents23(students23.filter((_,idx)=>idx!==i));}
  function updateStudent(i:number,key:string,val:string){const arr=[...students23];arr[i]={...arr[i],[key]:val};setStudents23(arr);}

  /* ── STEP 24: 결제 상태 ── */
  const [payForm,setPayForm]=useState({total_amount:0,deposit_amount:0,deposit_paid:false,payment_memo:""});

  /* ── 학생관리 탭 (bookings의 students JSONB에서 추출) ── */
  interface StudentRow{
    assignee:string; care_assignee:string;
    key:string; // booking_id + index
    sourceIndex:number; sourceId:string;
    booking_id:string; reservation_no:string; status:string; booker_name:string;
    accom_type:string; house_no:string; accom_room:string;
    agency:string; balance_date:string; checkin_date:string; checkout_date:string;
    flight_in:string; flight_out:string;
    special_request:string;
    // from students jsonb
    korName:string; engName:string; age:string; grade:string;
    academyStart:string; academyEnd:string; academyWeeks:string; calWeeks:string; photo:string;
    // SSOT 검증 (예약 상세 공식과 비교)
    mismatch:boolean; refStart:string; refEnd:string;
  }
  const [stuSearch,setStuSearch]=useState("");
  const [studentMode]=useState<"overview"|"detail">("overview");
  const [studentStaff,setStudentStaff]=useState("");
  const [allStudentColumns,setAllStudentColumns]=useState(false);
  const [timeline,setTimeline]=useState(false);
  
  
  function changeTimeline(v:boolean){setTimeline(v);try{localStorage.setItem("dream-student-calendar",v?"timeline":"calendar");}catch{}}

  const [stuSort,setStuSort]=useState<{key:string;asc:boolean}>({key:"academyStart",asc:true});
  // 날짜 불일치 "확인 처리" — 중도입학/중도아웃 등 의도된 날짜는 확인하면 빨간 표시 해제
  // 키에 날짜가 포함돼 있어 날짜가 또 바뀌면 경고가 다시 살아남 (안전 유지)
  const [stuAck,setStuAck]=useState<string[]>([]);
  const stuAckKey=(s:{booking_id:string;korName:string;engName:string;academyStart:string;academyEnd:string})=>`${s.booking_id}|${s.korName||s.engName}|${s.academyStart}|${s.academyEnd}`;
  useEffect(()=>{
    supabase.from("app_settings").select("value").eq("key","stu_mismatch_ack").maybeSingle()
      .then(({data})=>{if(data&&Array.isArray(data.value))setStuAck(data.value as string[]);});
  },[]);
  async function toggleStuAck(s:{booking_id:string;korName:string;engName:string;academyStart:string;academyEnd:string;refStart?:string;refEnd?:string},on:boolean){
    const key=stuAckKey(s);
    const msg=on
      ?`${s.korName||s.engName} — 이 날짜(${s.academyStart}~${s.academyEnd})가 의도된 값(중도입학/아웃 등)인가요?\n확인 처리하면 빨간 표시가 사라집니다. (날짜가 또 바뀌면 경고가 다시 떠요)`
      :`${s.korName||s.engName} — 확인 처리를 해제할까요? 빨간 경고가 다시 표시됩니다.`;
    if(!confirm(msg))return;
    const next=on?[...stuAck.filter(k=>k!==key),key]:stuAck.filter(k=>k!==key);
    setStuAck(next);
    await fetch(`${process.env.NEXT_PUBLIC_SUPABASE_URL}/rest/v1/app_settings?on_conflict=key`,{method:"POST",headers:{apikey:process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY||"",Authorization:`Bearer ${process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY||""}`,"Content-Type":"application/json",Prefer:"resolution=merge-duplicates"},body:JSON.stringify({key:"stu_mismatch_ack",value:next,updated_at:new Date().toISOString()})}).catch(()=>{});
  }
  const [stuView,setStuView]=useState<"list"|"cal"|"now">("list");
  const [careStudent,setCareStudent]=useState<StudentCareTarget|null>(null);
  const syncRoute=useCallback((pathname:string,tab:string)=>{
    if(pathname.startsWith("/admin/students")){
      setStuOnly(true);setMainTab("students");
      setStuView(tab==="list"?"list":tab==="cal"||tab==="calendar"?"cal":"now");
      return;
    }
    setStuOnly(false);
    if(tab==="students"||tab==="estimate"||tab==="list"||tab==="receipt"||tab==="confirm")setMainTab(tab);
  },[]);
  function openStudentCare(student:StudentRow){
    setCareStudent({bookingId:student.booking_id,sourceIndex:student.sourceIndex,sourceId:student.sourceId,name:student.korName||student.engName||"학생",start:student.academyStart,end:student.academyEnd});
  }
  function selectStudentView(view:"list"|"cal"|"now"){
    setStuView(view);
    router.replace(`/admin/students?tab=${view==="now"?"attending":view}`,{scroll:false});
  }
  const [attWeekOff,setAttWeekOff]=useState<number|null>(null); // null=오늘, n=이번주 기준 주 오프셋
  const [calPrintHalf,setCalPrintHalf]=useState<"all"|"1st"|"2nd">("all");
  const _now=new Date();
  const [stuYear,setStuYear]=useState<string>(String(_now.getFullYear())); // "" = 전체, "2026" 등
  const [stuMonthNum,setStuMonthNum]=useState<string>(String(_now.getMonth()+1).padStart(2,"0")); // "" = 전체, "01"~"12"
  const [stuSpecialPopup,setStuSpecialPopup]=useState<{booking_id:string;current:string}|null>(null);
  const [stuSpecialEdit,setStuSpecialEdit]=useState("");
  // 확정예약 탭 특이사항 펼침 토글 (booking id Set)
  const [expandedSr,setExpandedSr]=useState<Set<string>>(new Set());

  // 모든 예약(bookings)의 students JSONB를 평탄화 + academyStart 빠른순(오름차순)
  // 수업 시작일 = student JSONB academyStart → 없으면 체크인 다음 월요일
  // 수업 종료일 (비통학형) = SSOT 공식: getNextMonday(checkin) + (weeks-1)*7 + 4 (월~금)
  // 수업 종료일 (통학형)  = checkout_date 직전 금요일 (기존 로직)
  // [DIAG] 학생관리 탭에서 사용되는 booking_type 분포 한 번만 확인
  console.log("[stu booking_type values]", Array.from(new Set(bookings.filter(b=>["영수증발행","결제완료","완료"].includes(b.status)).map(b=>String((b as any).booking_type)+"|"+String(b.accom_type)))));
  const studentsList:StudentRow[]=bookings.filter(b=>["영수증발행","결제완료","완료"].includes(b.status)).flatMap(b=>{
    let arr:Record<string,string>[]=[];
    try{
      const parsed=typeof b.students==="string"?JSON.parse(b.students):b.students;
      if(Array.isArray(parsed)) arr=parsed;
    }catch{return[];}
    if(arr.length===0) return [];
    const isCommute=isCommuteBooking(b);
    return arr.map((s,i)=>{
      const weeks=Number(s.academyWeeks||b.accom_weeks||0);
      // 수업 일자 = 손님 세부내역(상세)과 동일하게 "저장값 그대로" 신뢰.
      //  · 학생 JSONB(academyStart/academy_start) → booking.academy_start 순으로 저장값 사용
      //  · 저장값이 없을 때만 derive: 비통학형=체크인 다음 월요일, 통학형=체크인 그대로
      //  · 통학형은 강제 월/금 보정하지 않음(통학형은 임의 요일 시작/종료 가능)
      const storedStart=(s.academyStart||s.academy_start||(b as any).academy_start||"").split("T")[0];
      const storedEnd=(s.academyEnd||s.academy_end||(b as any).academy_end||"").split("T")[0];
      const calStart=storedStart||(isCommute?(b.checkin_date||"").split("T")[0]:getNextMonday(b.checkin_date||""));
      const calEnd=storedEnd||(isCommute?(b.checkout_date||"").split("T")[0]:(weeks>0?calcAcademyEnd(calStart,weeks):""));
      // 정보용 경고: 저장값이 "예약 기준 기대값"과 어긋나면 표시(자동 변경은 안 함)
      //  · 비통학형: 체크인 다음 월요일 + 주수 계산값과 비교
      //  · 통학형: 예약의 수업시작/종료(academy_start/end, 없으면 체크인/아웃)와 비교 — 달력 오표시 방지
      const refStartNC=getNextMonday(b.checkin_date||"");
      const refEndNC=weeks>0?calcAcademyEnd(refStartNC,weeks):"";
      const refStartC=String((b as any).academy_start||b.checkin_date||"").split("T")[0];
      const refEndC=String((b as any).academy_end||b.checkout_date||"").split("T")[0];
      const refStart=isCommute?refStartC:refStartNC;
      const refEnd=isCommute?refEndC:refEndNC;
      // 이미 끝난 예약(종료일·체크아웃 모두 과거)은 경고 제외 — 과거 예약 소음 방지
      const _mmToday=new Date();const _mmTodayStr=`${_mmToday.getFullYear()}-${String(_mmToday.getMonth()+1).padStart(2,"0")}-${String(_mmToday.getDate()).padStart(2,"0")}`;
      const _mmPast=(calEnd||"") < _mmTodayStr && (String(b.checkout_date||"").split("T")[0]||"") < _mmTodayStr;
      const mismatch=!_mmPast&&(isCommute
        ?!!((refStartC&&calStart&&calStart!==refStartC)||(refEndC&&calEnd&&calEnd!==refEndC))
        :(weeks>0&&!!storedStart&&(calStart!==refStartNC||calEnd!==refEndNC)));
      // 달력 표시용 주수: student JSON → booking accom_weeks → start/end 역산 → "?"
      const calWeeks=(()=>{
        if(s.academyWeeks)return String(s.academyWeeks);
        if(b.accom_weeks)return String(b.accom_weeks);
        if(calStart&&calEnd){
          const w=Math.round((new Date(calEnd).getTime()-new Date(calStart).getTime()+3*86400000)/(7*86400000));
          if(w>0)return String(w);
        }
        return"?";
      })();
      return{
        key:b.id+"_"+i,
        assignee:b.assignee||"", care_assignee:b.care_assignee||"",
        sourceIndex:i,
        sourceId:s.id&&s.student_id&&s.id!==s.student_id?"":String(s.id||s.student_id||"").trim(),
        booking_id:b.id,
        reservation_no:b.reservation_no||"",
        status:b.status||"",
        booker_name:b.booker_name||"",
        accom_type:b.accom_type||"",
        house_no:b.house_no||"",
        accom_room:b.accom_room||"",
        agency:b.agency||"",
        balance_date:b.balance_date||"",
        checkin_date:b.checkin_date||"",
        checkout_date:b.checkout_date||"",
        flight_in:b.flight_in||"",
        flight_out:b.flight_out||"",
        special_request:b.special_request||"",
        korName:s.korName||s.name_kr||s.name||s.kor_name||s.korean_name||"",
        engName:s.engName||s.name_en||s.eng_name||s.english_name||"",
        age:String(s.birth_date||s.birthDate||s.birth_year||s.age||""),
        // grade: 한글 라벨로 정규화. s.grade(킨더/주니어) 우선, 없으면 s.level(kinder/junior) 변환
        grade:s.grade||(s.level==="kinder"?"킨더":s.level==="junior"?"주니어":""),
        academyStart:calStart,
        academyEnd:calEnd,
        academyWeeks:s.academyWeeks||"",
        calWeeks,
        photo:s.photo||"",
        mismatch,refStart,refEnd,
      };
    });
  }).sort((a,b)=>new Date(a.academyStart||"9999").getTime()-new Date(b.academyStart||"9999").getTime());

  function exportStudentsXlsx(rows:StudentRow[]){
    const data=rows.map(s=>({
      예약번호:shortNo(s.reservation_no),상태:s.status,
      시작일:s.academyStart,종료일:s.academyEnd,기간:s.academyWeeks?s.academyWeeks+"주":"",
      "킨더/주니어":s.grade||"",
      한글이름:s.korName,영어이름:s.engName,나이:s.age,
      숙소:fmtAccom(s as unknown as Record<string,string>),
      체크인:s.checkin_date,체크아웃:s.checkout_date,
      예약자명:s.booker_name,한국인담당:s.assignee,케어담당:s.care_assignee,잔금일:s.balance_date,
      사진허용:s.photo,특이사항:s.special_request,
    }));
    const ws=XLSX.utils.json_to_sheet(data);const wb=XLSX.utils.book_new();XLSX.utils.book_append_sheet(wb,ws,"학생관리");XLSX.writeFile(wb,"학생관리_"+new Date().toISOString().slice(0,10)+".xlsx");
  }

  /* ── STEP 28: 엑셀 내보내기 ── */
  function exportListXlsx(rows:Booking[]){
    const data=rows.map(b=>({예약번호:b.reservation_no,상태:b.status,담당자:b.assignee||"",예약자명:b.booker_name,학생이름:stuNames(b.students),체크인:b.checkin_date||"",숙소:b.accom_type||"",접수일:fDate(b.created_at)}));
    const ws=XLSX.utils.json_to_sheet(data);const wb=XLSX.utils.book_new();XLSX.utils.book_append_sheet(wb,ws,"부킹리스트");XLSX.writeFile(wb,"부킹리스트_"+new Date().toISOString().slice(0,10)+".xlsx");
  }
  function exportConfirmXlsx(rows:Booking[]){
    const data=rows.map(b=>{const isC=isCommuteBooking(b);const at=(b.accom_type||"").toLowerCase();const cat=getBookingCategory(b as never);return{예약번호:shortNo(b.reservation_no),담당자:b.assignee||"",구성:cat.comp,패키지:cat.pkg,예약자명:b.booker_name,학생이름:stuNames(b.students),체크인:b.checkin_date||"",체크아웃:b.checkout_date||"","숙소/룸":fmtAccom(b),아카데미시작:acaStart(b),항공IN:b.flight_in||"",항공OUT:b.flight_out||"",픽업장소:b.pickup_place||"",드랍장소:b.drop_off||"",유학원:b.agency||"",잔금일:balanceDateOf(b),금액:b.final_price||b.base_price||0};});
    const ws=XLSX.utils.json_to_sheet(data);const wb=XLSX.utils.book_new();XLSX.utils.book_append_sheet(wb,ws,"확정예약");XLSX.writeFile(wb,"확정예약_"+new Date().toISOString().slice(0,10)+".xlsx");
  }

  /* ── STEP 33: 항공권 확인 자동 태스크 생성 ── */
  async function createFlightCheckTasks(){
    const today=new Date();today.setHours(0,0,0,0);
    const targets=confirmList.filter(b=>{
      if(isCancelledBooking(b)||!b.checkin_date)return false;
      const ci=new Date(b.checkin_date);ci.setHours(0,0,0,0);
      const diff=Math.round((ci.getTime()-today.getTime())/(1000*60*60*24));
      return diff>=25&&diff<=35;
    });
    if(targets.length===0){toastErr("체크인 25~35일 이내 예약이 없습니다.");return;}
    // 기존 태스크 조회 (중복 방지 - title에 예약번호 포함 여부)
    const {data:existing,error:eErr}=await supabase.from("staff_tasks").select("title");
    if(eErr){toastErr("staff_tasks 테이블 조회 실패: "+eErr.message);return;}
    const existTitles=new Set((existing??[]).map((t:{title:string})=>t.title));
    const toInsert=targets.filter(b=>{
      const title="✈️ 항공권 확인 - "+b.booker_name+" ("+b.checkin_date+")";
      return !existTitles.has(title);
    }).map(b=>{
      const ci=new Date(b.checkin_date);ci.setDate(ci.getDate()-30);
      const dueStr=ci.toISOString().slice(0,10);
      return{
        title:"✈️ 항공권 확인 - "+b.booker_name+" ("+b.checkin_date+")",
        assignee:b.assignee||"all",
        due:dueStr,
        done:false,
        shared:true,
        note:"예약번호: "+b.reservation_no+"\n체크인: "+b.checkin_date+"\n학생: "+stuNames(b.students),
      };
    });
    if(toInsert.length===0){toastErr("새로 생성할 태스크가 없습니다. (이미 생성됨)");return;}
    const {error:iErr}=await supabase.from("staff_tasks").insert(toInsert);
    if(iErr){toastErr("태스크 생성 실패: "+iErr.message);return;}
    toastOk(toInsert.length+"개 항공권 확인 태스크가 생성됐어요!");
  }

  async function saveNewBooking(){
    if(!newForm.booker_name.trim()){toastErr("예약자명을 입력하세요.");return;}
    setSavingNew(true);
    // 예약번호 생성 (booking/invoice 페이지와 동일 포맷: DA-YYYYMMDD-NNNNNN)
    const _n=new Date();const todayCompact=`${_n.getFullYear()}${String(_n.getMonth()+1).padStart(2,"0")}${String(_n.getDate()).padStart(2,"0")}`;
    const rno="DA-"+todayCompact+"-"+Math.floor(Math.random()*900000+100000);
    const accomDetail:Record<string,unknown>={booking_type:bType};
    if(bType==="dreamhouse"){accomDetail.dh_weeks=newForm.dh_weeks;}
    else if(bType==="dreamhouse_jaypark"){accomDetail.dh_weeks=newForm.dh_weeks;accomDetail.jp_weeks=newForm.jp_weeks;}
    else if(bType==="dreamhouse_cubenine"){accomDetail.dh_weeks=newForm.dh_weeks;accomDetail.cn_period=newForm.cn_period;}
    else if(bType==="jaypark"){accomDetail.jp_weeks=newForm.jp_weeks;}
    else if(bType==="cubenine"){accomDetail.cn_period=newForm.cn_period;}
    else if(bType==="commute"){/* 통학형: 숙소 정보 없음 */}
    else if(bType==="room_only"){accomDetail.room_accom=newForm.room_accom;accomDetail.room_weeks=newForm.room_weeks;}
    // Build flight info JSON
    const flightInfo:Record<string,unknown>={};
    if(!flightIn.undecided){flightInfo.in={airline:flightIn.airline,flight_no:flightIn.flight_no,date:flightIn.date,time:flightIn.time,place:flightIn.place};}else{flightInfo.in={undecided:true};}
    if(!flightOut.undecided){flightInfo.out={airline:flightOut.airline,flight_no:flightOut.flight_no,date:flightOut.date,time:flightOut.time,place:flightOut.place};}else{flightInfo.out={undecided:true};}
    // bookings 테이블용 매핑 (booking_type → accom_type 한글 라벨)
    const BTYPE_KO:Record<string,string>={
      dreamhouse:"드림하우스",
      dreamhouse_jaypark:"드림하우스+제이파크",
      dreamhouse_cubenine:"드림하우스+큐브나인",
      jaypark:"제이파크 단독",
      cubenine:"큐브나인 단독",
      commute:"통학형",
      room_only:"숙소만",
    };
    const flightInStr=flightIn.undecided?"미정":[flightIn.airline,flightIn.flight_no,flightIn.date,flightIn.time].filter(Boolean).join(" ");
    const flightOutStr=flightOut.undecided?"미정":[flightOut.airline,flightOut.flight_no,flightOut.date,flightOut.time].filter(Boolean).join(" ");
    // Insert into bookings via API (옛 테이블, KO 라벨 사용)
    const body:Record<string,unknown>={
      reservation_no:rno,
      accom_type:BTYPE_KO[bType]||bType,
      booker_name:newForm.booker_name.trim(),
      booker_english:newForm.booker_english.trim()||null,
      booker_phone:newForm.booker_phone.trim()||null,
      checkin_date:nbIsCombo?(newSegs[0].checkin||null):(newForm.check_in||null),
      checkout_date:nbIsCombo?(newSegs[1].checkout||null):(newForm.check_out||null),
      seg1_type:nbIsCombo?newSegs[0].type:null,
      seg1_checkin:nbIsCombo?(newSegs[0].checkin||null):null,
      seg1_checkout:nbIsCombo?(newSegs[0].checkout||null):null,
      seg2_type:nbIsCombo?newSegs[1].type:null,
      seg2_checkin:nbIsCombo?(newSegs[1].checkin||null):null,
      seg2_checkout:nbIsCombo?(newSegs[1].checkout||null):null,
      flight_in:flightInStr||null,
      flight_out:flightOutStr||null,
      pickup_place:newForm.pickup_place.trim()||null,
      drop_off:newForm.drop_place.trim()||null,
      agency:newForm.agency.trim()||null,
      special_request:newForm.special_request.trim()||null,
      base_price:payForm.total_amount||0,
      final_price:payForm.total_amount||0,
      status:"접수",
      confirmed:false,
      // accom 분해 컬럼 (bookings 테이블에 존재)
      dh_weeks:(bType==="dreamhouse"||bType==="dreamhouse_jaypark"||bType==="dreamhouse_cubenine")?newForm.dh_weeks:null,
      jp_weeks:(bType==="jaypark"||bType==="dreamhouse_jaypark")?newForm.jp_weeks:null,
      cn_period:(bType==="cubenine"||bType==="dreamhouse_cubenine")?newForm.cn_period:null,
      jp_room_type:(bType==="jaypark"||bType==="dreamhouse_jaypark")?newForm.jp_room_type:null,
      cn_room_type:(bType==="cubenine"||bType==="dreamhouse_cubenine")?newForm.cn_room_type:null,
    };
    const r=await fetch(`${process.env.NEXT_PUBLIC_SUPABASE_URL}/rest/v1/bookings`,{
      method:"POST",headers:{"Content-Type":"application/json","apikey":process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,"Authorization":"Bearer "+process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,"Prefer":"return=representation"},
      body:JSON.stringify(body),
    });
    if(!r.ok){const e=await r.text();toastErr("저장 실패: "+e);setSavingNew(false);return;}
    const inserted=await r.json();
    // Insert accommodation detail into booking_accommodations
    const accomRows:Record<string,unknown>[]=[];
    if(bType==="dreamhouse"||bType==="dreamhouse_jaypark"||bType==="dreamhouse_cubenine"){
      accomRows.push({booking_id:inserted[0]?.id,accommodation_type:"dreamhouse",nights:newForm.dh_weeks*7});
    }
    if(bType==="dreamhouse_jaypark"){accomRows.push({booking_id:inserted[0]?.id,accommodation_type:"jaypark",nights:newForm.jp_weeks*7});}
    if(bType==="dreamhouse_cubenine"){
      const cnDays=newForm.cn_period==="6일"?6:parseInt(newForm.cn_period)*7;
      accomRows.push({booking_id:inserted[0]?.id,accommodation_type:"cubenine",nights:cnDays,package_type:newForm.cn_period});
    }
    if(bType==="jaypark"){accomRows.push({booking_id:inserted[0]?.id,accommodation_type:"jaypark",nights:newForm.jp_weeks*7});}
    if(bType==="cubenine"){
      const cnDays=newForm.cn_period==="6일"?6:parseInt(newForm.cn_period)*7;
      accomRows.push({booking_id:inserted[0]?.id,accommodation_type:"cubenine",nights:cnDays,package_type:newForm.cn_period});
    }
    if(bType==="room_only"){accomRows.push({booking_id:inserted[0]?.id,accommodation_type:newForm.room_accom,nights:newForm.room_weeks*7});}
    // commute(통학형): accomRows 추가 없음
    if(accomRows.length>0){
      await fetch(`${process.env.NEXT_PUBLIC_SUPABASE_URL}/rest/v1/booking_accommodations`,{
        method:"POST",headers:{"Content-Type":"application/json","apikey":process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,"Authorization":"Bearer "+process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!},
        body:JSON.stringify(accomRows),
      });
    }
    // STEP 23: Insert students
    const bookingId=inserted[0]?.id;
    const stuRows=students23.filter(s=>s.name_kr.trim()).map(s=>({
      booking_id:bookingId,name_kr:s.name_kr.trim(),name_en:s.name_en.trim()||null,
      age:s.birth_date||null,level:s.level||null,
    }));
    if(stuRows.length>0&&bookingId){
      const stuR=await fetch(`${process.env.NEXT_PUBLIC_SUPABASE_URL}/rest/v1/students`,{
        method:"POST",headers:{"Content-Type":"application/json","apikey":process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,"Authorization":"Bearer "+process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!},
        body:JSON.stringify(stuRows),
      });
      if(!stuR.ok){console.error("students INSERT failed:",await stuR.text());}
    }
    // bookings.students JSONB도 동기화 (리스트/학생관리 탭이 이 컬럼 참조)
    // /booking·/invoice와 동일하게 JSON.stringify 형태로 저장 (text/jsonb 양쪽 호환)
    if(bookingId){
      // 비통학형: 체크인 다음 월요일이 academy 시작. 통학형: 체크인 그대로
      const isCommuteNew=bType==="commute";
      const academyStartCalc=isCommuteNew?(newForm.check_in||""):(newForm.check_in?getNextMonday(newForm.check_in):"");
      const studentsJsonb=students23.filter(s=>s.name_kr.trim()).map(s=>({
        korName:s.name_kr.trim(),
        engName:s.name_en.trim()||"",
        age:s.birth_date||"",
        grade:"",
        academyStart:academyStartCalc,
        academyEnd:"",
        academyWeeks:"",
        photo:"",
        level:s.level||"",
        birth_date:s.birth_date||"",
      }));
      const patchR=await fetch(`${process.env.NEXT_PUBLIC_SUPABASE_URL}/rest/v1/bookings?id=eq.${bookingId}`,{
        method:"PATCH",headers:{"Content-Type":"application/json","apikey":process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,"Authorization":"Bearer "+process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!},
        // students 컬럼은 jsonb — 배열 그대로 전송 (JSON.stringify 이중 래핑 금지)
        body:JSON.stringify({students:studentsJsonb}),
      });
      if(!patchR.ok){const e=await patchR.text();console.error("bookings.students PATCH failed:",e);toastErr("학생 정보 동기화 실패: "+e+"\n예약은 등록됐지만 리스트에 학생이름이 안 보일 수 있습니다.");}
    }
    setSavingNew(false);setShowNewBooking(false);
    setNewForm({booker_name:"",booker_english:"",booker_phone:"",check_in:"",check_out:"",dh_weeks:2,jp_weeks:1,cn_period:"1주",jp_room_type:"디럭스",cn_room_type:"디럭스",room_accom:"dreamhouse",room_weeks:1,pickup_place:"",drop_place:"",agency:"",special_request:""});
    setBType("dreamhouse");
    setFlightIn({...emptyFlight,undecided:false});setFlightOut({...emptyFlight,undecided:false});
    setStudents23([{...emptyStudent}]);
    setPayForm({total_amount:0,deposit_amount:0,deposit_paid:false,payment_memo:""});
    await load(); // 리스트 새로고침
    toastOk("새 예약이 등록되었습니다!");
  }

  async function saveNewNonPackage(){
    if(!newForm.booker_name.trim()){toastErr("예약자명을 입력하세요.");return;}
    if(!newForm.check_in){toastErr(npType==='commute'?"수업시작 날짜를 입력하세요.":"체크인 날짜를 입력하세요.");return;}
    if(!newForm.check_out){toastErr(npType==='commute'?"수업종료 날짜를 입력하세요.":"체크아웃 날짜를 입력하세요.");return;}
    setSavingNew(true);
    const _n2=new Date();const today=`${_n2.getFullYear()}${String(_n2.getMonth()+1).padStart(2,"0")}${String(_n2.getDate()).padStart(2,"0")}`;
    const reservationNo=`DA-${today}-${Math.floor(Math.random()*900000+100000)}`;
    const accomTypeMap:Record<string,string>={dh_only:"드림하우스 단독",jp_only:"제이파크 단독",cn_only:"큐브나인 단독",commute:"통학형"};
    const accomType=accomTypeMap[npType];
    const isCommuteNP=npType==='commute';
    const payload:any={
      reservation_no:reservationNo,status:"접수",
      booker_name:newForm.booker_name.trim(),
      booker_english:newForm.booker_english.trim()||null,
      booker_phone:newForm.booker_phone.trim()||null,
      checkin_date:newForm.check_in||null,
      checkout_date:newForm.check_out||null,
      accom_type:accomType,
      accom_weeks:0,
      pickup_place:newForm.pickup_place.trim()||null,
      drop_off:newForm.drop_place.trim()||null,
      agency:newForm.agency.trim()||null,
      special_request:newForm.special_request.trim()||null,
    };
    if(isCommuteNP)payload.booking_type='commute';
    // 🏠 드림하우스 만실 경고 (어드민은 확인 후 진행 가능)
    if(!isCommuteNP&&String(payload.accom_type||"").includes("드림하우스")&&payload.checkin_date&&payload.checkout_date){
      try{
        const av=await fetch(`/api/dreamhouse/availability?ci=${payload.checkin_date}&co=${payload.checkout_date}`).then(r=>r.json());
        if(Array.isArray(av.fullDates)&&av.fullDates.length>0){
          const list=av.fullDates.slice(0,5).map((d:string)=>d.slice(5).replace("-","/")).join(", ")+(av.fullDates.length>5?` 외 ${av.fullDates.length-5}일`:"");
          if(!confirm(`⚠️ 만실 경고 — 이 기간 드림하우스가 가득 찼습니다!\n만실 날짜: ${list}\n\n그래도 접수할까요? (오버부킹 주의)`)){setSavingNew(false);return;}
        }
      }catch{/* 확인 실패 시 진행 */}
    }
    // 동명이인 자동 구분 — 활성 예약에 같은 이름 있으면 B, C… 자동 부여
    try{
      const uniq=await ensureUniqueBookerName(supabase as never,payload.booker_name);
      if(uniq.changed){payload.booker_name=uniq.name;toastOk(`동명이인 예약이 있어 "${uniq.name}"(으)로 등록합니다`);}
    }catch{/* 실패해도 등록은 진행 */}
    const {data:inserted,error}=await supabase.from("bookings").insert(payload).select();
    if(error){toastErr("저장 실패: "+error.message);setSavingNew(false);return;}
    const bookingId=inserted?.[0]?.id;
    if(bookingId){
      const studentRows=students23.filter(s=>s.name_kr.trim()).map(s=>({
        booking_id:bookingId,name_kr:s.name_kr.trim(),name_en:s.name_en.trim()||null,
        age:s.birth_date||null,
        level:s.level==="kinder"?"kinder":(s.level==="junior"?"junior":null),
        academy_start:newForm.check_in||null,
        academy_end:newForm.check_out||null,
      }));
      if(studentRows.length>0)await supabase.from("students").insert(studentRows);
      const studentsJsonb=students23.filter(s=>s.name_kr.trim()).map(s=>({
        korName:s.name_kr.trim(),engName:s.name_en.trim()||"",
        academyStart:newForm.check_in||"",academyEnd:newForm.check_out||"",
        academyWeeks:"",photo:"",level:s.level||"",birth_date:s.birth_date||"",
      }));
      if(studentsJsonb.length>0){
        await fetch(`${process.env.NEXT_PUBLIC_SUPABASE_URL}/rest/v1/bookings?id=eq.${bookingId}`,{
          method:"PATCH",headers:{"Content-Type":"application/json","apikey":process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,"Authorization":"Bearer "+process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!},
          body:JSON.stringify({students:studentsJsonb}),
        });
      }
    }
    setSavingNew(false);setShowNewBooking(false);
    setNewForm({booker_name:"",booker_english:"",booker_phone:"",check_in:"",check_out:"",dh_weeks:2,jp_weeks:1,cn_period:"1주",jp_room_type:"디럭스",cn_room_type:"디럭스",room_accom:"dreamhouse",room_weeks:1,pickup_place:"",drop_place:"",agency:"",special_request:""});
    setNpType('dh_only');setStudents23([{...emptyStudent}]);
    await load();
    toastOk("비패키지 예약이 등록되었습니다!");
  }

  useEffect(()=>{
    if(typeof window==='undefined')return;
    if(isAdminAuthed()){setAuthed(true);}
    else{window.location.href="/admin";}
  },[]);

  // URL ?tab= 파라미터로 진입 탭 선택 (예: ?tab=confirmed → 확정 예약 탭)
  useEffect(()=>{
    if(typeof window==='undefined')return;
    const tab=new URLSearchParams(window.location.search).get("tab");
    if(!tab)return;
    const map:Record<string,"newlist"|"list"|"receipt"|"confirm"|"estimate"|"students">={
      confirmed:"confirm",confirm:"confirm",newlist:"newlist",list:"list",
      receipt:"receipt",estimate:"estimate",students:"students",
    };
    const m=map[tab];
    if(m)setMainTab(m);
    // 허브 "과거 예약" 진입: 확정예약 탭을 "지난·졸업"으로 열기
    const period=new URLSearchParams(window.location.search).get("period");
    if(period==="past"){setMainTab("confirm");setConfirmPeriod("지난");}
  },[]);

  // 담당자 목록 — staff_accounts(korean_admin·활성) 동적 로딩, 실패 시 폴백
  useEffect(()=>{
    fetch('/api/admin/staff-accounts?role=korean_admin&active=true')
      .then(r=>r.json())
      .then(data=>{
        const names=(((data&&data.staff)||[]) as {name:string}[]).map(s=>s.name).filter(Boolean);
        setAssignees(names.length?names:["May","Candice"]);
      })
      .catch(()=>setAssignees(["May","Candice"]));
  },[]);

  async function cancelBooking(b: Booking){
    if(!confirm("이 예약을 취소 처리할까요?\n"+(b.booker_name||"")+" / "+(b.reservation_no||"")+"\n\n· 예약 기록은 삭제되지 않고 \"취소\" 상태로 보존됩니다.\n· 룸/수량 자리는 즉시 반환됩니다.\n· 다온맘 현황 페이지에도 \"취소\"로 표시됩니다."))return;
    const {error}=await supabase.from("bookings").update({status:"취소",daon_stage:"취소"}).eq("id",b.id);
    if(error){alert("취소 실패: "+error.message);return;}
    try{const {data:st}=await supabase.from("app_settings").select("value").eq("key","cube9_room_blocks").maybeSingle();const bl=(Array.isArray(st?.value)?st!.value:[]) as {booking_id?:string}[];if(bl.some(x=>x.booking_id===b.id)){await supabase.from("app_settings").upsert({key:"cube9_room_blocks",value:bl.filter(x=>x.booking_id!==b.id)},{onConflict:"key"});}}catch{}
    load();
  }
  const load=useCallback(async()=>{
    setLoading(true);
    const {data,error}=await supabase.from("bookings").select("*").order("checkin_date",{ascending:true});
    if(error){console.error(error);toastErr("데이터 로드 실패");}
    if(data){
      // 과거 예약 자동 완료 처리: 체크아웃 지난 영수증발행/결제완료 → 완료
      const today=new Date();today.setHours(0,0,0,0);
      const todayStr=`${today.getFullYear()}-${String(today.getMonth()+1).padStart(2,"0")}-${String(today.getDate()).padStart(2,"0")}`;
      const pastIds=(data as any[]).filter(b=>{
        if(!["영수증발행","결제완료"].includes(b.status))return false;
        const co=b.checkout_date||"";
        if(co&&co<todayStr)return true;
        // 통학형: checkout_date 없으면 academy_end나 students JSONB의 academyEnd 확인
        if(!co&&b.checkin_date&&b.checkin_date<todayStr){
          try{
            const stu=typeof b.students==="string"?JSON.parse(b.students):b.students;
            if(Array.isArray(stu)&&stu.length>0){
              const ends=stu.map((s:any)=>s.academyEnd||s.academy_end||"").filter(Boolean);
              if(ends.length>0&&ends.every((e:string)=>e<todayStr))return true;
            }
          }catch{}
          // checkin 3개월 이상 지났으면 완료 처리
          const ci=new Date(b.checkin_date);
          if((today.getTime()-ci.getTime())>90*86400000)return true;
        }
        return false;
      }).map((b:any)=>b.id);
      if(pastIds.length>0){
        await supabase.from("bookings").update({status:"완료",updated_at:new Date().toISOString()}).in("id",pastIds);
        data.forEach((b:any)=>{if(pastIds.includes(b.id))b.status="완료";});
        console.log(`[auto-complete] ${pastIds.length}건 과거 예약 → 완료 처리`);
      }
      setBookings(data as Booking[]);
    }
    setLoading(false);
  },[]);

  useEffect(()=>{if(authed)load();},[authed,load]);

  if(!authed) return null;

  const _todayStr=(()=>{const d=new Date();d.setHours(0,0,0,0);return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,"0")}-${String(d.getDate()).padStart(2,"0")}`;})();
  // 예약 종료일 추정 (checkout_date → students academyEnd → checkin+12주)
  function estimateEnd(b:Booking):string{
    if(b.checkout_date)return b.checkout_date;
    try{
      const stu=typeof b.students==="string"?JSON.parse(b.students):b.students;
      if(Array.isArray(stu)&&stu.length>0){
        const ends=(stu as any[]).map(s=>s.academyEnd||s.academy_end||"").filter(Boolean).sort();
        if(ends.length>0)return ends[ends.length-1];
      }
    }catch{}
    if(b.checkin_date){const d=new Date(b.checkin_date);d.setDate(d.getDate()+84);return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,"0")}-${String(d.getDate()).padStart(2,"0")}`;}
    return "9999-12-31";
  }
  const isPast=(b:Booking)=>estimateEnd(b)<_todayStr;
  const _stBase=filter==="전체"?bookings.filter(b=>b.status!=="완료"||!!listSearch.trim()):filter==="취소"?bookings.filter(b=>String(b.status||"").includes("취소")):bookings.filter(b=>b.status===filter);
  // 다온맘 미입금(룸확보 전) 건은 예약내역에서 제외 — 부킹리스트·다온맘 탭에서만 관리 (취소 필터는 예외)
  const _stBase2=filter==="취소"?_stBase:_stBase.filter(b=>isCancelledBooking(b)||!(b.agency==="다온맘"&&!(Number((b as unknown as Record<string,unknown>).paid_amount)>0)));
  const statusFiltered=_stBase2;
  const filtered=listSearch.trim()?statusFiltered:listPeriod==="현재"?statusFiltered.filter(b=>!isPast(b)):listPeriod==="지난"?statusFiltered.filter(b=>isPast(b)):statusFiltered;
  const searchedList=filtered.filter(b=>!!listSearch.trim()||!checkinMonth||(checkinMonth==="undated"?!b.checkin_date:String(b.checkin_date||"").slice(0,7)===checkinMonth)).filter(b=>{if(!listSearch)return true;const q=listSearch.toLowerCase();return[b.reservation_no,b.booker_name,stuNames(b.students),b.assignee,b.accom_type,b.checkin_date,b.agency].some(v=>v&&v.toLowerCase().includes(q));}).slice().sort((x,y)=>String(x.checkin_date||"9999").localeCompare(String(y.checkin_date||"9999"))||String(x.reservation_no||"").localeCompare(String(y.reservation_no||"")));
  const pastCount=statusFiltered.filter(b=>isPast(b)).length;
  const rcpList=bookings.filter(b=>{
    if(excludedDepositCancellation(b))return false;
    const q=receiptSearch.trim().toLowerCase();
    if(q&&![b.booker_name,b.reservation_no,stuNames(b.students)].some(v=>String(v||'').toLowerCase().includes(q)))return false;
    if(!receiptSearch.trim() && receiptMonth && (receiptMonth==="undated"?!!balanceDateOf(b):balanceDateOf(b).slice(0,7)!==receiptMonth))return false;
    if(paidCancellation(b))return true;
    if(!["영수증발행","완료"].includes(b.status))return false;
    // 과거 예약(체크아웃 지난) 제외 — 현재+미래만
    const co=b.checkout_date||"";
    if(!receiptSearch.trim()&&co&&co<_todayStr)return false;
    return true;
  });
  const confirmList=bookings.filter(b=>!excludedDepositCancellation(b)&&(["영수증발행","결제완료","완료"].includes(b.status)||paidCancellation(b)));
  const confirmFiltered=confirmFilter==="전체"?confirmList:confirmList.filter(b=>b.status===confirmFilter);

  function getDday(dateStr?:string){
    if(!dateStr)return null;
    const today=new Date();today.setHours(0,0,0,0);
    const target=new Date(dateStr);target.setHours(0,0,0,0);
    const diff=Math.round((target.getTime()-today.getTime())/(1000*60*60*24));
    if(diff===0)return{label:"D-Day",color:"#dc2626"};
    if(diff>0)return{label:"D-"+diff,color:diff<=7?"#dc2626":diff<=30?"#ea580c":"#16a34a"};
    return{label:"D+"+Math.abs(diff),color:"#94a3b8"};
  }

  function getBalanceDday(dateStr?:string){
    if(!dateStr)return null;
    const today=new Date();today.setHours(0,0,0,0);
    const target=new Date(dateStr);target.setHours(0,0,0,0);
    const diff=Math.round((target.getTime()-today.getTime())/(1000*60*60*24));
    if(diff<0)return{label:"잔금초과",color:"#dc2626"};
    if(diff===0)return{label:"잔금오늘",color:"#dc2626"};
    if(diff<=14)return{label:"잔금D-"+diff,color:"#ea580c"};
    return null;
  }

  return(<><Suspense fallback={null}><BookingRouteSync onChange={syncRoute}/></Suspense><datalist id="agencyOpts">{AGENCY_PRESETS.map(a=><option key={a.name} value={a.name}/>)}</datalist>
    <style>{`
*{box-sizing:border-box;margin:0;padding:0;}body{font-family:'Noto Sans KR',sans-serif;background:#f1f5f9;color:#1a1a2e;}
.aw{max-width:1720px;margin:0 auto;padding:24px;}
.ah{display:flex;justify-content:space-between;align-items:center;margin-bottom:16px;flex-wrap:wrap;gap:12px;}.ah h1{font-size:22px;font-weight:800;}
.ah-right{display:flex;gap:8px;align-items:center;}
.ah-btn{padding:8px 16px;font-size:13px;font-weight:600;border-radius:8px;border:none;cursor:pointer;font-family:'Noto Sans KR',sans-serif;}
.ah-new{background:#1a6fc4;color:#fff;text-decoration:none;display:inline-flex;align-items:center;padding:8px 16px;font-size:13px;font-weight:600;border-radius:8px;}.ah-new:hover{background:#0d3d7a;}
.ah-ref{background:#f1f5f9;color:#1a1a2e;border:1px solid #e2e8f0;}.ah-ref:hover{background:#e2e8f0;}
.ah-home{color:#6b7c93;font-size:13px;text-decoration:none;font-weight:600;}.ah-home:hover{color:#1a6fc4;}
.main-tabs{display:flex;gap:4px;background:#fff;padding:4px;border-radius:10px;margin-bottom:16px;box-shadow:0 2px 8px rgba(0,0,0,0.06);}
.main-tab{flex:1;padding:12px 8px;font-size:13px;font-weight:700;text-align:center;border:none;border-radius:8px;cursor:pointer;font-family:'Noto Sans KR',sans-serif;background:transparent;color:#6b7c93;transition:all 150ms;white-space:nowrap;}.main-tab:hover{color:#1a1a2e;}.main-tab.ac{background:#1a6fc4;color:#fff;}
.sub-tabs{display:flex;gap:4px;margin-bottom:12px;flex-wrap:wrap;}
.sub-tab{padding:6px 14px;font-size:12px;font-weight:600;border:none;border-radius:7px;cursor:pointer;font-family:'Noto Sans KR',sans-serif;background:#fff;color:#6b7c93;transition:all 150ms;}.sub-tab:hover{color:#1a1a2e;}.sub-tab.ac{background:#1a6fc4;color:#fff;}
.tbl-w{width:100%;background:#fff;border-radius:12px;overflow-x:auto;box-shadow:0 2px 12px rgba(0,0,0,0.06);}
.tbl{width:100%;border-collapse:collapse;min-width:850px;}
.tbl th{font-size:11px;font-weight:700;color:#6b7c93;padding:12px 12px;text-align:left;background:#f8fafc;border-bottom:1px solid #e2e8f0;white-space:nowrap;}
.tbl td{font-size:13px;padding:10px 12px;border-bottom:1px solid #f1f5f9;color:#1a1a2e;white-space:nowrap;}
.tbl tbody tr:hover td{background:#f8fafc;cursor:pointer;}
.tbl td.wrap{white-space:normal;min-width:120px;max-width:200px;word-break:break-word;font-size:12px;}
.badge{display:inline-block;padding:3px 10px;border-radius:12px;font-size:11px;font-weight:700;}
.empty{text-align:center;padding:40px;color:#94a3b8;font-size:14px;}
.asg{border:1px solid #e2e8f0;border-radius:6px;padding:4px 8px;font-size:12px;background:#fff;font-family:'Noto Sans KR',sans-serif;cursor:pointer;outline:none;}.asg:focus{border-color:#1a6fc4;}
.student-care-button{display:inline-flex;align-items:center;justify-content:center;min-height:34px;padding:6px 12px;border:1px solid #c7d2fe;border-radius:6px;background:#eef2ff;color:#3730a3;font-size:12px;font-weight:700;font-family:inherit;cursor:pointer;white-space:nowrap;}.student-care-button:hover{background:#e0e7ff;}.student-care-button:focus-visible{outline:3px solid #818cf8;outline-offset:2px;}
.student-care-dialog{position:fixed;inset:0;margin:auto;width:min(1080px,calc(100vw - 32px));height:calc(100dvh - 48px);max-height:calc(100dvh - 48px);padding:0;border:1px solid #cbd5e1;border-radius:12px;box-shadow:0 24px 70px rgba(15,23,42,.3);overflow:hidden;background:#f5f7fa;color:#20364a;}.student-care-dialog::backdrop{background:rgba(15,23,42,.45);}.student-care-dialog[open]{display:flex;flex-direction:column;}.student-care-dialog>header{display:flex;justify-content:space-between;align-items:center;gap:16px;padding:14px 20px;background:#fff;border-bottom:1px solid #dce3eb;}.student-care-dialog h2{font-size:17px;font-weight:750;margin:0;}.student-care-dialog header p{font-size:12px;color:#64748b;margin-top:4px;}.student-care-dialog header button{padding:8px 12px;min-height:38px;border:1px solid #cbd5e1;border-radius:6px;background:#fff;font:inherit;font-size:13px;color:#475569;cursor:pointer;white-space:nowrap;}.student-care-dialog iframe{width:100%;flex:1;min-height:0;border:0;background:#f5f7fa;}
@media(max-width:600px){.student-care-dialog{width:calc(100vw - 16px);height:calc(100dvh - 16px);max-height:calc(100dvh - 16px);border-radius:9px;}.student-care-dialog>header{padding:12px;}.student-care-dialog h2{font-size:15px;}.student-care-button{min-height:38px;}}
.act{padding:4px 10px;font-size:11px;font-weight:700;border:none;border-radius:6px;cursor:pointer;font-family:'Noto Sans KR',sans-serif;margin-right:4px;}
.act-b{background:#1a6fc4;color:#fff;}.act-b:hover{background:#0d3d7a;}
.act-g{background:#16a34a;color:#fff;}.act-g:hover{background:#15803d;}
.act-r{background:#fef2f2;color:#dc2626;border:1px solid #fecaca;}.act-r:hover{background:#fee2e2;}
.dday{display:inline-block;font-size:11px;font-weight:700;padding:2px 7px;border-radius:10px;background:#f0fdf4;}
.ss-w{width:100%;background:#fff;border-radius:12px;overflow-x:auto;box-shadow:0 2px 12px rgba(0,0,0,0.06);border:1px solid #e2e8f0;}
.ss{width:100%;border-collapse:collapse;min-width:1200px;table-layout:auto;}
.ss th{font-size:10px;font-weight:700;color:#6b7c93;padding:6px 4px;text-align:left;background:#f1f5f9;border:1px solid #e2e8f0;white-space:nowrap;cursor:pointer;user-select:none;position:relative;}.ss th:hover{background:#e2e8f0;}
.ss th .arr{margin-left:1px;font-size:9px;color:#94a3b8;}
.ss th .arr.ac{color:#1a6fc4;}
.ss td{font-size:11px;padding:5px 4px;border:1px solid #f1f5f9;color:#1a1a2e;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:140px;}
.ss tbody tr:hover td{background:#eff6ff;}
.ss tbody tr.confirmed-row td{background:#f0fdf4;}
.cancelled-booking,.tbl tbody tr.cancelled-booking td,.ss tbody tr.cancelled-booking td{background:#fee2e2!important;}
.cancelled-booking td:not(:last-child){text-decoration:line-through;text-decoration-color:#ef4444;}
.cancel-label{display:inline-block;background:#dc2626;color:white;border-radius:4px;padding:2px 6px;margin-right:5px;font-size:11px;text-decoration:none;white-space:nowrap;}
.cancelled-booking:hover td{background:#fecaca!important;}
.ss td.wrap{white-space:normal;min-width:80px;max-width:140px;word-break:break-word;overflow:hidden;}
.ss .chk{width:16px;height:16px;cursor:pointer;accent-color:#16a34a;}
.cf-search{display:flex;gap:8px;align-items:center;margin-bottom:10px;flex-wrap:wrap;}
.cf-search input{padding:7px 12px;border:1px solid #e2e8f0;border-radius:8px;font-size:13px;width:260px;outline:none;font-family:'Noto Sans KR',sans-serif;}.cf-search input:focus{border-color:#1a6fc4;}
.cf-search .cnt{font-size:12px;color:#6b7c93;}
.cal-wrap{width:100%;background:#fff;border-radius:12px;overflow-x:auto;box-shadow:0 2px 12px rgba(0,0,0,0.06);border:1px solid #e2e8f0;padding:14px;}
.cal-tbl{width:100%;border-collapse:collapse;table-layout:fixed;min-width:1000px;}
.cal-tbl th{font-size:11px;font-weight:700;color:#475569;padding:8px 6px;background:#f8fafc;border:1px solid #e2e8f0;text-align:center;}
.cal-tbl td{vertical-align:top;padding:6px;border:1px solid #e2e8f0;font-size:12px;min-height:100px;}
.cal-side{background:#f5f3ff;color:#4c1d95;font-weight:700;text-align:center;width:100px;}
.cal-side .cal-total{margin-top:6px;padding-top:6px;border-top:1px solid #ddd6fe;font-size:14px;color:#6d28d9;}
.cal-cell .cal-d{font-weight:800;color:#1a1a2e;font-size:12px;margin-bottom:3px;}
.cal-cell.out-month{background:#fafafa;}.cal-cell.out-month .cal-d{color:#cbd5e1;}
.cal-newin{background:#dcfce7;color:#166534;font-weight:700;padding:2px 5px;border-radius:4px;font-size:10px;display:block;margin-bottom:3px;}
.cal-out{background:#eff6ff;color:#1d4ed8;font-weight:700;padding:2px 5px;border-radius:4px;font-size:10px;display:block;margin-bottom:3px;}
.cal-stu-list{display:flex;flex-direction:column;gap:3px;margin-top:3px;}
.cal-stu-in,.cal-stu-out{font-size:12px;line-height:1.4;white-space:normal;word-break:break-word;overflow-wrap:anywhere;}
.cal-stu-in{color:#15803d;}.cal-stu-out{color:#1d4ed8;}
.cal-stu-in b,.cal-stu-out b{font-weight:700;}
.cal-stu-in .pm,.cal-stu-out .pm{font-weight:900;margin-right:2px;}
.cal-stu-in .en,.cal-stu-out .en{color:#94a3b8;font-weight:500;font-size:11px;}
.cal-stu-in .meta,.cal-stu-out .meta{color:#64748b;font-weight:500;font-size:10.5px;}
.cal-stu-in .kbadge,.cal-stu-out .kbadge{display:inline-block;color:#1a1a2e;font-weight:800;margin-right:1px;}
@media(max-width:700px){.main-tabs{display:grid;grid-template-columns:1fr 1fr;}.main-tab{font-size:11px;padding:10px 4px;}.aw{padding:16px 12px;}.ah{flex-direction:column;align-items:stretch;}.ah h1{text-align:center;font-size:18px;}.ah-right{justify-content:center;flex-wrap:wrap;}.tbl-w{display:none;}.mob-cards{display:flex !important;}.ah-btn,.ah-new,.sub-tab{min-height:44px;display:inline-flex;align-items:center;justify-content:center;}.pw-b{min-height:44px;}}
/* 인쇄 측정용 시뮬레이션 (한 장 자동 축소 계산) */
.print-sim .cal-tbl th{font-size:9px !important;padding:4px 3px !important;}
.print-sim .cal-tbl td{font-size:8px !important;padding:3px !important;height:auto !important;min-height:60px;}
.print-sim .cal-side{width:80px !important;}
.print-sim .cal-cell .cal-d{font-size:9px !important;margin-bottom:2px !important;}
.print-sim .cal-newin,.print-sim .cal-out{font-size:7px !important;padding:1px 3px !important;margin-bottom:2px !important;}
.print-sim .cal-stu-in,.print-sim .cal-stu-out{font-size:8px !important;line-height:1.25 !important;white-space:normal !important;}
.print-sim .cal-stu-list{max-height:none !important;overflow:visible !important;}
.print-sim .cal-title{font-size:14px !important;}
@media print{
  @page{size:A4 landscape;margin:8mm;}
  body{background:#fff !important;font-size:9px !important;-webkit-print-color-adjust:exact !important;print-color-adjust:exact !important;}
  *{-webkit-print-color-adjust:exact !important;print-color-adjust:exact !important;}
  /* 헤더·탭·필터·검색·토글버튼·이전다음달 버튼 모두 숨김 */
  .ah,.main-tabs,.cf-search,.sub-tabs,.no-print{display:none !important;}
  /* 페이지 컨테이너 padding/max-width 제거 */
  .aw{padding:0 !important;max-width:none !important;}
  /* 달력 컨테이너 — 그림자/보더 제거 */
  .cal-wrap{box-shadow:none !important;border:none !important;padding:0 !important;overflow:visible !important;zoom:var(--cal-print-zoom,1);}
  /* 7열이 A4 가로에 꽉 차도록 min-width 해제 */
  .cal-tbl{min-width:0 !important;width:100% !important;table-layout:fixed !important;}
  .cal-tbl th{font-size:9px !important;padding:4px 3px !important;}
  .cal-tbl td{font-size:8px !important;padding:3px !important;height:auto !important;min-height:60px;}
  .cal-side{width:80px !important;}
  .cal-cell .cal-d{font-size:9px !important;margin-bottom:2px !important;}
  .cal-newin,.cal-out{font-size:7px !important;padding:1px 3px !important;margin-bottom:2px !important;}
  .cal-stu-in,.cal-stu-out{font-size:8px !important;line-height:1.25 !important;white-space:normal !important;}
  .cal-stu-list{max-height:none !important;overflow:visible !important;}
  .cal-stu-in .en,.cal-stu-out .en{font-size:7.5px !important;}.cal-stu-in .meta,.cal-stu-out .meta{font-size:7px !important;}
  /* 월 타이틀 가운데 정렬 */
  .cal-title{text-align:center !important;width:100%;font-size:14px !important;margin-bottom:6mm !important;}
  /* 등원중 리스트 인쇄 */
  .att-wrap .ss{min-width:0 !important;width:100% !important;font-size:10.5px !important;}
  .att-wrap .ss th,.att-wrap .ss td{padding:5px 6px !important;}
  .att-wrap .ss-w{box-shadow:none !important;border:1px solid #ddd !important;overflow:visible !important;}
}
  `}</style>

  <div className={stuOnly?`aw student-shell design-${studentMode==="overview"?"one":"two"}`:"aw"}>
    <div className="ah">
      <h1>{stuOnly?<><span className="student-brand">DA</span><span>학생 관리<small className="student-subtitle">DREAM ACADEMY · STUDENT WORKSPACE</small></span></>:"예약 관리"}</h1>
      <div className="ah-right">
        {!stuOnly&&<a className="ah-btn" href="/booking" target="_blank" rel="noopener noreferrer" style={{background:"#7c3aed",color:"#fff",border:"none",textDecoration:"none"}}>📋 패키지</a>}
        {!stuOnly&&<a className="ah-btn" href="/booking2" target="_blank" rel="noopener noreferrer" style={{background:"#fff",color:"#475569",border:"1px solid #cbd5e1",textDecoration:"none"}}>📋 비패키지</a>}
        <button className="ah-btn ah-ref" onClick={load} disabled={loading}>{loading?"로딩...":"새로고침"}</button>
      </div>
    </div>

    {stuOnly&&<StudentIntakeExport students={studentsList} loading={loading}/>}
    {stuOnly?(
    <div className="main-tabs">
      <button className={`main-tab${stuView==="now"?" ac":""}`} onClick={()=>selectStudentView("now")}>{studentMode==="detail"?"학생 현황":"🏫 등원중 · 재학"}</button>
      <button className={`main-tab${stuView==="list"?" ac":""}`} onClick={()=>selectStudentView("list")}>{studentMode==="detail"?"전체 학생":"📋 학생 리스트"}</button>
      <button className={`main-tab${stuView==="cal"?" ac":""}`} onClick={()=>selectStudentView("cal")}>{studentMode==="detail"?"수업 일정":"📅 달력"}</button>
    </div>
    ):(
    <div className="main-tabs">
      <button className={`main-tab${mainTab==="estimate"?" ac":""}`} onClick={()=>setMainTab("estimate")}>📊 견적</button>
      <button className={`main-tab${mainTab==="newlist"?" ac":""}`} onClick={()=>setMainTab("newlist")}>📋 부킹 리스트{(()=>{const n=bookings.filter(b=>b.status==="접수"||b.status==="접수중").length;return n>0&&<span style={{background:"#e85d35",color:"#fff",borderRadius:10,padding:"1px 7px",fontSize:11,marginLeft:4,fontWeight:700}}>{n}</span>;})()}</button>
      <button className={`main-tab${mainTab==="list"?" ac":""}`} onClick={()=>setMainTab("list")}>📄 예약내역{(()=>{const _t=calYmd(new Date());const n=bookings.filter(b=>(b.accom_type||"").includes("드림하우스")&&!String(b.house_no||b.accom_room||"").trim()&&!(b.status||"").includes("취소")&&(!b.checkout_date||String(b.checkout_date).slice(0,10)>=_t)).length;return n>0?<span style={{background:"#dc2626",color:"#fff",borderRadius:10,padding:"1px 7px",fontSize:11,marginLeft:4,fontWeight:700}}>❗{n}</span>:null;})()}</button>
      <button className={`main-tab${mainTab==="receipt"?" ac":""}`} onClick={()=>setMainTab("receipt")}>🧾 영수증</button>
      <button className={`main-tab${mainTab==="confirm"?" ac":""}`} onClick={()=>setMainTab("confirm")}>✅ 확정 예약</button>
    </div>
    )}

    {!stuOnly&&(mainTab==="list"||mainTab==="receipt")&&<div style={{display:"flex",alignItems:"center",gap:10,flexWrap:"wrap",margin:"12px 0"}}>
      <label htmlFor="booking-checkin-month" style={{fontWeight:700}}>{mainTab==="receipt"?"잔금일 월":"체크인 월"}</label>
      <select id="booking-checkin-month" value={mainTab==="receipt"?receiptMonth:checkinMonth} onChange={e=>(mainTab==="receipt"?setReceiptMonth:setCheckinMonth)(e.target.value)} style={{padding:"9px 12px",border:"1px solid #d1d5db",borderRadius:8,background:"white",fontSize:14}}>
        <option value="">전체 월</option>
        {Array.from(new Set(bookings.map(b=>(mainTab==="receipt"?balanceDateOf(b):String(b.checkin_date||"")).slice(0,7)).filter(m=>/^\d{4}-\d{2}$/.test(m)))).sort().map(m=><option key={m} value={m}>{m.slice(0,4)}년 {Number(m.slice(5))}월</option>)}
        <option value="undated">{mainTab==="receipt"?"잔금일 미정":"체크인 미정"}</option>
      </select>
      <span style={{fontSize:13,color:"#64748b"}}>{mainTab==="receipt"?"잔금일 기준":"체크인 기준"} · {mainTab==="list"?searchedList.length:rcpList.length}건</span>
      {(mainTab==="receipt"?receiptMonth:checkinMonth)&&<button className="sub-tab" onClick={()=>(mainTab==="receipt"?setReceiptMonth:setCheckinMonth)("")}>전체 월 보기</button>}
    </div>}
    <div className={stuOnly?"student-content":undefined}>
    {stuOnly&&studentMode==="detail"&&<><h2 className="student-layout-title">{stuView==="now"?"지금 다니는 학생":stuView==="list"?"전체 학생":"수업 일정"}</h2><p className="student-layout-caption">{stuView==="now"?"명단에서 학생을 선택하면 오른쪽에서 바로 확인합니다.":stuView==="list"?"필요한 항목을 모아 보고 예약과 학생케어로 연결합니다.":"학생별 수업 기간과 주간 재학 인원을 확인합니다."}</p></>}
    {/* ── 탭0: 신규 접수 예약 ── */}
    {mainTab==="newlist"&&(()=>{
      const newBookings=bookings.filter(b=>b.status==="접수"||b.status==="접수중").filter(b=>{if(!newSearch)return true;const q=newSearch.toLowerCase();return [b.booker_name,stuNames(b.students),b.reservation_no,b.accom_type].some(v=>v&&String(v).toLowerCase().includes(q));}).slice().sort((x,y)=>String(x.created_at||"").localeCompare(String(y.created_at||"")));
      return(<div>
        <div style={{marginBottom:12,display:"flex",alignItems:"center",gap:8}}>
          <span style={{fontSize:14,fontWeight:700}}>📋 신규 접수 예약</span><input type="text" placeholder="🔍 예약자, 학생, 예약번호" value={newSearch} onChange={e=>setNewSearch(e.target.value)} style={{marginLeft:10,fontSize:12,padding:"5px 10px",border:"1px solid #d1d5db",borderRadius:8,width:200,outline:"none"}}/>{newSearch&&<button onClick={()=>setNewSearch("")} style={{background:"none",border:"none",fontSize:13,cursor:"pointer",color:"#9ca3af"}}>✕</button>}
          <span style={{background:"#e85d35",color:"#fff",borderRadius:20,padding:"2px 10px",fontSize:12,fontWeight:700}}>{newBookings.length}건</span>
        </div>
        {newBookings.length===0?(
          <div style={{textAlign:"center",padding:"60px 0",color:"#aaa",fontSize:14}}>신규 접수 예약이 없습니다</div>
        ):(<div className="tbl-w"><table className="tbl"><thead><tr>
          <th>예약번호</th><th>예약자명</th><th>학생이름</th><th>체크인</th><th>숙소</th><th>접수일</th><th>액션</th><th style={{minWidth:140}}>비고</th>
        </tr></thead><tbody>
          {newBookings.map(b=>{
            const unpaid30=(()=>{try{const created=new Date(String(b.created_at)).getTime();const paid=Number((b as unknown as Record<string,unknown>).paid_amount)||0;return paid<=0&&Date.now()-created>30*60*1000;}catch{return false;}})();
            return (<tr key={b.id} onClick={()=>router.push("/admin/bookings/"+b.id)} style={unpaid30?{background:"#fff7f7"}:undefined}>
            <td style={{fontWeight:600,color:"#5b6cf8"}}>{shortNo(b.reservation_no)}</td>
            <td>{b.booker_name||"-"}{unpaid30&&<span style={{marginLeft:6,background:"#fee2e2",color:"#b91c1c",fontSize:10.5,fontWeight:800,borderRadius:8,padding:"1px 7px",verticalAlign:"middle"}}>❗미입금</span>}</td>
            <td style={{fontSize:12,maxWidth:200,overflow:"hidden",textOverflow:"ellipsis",whiteSpace:"nowrap"}} title={stuNames(b.students)}>{stuNames(b.students)}</td>
            <td>{b.checkin_date||"-"}</td>
            <td>{fmtAccom(b as unknown as Record<string,string>)||"-"}</td>
            <td style={{fontSize:12,color:"#888",whiteSpace:"nowrap"}}>{fDateTime(b.created_at)}</td>
            <td onClick={e=>e.stopPropagation()} style={{display:"flex",gap:4}}>
              <button className="act act-b" onClick={()=>router.push("/invoice?id="+b.id)}>인보이스</button>
              <button className="act" style={{background:"#f1f5f9",color:"#475569",border:"1px solid #cbd5e1"}} onClick={()=>router.push("/admin/bookings/"+b.id)}>상세보기</button>
              {b.agency==="다온맘"?<button className="act act-r" onClick={()=>cancelBooking(b)}>취소</button>:<button className="act act-r" onClick={async()=>{if(confirm("정말 삭제하시겠습니까?\n"+b.booker_name+" / "+b.reservation_no+"\n\n⚠️ 학생·픽드랍·셔틀·튜터·체크인 등 모든 연결 데이터가 함께 삭제됩니다.")){const res=await fetch("/api/bookings/"+b.id+"/delete",{method:"DELETE"});if(!res.ok){alert("삭제 실패");return;}try{const {data:st}=await supabase.from("app_settings").select("value").eq("key","cube9_room_blocks").maybeSingle();const bl=(Array.isArray(st?.value)?st!.value:[]) as {booking_id?:string}[];if(bl.some(x=>x.booking_id===b.id)){await supabase.from("app_settings").upsert({key:"cube9_room_blocks",value:bl.filter(x=>x.booking_id!==b.id)},{onConflict:"key"});}}catch{}load();}}}>삭제</button>}
            </td>
            <td onClick={ev=>ev.stopPropagation()}>
              <input key={b.id+"_m"+String((b as unknown as Record<string,unknown>).daon_memo||"")} type="text" defaultValue={String((b as unknown as Record<string,unknown>).daon_memo||"")} placeholder="메모"
                onBlur={async ev=>{const v=ev.target.value.trim();if(v===String((b as unknown as Record<string,unknown>).daon_memo||""))return;await supabase.from("bookings").update({daon_memo:v||null}).eq("id",b.id);load();}}
                onKeyDown={ev=>{if(ev.key==="Enter")(ev.target as HTMLInputElement).blur();}}
                style={{width:140,padding:"6px 8px",border:"1px solid #e2e8f0",borderRadius:7,fontSize:12,fontFamily:"inherit",outline:"none"}}/>
            </td>
          </tr>);})}
        </tbody></table></div>)}
      </div>);
    })()}

    {/* ── 탭1: 예약내역 (전체 부킹 리스트) ── */}

    {mainTab==="list"&&(<>
      <div className="sub-tabs">
        {statusFilters.map(t=><button key={t} className={`sub-tab${filter===t?" ac":""}`} style={t==="취소"?{color:"#b91c1c"}:undefined} onClick={()=>setFilter(t)}>{t} {t!=="전체"&&<>({t==="취소"?bookings.filter(b=>String(b.status||"").includes("취소")).length:bookings.filter(b=>b.status===t).length})</>}</button>)}
        <span style={{marginLeft:"auto",display:"flex",gap:4,alignItems:"center"}}>
          <input type="text" placeholder="🔍 예약자, 학생, 예약번호, 숙소..." value={listSearch} onChange={e=>setListSearch(e.target.value)} style={{fontSize:12,padding:"5px 10px",border:"1px solid #d1d5db",borderRadius:8,width:220,outline:"none"}}/>
          {listSearch&&<button onClick={()=>setListSearch("")} style={{background:"none",border:"none",fontSize:14,cursor:"pointer",color:"#9ca3af",padding:"2px 4px"}}>✕</button>}
          <button className={`sub-tab${listPeriod==="현재"?" ac":""}`} style={{fontSize:12,padding:"4px 10px"}} onClick={()=>setListPeriod("현재")}>현재+예정</button>
          <button className={`sub-tab${listPeriod==="지난"?" ac":""}`} style={{fontSize:12,padding:"4px 10px",background:listPeriod==="지난"?"#fef3c7":"",color:listPeriod==="지난"?"#92400e":""}} onClick={()=>setListPeriod("지난")}>지난 예약 {pastCount>0&&<span style={{background:"#fbbf24",color:"#78350f",borderRadius:10,padding:"0 6px",fontSize:10,marginLeft:3,fontWeight:700}}>{pastCount}</span>}</button>
          <button className={`sub-tab${listPeriod==="전체"?" ac":""}`} style={{fontSize:12,padding:"4px 10px"}} onClick={()=>setListPeriod("전체")}>전체 기간</button>
          <button className="sub-tab" style={{background:"#dcfce7",color:"#166534"}} onClick={()=>exportListXlsx(searchedList)}>📥 엑셀</button>
        </span>
      </div>
      {(()=>{const un=searchedList.filter(b=>!isCancelledBooking(b)&&(b.accom_type||"").includes("드림하우스")&&!String(b.house_no||b.accom_room||"").trim());return un.length>0?(<div style={{background:"#fef2f2",border:"1px solid #fecaca",borderRadius:10,padding:"10px 14px",margin:"0 0 10px",fontSize:13,color:"#b91c1c",fontWeight:700,display:"flex",alignItems:"center",gap:8}}><span style={{fontSize:16}}>❗</span>드림하우스 룸 미배정 {un.length}건 — 오버부킹 주의! 각 예약에 룸을 배정해 주세요.</div>):null;})()}
      <div className="tbl-w"><table className="tbl" style={{tableLayout:'fixed',width:'100%',minWidth:1360}}><thead><tr>
        <th style={{width:95}}>예약번호</th><th style={{width:80}}>구분</th><th style={{width:105}}>상태</th><th style={{width:95}}>담당자</th><th style={{width:95}}>케어담당</th><th style={{width:130}}>예약자명</th><th style={{width:170}}>학생이름</th><th style={{width:95}}>체크인</th><th style={{width:95}}>숙소</th><th style={{width:85}}>접수일</th><th style={{width:430}}>액션</th>
      </tr></thead><tbody>
        {searchedList.length===0?<tr><td colSpan={10} className="empty">{listSearch?"검색 결과가 없습니다.":"예약이 없습니다."}</td></tr>:
        searchedList.map(b=>{
          const sc=isCancelledBooking(b)&&!paidCancellation(b)?SC["완료"]:SC[b.status]||SC["접수"];
          return(<tr key={b.id} className={paidCancellation(b)?"cancelled-booking":""} onClick={()=>router.push("/admin/bookings/"+b.id)}>
            <td style={{fontWeight:600,color:"#1a6fc4",overflow:"hidden",textOverflow:"ellipsis",whiteSpace:"nowrap"}} title={b.reservation_no}>{(b.reservation_no||"").split("-").pop()}</td>
            <td>{(()=>{const cat=getBookingCategory(b as never);return(<div style={{display:"flex",flexDirection:"column",gap:2,alignItems:"flex-start"}}>{cat.pkg==="올인원"?<span style={{display:"inline-block",fontSize:11,background:"#fef3c7",color:"#92400e",padding:"1px 6px",borderRadius:10,fontWeight:700}}>🌟 올인원</span>:cat.pkg==="패키지"?<span style={{display:"inline-block",fontSize:10.5,background:"#dcfce7",color:"#166534",padding:"1px 6px",borderRadius:10,fontWeight:700}}>패키지</span>:<span style={{display:"inline-block",fontSize:10.5,background:"#f1f5f9",color:"#64748b",padding:"1px 6px",borderRadius:10,fontWeight:700}}>비패키지</span>}<span style={{fontSize:10,fontWeight:800,color:"#4338ca"}}>{cat.comp}</span></div>);})()}</td>
            <td onClick={e=>e.stopPropagation()}>
              <select className="asg" value={b.status||"접수"} style={{background:sc.bg,color:sc.color,fontWeight:700,borderRadius:8,border:"none",padding:"3px 6px"}}
                onChange={async e=>{const v=e.target.value;
                  if(v==="취소"&&!confirm(`"${b.booker_name}" 예약을 취소 처리할까요?\n(지난 내역 보관함 > 취소예약 탭에서 조회됩니다)`)){e.target.value=b.status;return;}
                  await supabase.from("bookings").update({status:v,updated_at:new Date().toISOString()}).eq("id",b.id);
                  setBookings(prev=>prev.map(x=>x.id===b.id?{...x,status:v}:x));}}>
                {["접수","인보이스발행","영수증발행","결제완료","완료","취소"].map(st=><option key={st} value={st}>{st}</option>)}
                {!["접수","인보이스발행","영수증발행","결제완료","완료","취소"].includes(b.status||"")&&<option value={b.status}>{b.status}</option>}
              </select>
            </td>
            <td><select className="asg" value={b.assignee||""} style={{color:b.assignee?"#1a6fc4":"#94a3b8"}} onClick={e=>e.stopPropagation()} onChange={async e=>{const v=e.target.value;await supabase.from("bookings").update({assignee:v}).eq("id",b.id);setBookings(prev=>prev.map(x=>x.id===b.id?{...x,assignee:v}:x));}}><option value="">미지정</option>{assignees.map(a=><option key={a} value={a}>{a}</option>)}</select></td>
            <td><select className="asg" value={b.care_assignee||""} style={{color:b.care_assignee?"#0d9488":"#94a3b8"}} onClick={e=>e.stopPropagation()} onChange={async e=>{const v=e.target.value;await supabase.from("bookings").update({care_assignee:v}).eq("id",b.id);setBookings(prev=>prev.map(x=>x.id===b.id?{...x,care_assignee:v}:x));}} title="학생 케어 담당 (컨디션·출석·투약 체크)"><option value="">미지정</option>{assignees.map(a=><option key={a} value={a}>{a}</option>)}</select></td>
            <td style={{overflow:"hidden",textOverflow:"ellipsis",whiteSpace:"nowrap"}} title={b.booker_name}>{cancelBadge(b)}{b.booker_name}{agencyShort(b.agency)!==""&&<span title={"유학원: "+(b.agency||"")} style={{display:"inline-block",marginLeft:4,fontSize:11,background:"#eeedfe",color:"#3c3489",padding:"1px 6px",borderRadius:10,fontWeight:800,verticalAlign:"middle"}}>🏢 {agencyShort(b.agency)}</span>}</td>
            <td style={{overflow:"hidden",textOverflow:"ellipsis",whiteSpace:"nowrap"}} title={stuNames(b.students)}>{stuNames(b.students)}</td>
            <td>{b.checkin_date||"미정"}</td>
            {(()=>{const _unrm=(!isCancelledBooking(b)&&(b.accom_type||"").includes("드림하우스")&&!String(b.house_no||b.accom_room||"").trim());return(<td style={{overflow:"hidden",textOverflow:"ellipsis",whiteSpace:"nowrap",...(_unrm?{background:"#dc2626",color:"#fff",fontWeight:800}:{})}} title={(b.accom_type||"미정")+(_unrm?" · 드림하우스 룸 미배정(오버부킹 주의)":"")}>{_unrm&&<span style={{fontWeight:800,marginRight:3}}>❗</span>}{b.accom_type||"미정"}{(b as any).academy_option&&<span title="숙소 단독 + 아카데미 별도 등록" style={{marginLeft:4,fontSize:10,fontWeight:800,background:"#eef2ff",color:"#4338ca",borderRadius:6,padding:"1px 6px",whiteSpace:"nowrap"}}>🏫+아카데미</span>}</td>);})()}
            <td>{fDate(b.created_at)}</td>
            <td onClick={e=>e.stopPropagation()}>
              <button className="act act-b" onClick={()=>router.push("/invoice?id="+b.id)}>인보이스</button>
              <button className="act act-g" onClick={()=>window.open("/invoice?id="+b.id+"&tab=receipt","_blank")}>영수증</button>
              <button className="act" style={{background:"#eff6ff",color:"#1a6fc4",border:"1px solid #bfdbfe"}} onClick={()=>{navigator.clipboard.writeText("https://www.dreamacademyph.com/payment?id="+b.id);toastErr("결제 링크가 복사되었습니다!");}}>💳 결제링크</button>
              <button className="act" title="재방문 — 이 예약 정보로 새 접수 폼 열기 (날짜·항공편만 새로 입력)" style={{background:"#ecfdf5",color:"#047857",border:"1px solid #a7f3d0"}} onClick={()=>window.open(copyBookingUrl(b),"_blank")}>🔁 재방문 복사</button>
              {b.agency==="다온맘"?<button className="act act-r" onClick={()=>cancelBooking(b)}>취소</button>:<button className="act act-r" onClick={async()=>{if(confirm("정말 삭제하시겠습니까?\n"+b.booker_name+" / "+b.reservation_no+"\n\n⚠️ 학생·픽드랍·셔틀·튜터·체크인 등 모든 연결 데이터가 함께 삭제됩니다.")){const res=await fetch("/api/bookings/"+b.id+"/delete",{method:"DELETE"});if(!res.ok){alert("삭제 실패");return;}try{const {data:st}=await supabase.from("app_settings").select("value").eq("key","cube9_room_blocks").maybeSingle();const bl=(Array.isArray(st?.value)?st!.value:[]) as {booking_id?:string}[];if(bl.some(x=>x.booking_id===b.id)){await supabase.from("app_settings").upsert({key:"cube9_room_blocks",value:bl.filter(x=>x.booking_id!==b.id)},{onConflict:"key"});}}catch{}load();}}}>삭제</button>}
            </td>
          </tr>);
        })}
      </tbody></table></div>
      <div className="mob-cards" style={{display:"none",flexDirection:"column",gap:12}}>
        {searchedList.length===0?<div className="empty">{listSearch?"검색 결과가 없습니다.":"예약이 없습니다."}</div>:
        searchedList.map(b=>{
          const sc=isCancelledBooking(b)&&!paidCancellation(b)?SC["완료"]:SC[b.status]||SC["접수"];
          return(<div key={b.id} className={paidCancellation(b)?"cancelled-booking":""} onClick={()=>router.push("/admin/bookings/"+b.id)} style={{background:"#fff",borderRadius:12,padding:16,boxShadow:"0 2px 8px rgba(0,0,0,0.06)",cursor:"pointer"}}>
            <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",marginBottom:8}}>
              <span style={{fontWeight:700,color:"#1a6fc4",fontSize:14}}>{b.reservation_no}</span>
              <span className="badge" style={{background:sc.bg,color:sc.color}}>{b.status}</span>
            </div>
            <div style={{fontSize:14,fontWeight:600,marginBottom:4}}>{cancelBadge(b)}{b.booker_name}</div>
            <div style={{fontSize:13,color:"#6b7c93",marginBottom:4}}>{stuNames(b.students)}</div>
            <div style={{display:"flex",justifyContent:"space-between",fontSize:12,color:"#94a3b8"}}>
              <span>체크인: {b.checkin_date||"미정"}</span><span>{b.assignee||"미지정"}</span>
            </div>
            {(!isCancelledBooking(b)&&(b.accom_type||"").includes("드림하우스")&&!String(b.house_no||b.accom_room||"").trim())&&<div style={{marginTop:6,fontSize:12,color:"#dc2626",fontWeight:700}}>❗ 드림하우스 룸 미배정 (오버부킹 주의)</div>}
            <div style={{display:"flex",gap:6,marginTop:10}} onClick={e=>e.stopPropagation()}>
              <button className="act act-b" style={{flex:1,minHeight:40}} onClick={()=>router.push("/invoice?id="+b.id)}>인보이스</button>
              <button className="act act-g" style={{flex:1,minHeight:40}} onClick={()=>window.open("/invoice?id="+b.id+"&tab=receipt","_blank")}>영수증</button>
              {b.agency==="다온맘"?<button className="act act-r" style={{flex:1,minHeight:40}} onClick={()=>cancelBooking(b)}>취소</button>:<button className="act act-r" style={{flex:1,minHeight:40}} onClick={async()=>{if(confirm("정말 삭제하시겠습니까?\n"+b.booker_name+"\n\n⚠️ 모든 연결 데이터가 함께 삭제됩니다.")){const res=await fetch("/api/bookings/"+b.id+"/delete",{method:"DELETE"});if(!res.ok){alert("삭제 실패");return;}try{const {data:st}=await supabase.from("app_settings").select("value").eq("key","cube9_room_blocks").maybeSingle();const bl=(Array.isArray(st?.value)?st!.value:[]) as {booking_id?:string}[];if(bl.some(x=>x.booking_id===b.id)){await supabase.from("app_settings").upsert({key:"cube9_room_blocks",value:bl.filter(x=>x.booking_id!==b.id)},{onConflict:"key"});}}catch{}load();}}}>삭제</button>}
            </div>
          </div>);
        })}
      </div>
    </>)}

    {/* ── 탭2: 영수증 ── */}
    {mainTab==="receipt"&&(()=>{
      const rcpInfo=(b:Booking)=>{
        const fin=b.final_price||b.base_price||0;
        const paid=Number((b as unknown as Record<string,unknown>).paid_amount)||0;
        const remain=isCancelledBooking(b)?0:Math.max(0,fin-paid);
        const bd=balanceDateOf(b);const overdue=!!(bd&&remain>0&&bd<=calYmd(new Date()));
        return {fin,paid,remain,overdue,bd};
      };
      const unpaidAll=rcpList.filter(b=>{if(isCancelledBooking(b))return false;const i=rcpInfo(b);return i.fin>0&&i.remain>0;});
      const overdueAll=unpaidAll.filter(b=>rcpInfo(b).overdue);
      const shownRcp=rcpUnpaidOnly?unpaidAll:rcpList;
      const stBadge=(b:Booking)=>{
        if(isCancelledBooking(b))return <span>{cancelBadge(b)} 입금 기록 보관</span>;
        const i=rcpInfo(b);
        if(i.fin<=0)return <span style={{color:"#94a3b8",fontSize:12}}>-</span>;
        if(i.remain<=0)return <span style={{background:"#f0fdf4",color:"#166534",border:"1px solid #bbf7d0",borderRadius:7,padding:"2px 9px",fontSize:11.5,fontWeight:800,whiteSpace:"nowrap"}}>✅ 완납</span>;
        if(i.paid<=0)return <span style={{background:"#dc2626",color:"#fff",borderRadius:7,padding:"2px 9px",fontSize:11.5,fontWeight:800,whiteSpace:"nowrap"}}>❗ 미입금</span>;
        return <span style={{background:i.overdue?"#dc2626":"#fff7ed",color:i.overdue?"#fff":"#c2410c",border:i.overdue?"none":"1px solid #fed7aa",borderRadius:7,padding:"2px 9px",fontSize:11.5,fontWeight:800,whiteSpace:"nowrap"}}>{i.overdue?"⏰ 잔금 지연 ":"잔여 "}{fmt(i.remain)}</span>;
      };
      return(<>
      <div style={{display:"flex",alignItems:"center",gap:8,marginBottom:10,flexWrap:"wrap"}}>
        <button className={`sub-tab${!rcpUnpaidOnly?" ac":""}`} onClick={()=>setRcpUnpaidOnly(false)}>전체 ({rcpList.length})</button>
        <button className={`sub-tab${rcpUnpaidOnly?" ac":""}`} style={{background:rcpUnpaidOnly?"#dc2626":"#fef2f2",color:rcpUnpaidOnly?"#fff":"#b91c1c",fontWeight:800}} onClick={()=>setRcpUnpaidOnly(true)}>❗ 잔금 미납만 ({unpaidAll.length})</button>
        {overdueAll.length>0&&<span style={{fontSize:12,fontWeight:800,color:"#dc2626"}}>⏰ 잔금일 지난 미납 {overdueAll.length}건 — 입금 안내 필요!</span>}
        <input aria-label="영수증 검색" placeholder="예약자·학생·예약번호 검색" value={receiptSearch} onChange={e=>setReceiptSearch(e.target.value)} style={{padding:"8px 10px",border:"1px solid #cbd5e1",borderRadius:8}}/><span style={{marginLeft:"auto",fontSize:11.5,color:"#94a3b8"}}>입금액 = 영수증 지불내역 저장 기준 · 행 클릭 = 영수증</span>
      </div>
      <div className="tbl-w"><table className="tbl"><thead><tr>
        <th>예약번호</th><th>예약자명</th><th>학생이름</th><th>체크인</th><th>잔금일</th><th>예약금</th><th>잔금</th><th>최종금액</th><th>입금액</th><th>입금상태</th>
      </tr></thead><tbody>
        {shownRcp.length===0?<tr><td colSpan={10} className="empty">{rcpUnpaidOnly?"잔금 미납 건이 없습니다 🎉":"영수증 발행 내역이 없습니다."}</td></tr>:
        shownRcp.map(b=>{
          const fin=b.final_price||b.base_price||0;
          const dep=fin>=1000000?1000000:fin;
          const bal=fin>1000000?fin-1000000:0;
          const i=rcpInfo(b);
          return(
          <tr key={b.id} className={paidCancellation(b)?"cancelled-booking":""} onClick={()=>window.open("/invoice?id="+b.id+"&tab=receipt","_blank")} style={i.overdue?{background:"#fef2f2"}:undefined}>
            <td style={{fontWeight:600,color:"#1a6fc4"}}>{b.reservation_no}</td>
            <td>{cancelBadge(b)}{b.booker_name}</td><td style={{maxWidth:200,overflow:"hidden",textOverflow:"ellipsis",whiteSpace:"nowrap"}} title={stuNames(b.students)}>{stuNames(b.students)}</td>
            <td>{b.checkin_date||"미정"}</td>
            <td style={i.overdue?{color:"#dc2626",fontWeight:800}:undefined} title={b.balance_date?undefined:"체크인 2개월 전 자동 계산"}>{i.bd||"-"}{!b.balance_date&&i.bd?<span style={{fontSize:10,color:"#94a3b8",marginLeft:4}}>자동</span>:null}</td>
            <td>{fmt(dep)}</td>
            <td>{isCancelledBooking(b)?"—":fmt(bal)}</td>
            <td style={{fontWeight:700}}>{fmt(fin)}</td>
            <td style={{fontWeight:700,color:i.paid>0?"#166534":"#94a3b8"}}>{i.paid>0?fmt(i.paid):"-"}</td>
            <td>{stBadge(b)}</td>
          </tr>
          );
        })}
      </tbody></table></div>
      <div className="mob-cards" style={{display:"none",flexDirection:"column",gap:12}}>
        {shownRcp.length===0?<div className="empty">영수증 발행 내역이 없습니다.</div>:
        shownRcp.map(b=>(
          <div key={b.id} className={paidCancellation(b)?"cancelled-booking":""} onClick={()=>window.open("/invoice?id="+b.id+"&tab=receipt","_blank")} style={{background:"#fff",borderRadius:12,padding:16,boxShadow:"0 2px 8px rgba(0,0,0,0.06)",cursor:"pointer"}}>
            <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",marginBottom:8}}>
              <span style={{fontWeight:700,color:"#1a6fc4",fontSize:14}}>{b.reservation_no}</span>
              {stBadge(b)}
            </div>
            <div style={{fontSize:14,fontWeight:600,marginBottom:4}}>{cancelBadge(b)}{b.booker_name} · {fmt(b.final_price)}</div>
            <div style={{fontSize:13,color:"#6b7c93"}}>{stuNames(b.students)} · 체크인: {b.checkin_date||"미정"}</div>
          </div>
        ))}
      </div>
    </>);})()}

    {/* ── 탭4: 확정 예약 (스프레드시트) ── */}
    {mainTab==="confirm"&&(()=>{
      const q=confirmSearch.toLowerCase();
      // 담당자 목록 자동 추출 (중복 제거)
      const RETIRED=["Jamie","Jenna","Yuna"]; // 퇴사자 — 칩에서 제외 (담당 재지정 전까지 '전체'에서만 보임)
      const assigneeNames=Array.from(new Set(confirmList.map(b=>(b.assignee||"").trim()).filter(Boolean))).filter(nm=>!RETIRED.includes(nm)).sort();
      const hasUnassigned=confirmList.some(b=>!(b.assignee||"").trim());
      // 담당자 필터 적용
      const assigneeFiltered=confirmAssignee==="전체"?confirmFiltered
        :confirmAssignee==="미배정"?confirmFiltered.filter(b=>!(b.assignee||"").trim())
        :confirmFiltered.filter(b=>(b.assignee||"").trim()===confirmAssignee);
      const searched=assigneeFiltered.filter(b=>{
        if(!q)return true;
        return [b.reservation_no,b.booker_name,stuNames(b.students),b.assignee,b.agency,b.pickup_place,b.drop_off,b.special_request,b.accom_type,b.house_no].some(v=>v&&v.toLowerCase().includes(q));
      });
      // 누락 항목(직원이 아직 처리 안 한 것) 계산 — 통학형은 항공편 제외
      const missingItems=(b:Booking):string[]=>{
        if(isCancelledBooking(b))return [];
        const isC=isCommuteBooking(b);
        const m:string[]=[];
        if(!isC && !(b.flight_in||"").trim())m.push("항공");
        if(!(b as any).portal_username)m.push("아이디");
        if(!(b.final_price||b.base_price))m.push("인보이스");
        if(!b.balance_date||!String(b.balance_date).includes("완료"))m.push("잔금");
        return m;
      };
      // 유형(전체/리조트/통학형) + 기간(진행중/이번주/지난졸업) 필터
      const _today=calYmd(new Date());
      const _wkEnd=(()=>{const d=new Date();d.setDate(d.getDate()+7);return calYmd(d);})();
      const typeFiltered=searched.filter(b=>{
        const isC=isCommuteBooking(b);
        if(confirmType==="통학형"&&!isC)return false;
        if(confirmType==="리조트"&&isC)return false;
        if(paidCancellation(b))return true;
        const co=b.checkout_date||"";
        const ci=b.checkin_date||"";
        if(confirmPeriod==="전체")return true;
        if(confirmPeriod==="지난")return !!co&&co<_today;
        if(confirmPeriod==="이번주")return !!ci&&ci>=_today&&ci<=_wkEnd;
        if(confirmPeriod==="예정")return !!ci&&ci>_today; // 체크인 전
        // 진행중 = 현재 투숙/수업중 (체크인 <= 오늘 <= 체크아웃)
        return !!ci&&ci<=_today&&(!co||co>=_today);
      });
      const cols:{key:string;label:string;get:(b:Booking)=>string|number}[]=[
        {key:"reservation_no",label:"예약번호",get:b=>shortNo(b.reservation_no)},
        {key:"assignee",label:"담당자",get:b=>b.assignee||"-"},
        {key:"gubun",label:"구성",get:b=>getBookingCategory(b as never).comp},
        {key:"allinone",label:"패키지",get:b=>getBookingCategory(b as never).pkg},
        {key:"booker_name",label:"예약자",get:b=>b.booker_name},
        {key:"students",label:"학생",get:b=>stuNames(b.students)},
        {key:"checkin_date",label:"체크인",get:b=>b.checkin_date||"-"},
        {key:"checkout_date",label:"체크아웃",get:b=>b.checkout_date||"-"},
        {key:"accom",label:"숙소/룸",get:b=>fmtAccom(b)},
        {key:"aca_start",label:"아카데미시작",get:b=>acaStart(b)},
        {key:"aca_end",label:"아카데미종료",get:b=>acaEnd(b)},
        {key:"flight_in",label:"항공IN",get:b=>b.flight_in||"-"},
        {key:"flight_out",label:"항공OUT",get:b=>b.flight_out||"-"},
        {key:"agency",label:"유학원",get:b=>b.agency||"-"},
        {key:"balance_date",label:"잔금일",get:b=>balanceDateOf(b)||"-"},
        {key:"price",label:"금액",get:b=>b.final_price||b.base_price||0},
        {key:"special_request",label:"특이사항",get:b=>b.special_request||"-"},
        {key:"missing",label:"누락",get:b=>missingItems(b).join("·")||"✓"},
      ];
      // 핵심 컬럼(기본 표시). 나머지(아카데미·항공·유학원·금액)는 "전체 컬럼" 토글 시 표시
      const CORE_COLS=new Set(["reservation_no","assignee","gubun","allinone","booker_name","students","checkin_date","checkout_date","accom","balance_date","special_request","missing"]);
      const visCols=showAllCols?cols:cols.filter(c=>CORE_COLS.has(c.key));
      const sorted=[...typeFiltered].sort((a,b)=>{
        const {key,asc}=confirmSort;
        let va:any,vb:any;
        const col=cols.find(c=>c.key===key);
        if(col){va=col.get(a);vb=col.get(b);}
        else if(key==="confirmed"){va=a.confirmed?1:0;vb=b.confirmed?1:0;}
        else{va="";vb="";}
        if(typeof va==="number"&&typeof vb==="number")return asc?va-vb:vb-va;
        return asc?String(va).localeCompare(String(vb)):String(vb).localeCompare(String(va));
      });
      const toggleSort=(key:string)=>setConfirmSort(prev=>prev.key===key?{key,asc:!prev.asc}:{key,asc:true});
      const arrow=(key:string)=>confirmSort.key===key?(confirmSort.asc?"▲":"▼"):"⇅";
      const arrowCls=(key:string)=>confirmSort.key===key?"arr ac":"arr";
      return(<>
        <div style={{display:"flex",alignItems:"center",marginBottom:8}}>
          <input placeholder="🔍 예약자, 학생, 유학원, 예약번호 검색..." value={confirmSearch} onChange={e=>setConfirmSearch(e.target.value)} style={{marginLeft:"auto",padding:"7px 12px",border:"1px solid #e2e8f0",borderRadius:8,fontSize:13,width:260,outline:"none",fontFamily:"inherit"}}/>
        </div>
        <div style={{display:"flex",flexDirection:"column",gap:8,padding:"10px 12px",background:"#f8fafc",border:"1px solid #e2e8f0",borderRadius:10,marginBottom:10}}>
          <div style={{display:"flex",flexWrap:"wrap",gap:6,alignItems:"center"}}>
            <span style={{fontSize:11,fontWeight:800,color:"#1a6fc4",width:44,flexShrink:0}}>담당자</span>
            {["전체",...assigneeNames,...(hasUnassigned?["미배정"]:[])].map(name=>{const on=confirmAssignee===name;return <button key={name} onClick={()=>setConfirmAssignee(name)} style={{padding:"5px 12px",borderRadius:8,fontSize:12,fontWeight:700,cursor:"pointer",fontFamily:"inherit",border:on?"1px solid #1a6fc4":"1px solid #dbeafe",background:on?"#1a6fc4":"#fff",color:on?"#fff":"#1a6fc4"}}>{name}</button>;})}
          </div>
          <div style={{display:"flex",flexWrap:"wrap",gap:6,alignItems:"center"}}>
            <span style={{fontSize:11,fontWeight:800,color:"#7c3aed",width:44,flexShrink:0}}>유형</span>
            {(["전체","리조트","통학형"] as const).map(t=>{const on=confirmType===t;return <button key={t} onClick={()=>setConfirmType(t)} style={{padding:"5px 12px",borderRadius:8,fontSize:12,fontWeight:700,cursor:"pointer",fontFamily:"inherit",border:on?"1px solid #7c3aed":"1px solid #ede9fe",background:on?"#7c3aed":"#fff",color:on?"#fff":"#7c3aed"}}>{t}</button>;})}
          </div>
          <div style={{display:"flex",flexWrap:"wrap",gap:6,alignItems:"center"}}>
            <span style={{fontSize:11,fontWeight:800,color:"#0d9488",width:44,flexShrink:0}}>기간</span>
            {(["전체","진행중","예정","이번주","지난"] as const).map(t=>{const on=confirmPeriod===t;return <button key={t} onClick={()=>setConfirmPeriod(t)} style={{padding:"5px 12px",borderRadius:8,fontSize:12,fontWeight:700,cursor:"pointer",fontFamily:"inherit",border:on?"1px solid #0d9488":"1px solid #ccfbf1",background:on?"#0d9488":"#fff",color:on?"#fff":"#0d9488"}}>{t==="진행중"?"현재 진행중":t==="예정"?"입실 예정":t==="지난"?"지난·졸업":t==="이번주"?"이번주 체크인":t}</button>;})}
          </div>
        </div>
        <div className="cf-search">
          <span className="cnt">{sorted.length}건</span>
          <button onClick={()=>setShowAllCols(v=>!v)} style={{marginLeft:"auto",background:showAllCols?"#1a6fc4":"#eff6ff",color:showAllCols?"#fff":"#1a6fc4",padding:"6px 14px",fontSize:12,fontWeight:700,border:"1px solid #bfdbfe",borderRadius:7,cursor:"pointer",fontFamily:"inherit"}}>{showAllCols?"핵심 컬럼만":"전체 컬럼 보기"}</button>
          <button className="sub-tab" style={{marginLeft:8,background:"#dcfce7",color:"#166534",padding:"6px 14px",fontSize:12,fontWeight:600,border:"none",borderRadius:7,cursor:"pointer",fontFamily:"inherit"}} onClick={()=>exportConfirmXlsx(sorted)}>📥 엑셀 내보내기</button>
        </div>
        {/* STEP 24: 통계 바 */}
        <div style={{display:"flex",gap:12,marginBottom:12,flexWrap:"wrap"}}>
          <div style={{padding:"8px 16px",background:"#fff",borderRadius:8,border:"1px solid #e2e8f0",fontSize:12}}>
            <span style={{color:"#6b7c93"}}>전체 확정</span> <span style={{fontWeight:800,color:"#1a1a2e",marginLeft:4}}>{confirmList.filter(b=>!isCancelledBooking(b)).length}건</span>
          </div>
          <div style={{padding:"8px 16px",background:"#f0fdf4",borderRadius:8,border:"1px solid #bbf7d0",fontSize:12}}>
            <span style={{color:"#166534"}}>예약금 완료</span> <span style={{fontWeight:800,color:"#166534",marginLeft:4}}>{confirmList.filter(b=>!isCancelledBooking(b)&&b.balance_date&&b.balance_date.includes("완료")).length}건</span>
          </div>
          <div style={{padding:"8px 16px",background:"#fefce8",borderRadius:8,border:"1px solid #fde68a",fontSize:12}}>
            <span style={{color:"#854d0e"}}>미입금</span> <span style={{fontWeight:800,color:"#854d0e",marginLeft:4}}>{confirmList.filter(b=>!isCancelledBooking(b)&&(!b.balance_date||!b.balance_date.includes("완료"))).length}건</span>
          </div>
          <button onClick={createFlightCheckTasks} style={{marginLeft:"auto",padding:"8px 16px",background:"#7c3aed",color:"#fff",border:"none",borderRadius:8,fontSize:12,fontWeight:700,cursor:"pointer",fontFamily:"inherit"}}>🔔 알림 태스크 생성</button>
        </div>
        <div className="ss-w"><table className="ss"><thead><tr>
          {visCols.map(c=><th key={c.key} onClick={()=>toggleSort(c.key)}>{c.label}<span className={arrowCls(c.key)}>{arrow(c.key)}</span></th>)}
          <th onClick={()=>toggleSort("confirmed")}>최종확인<span className={arrowCls("confirmed")}>{arrow("confirmed")}</span></th>
        </tr></thead><tbody>
          {sorted.length===0?<tr><td colSpan={visCols.length+1} className="empty">확정 예약이 없습니다.</td></tr>:
          sorted.map(b=>{
            const bdday=isCancelledBooking(b)?null:getBalanceDday(b.balance_date);
            const isC=isCommuteBooking(b);
            const cat=getBookingCategory(b as never);
            const gubunLabel=cat.comp;
            const gc=gubunLabel.startsWith("드하")?{bg:"#dbeafe",color:"#1e40af"}:gubunLabel.startsWith("JP")?{bg:"#fce7f3",color:"#9d174d"}:gubunLabel.startsWith("C9")?{bg:"#e0e7ff",color:"#4338ca"}:{bg:"#f5f5f4",color:"#78716c"};
            const aioLabel=cat.pkg;
            const ac=aioLabel==="올인원"?{bg:"#fef3c7",color:"#92400e"}:aioLabel==="패키지"?{bg:"#dcfce7",color:"#166534"}:{bg:"#f1f5f9",color:"#64748b"};
            return(<tr key={b.id} className={paidCancellation(b)?"cancelled-booking":b.confirmed?"confirmed-row":""} onClick={()=>router.push("/admin/bookings/"+b.id)} style={{cursor:"pointer"}}>
              <td style={{fontWeight:700,color:"#1a6fc4"}}>{shortNo(b.reservation_no)}</td>
              <td><span style={{fontSize:11,fontWeight:700,color:"#1a6fc4"}}>{b.assignee||"-"}</span></td>
              <td><span style={{display:"inline-block",fontSize:11,fontWeight:700,padding:"2px 8px",borderRadius:10,background:gc.bg,color:gc.color}}>{gubunLabel}</span></td>
              <td><span style={{display:"inline-block",fontSize:11,fontWeight:700,padding:"2px 8px",borderRadius:10,background:ac.bg,color:ac.color}}>{aioLabel}</span></td>
              <td style={{fontWeight:600}}>{cancelBadge(b)}{b.booker_name}</td>
              <td style={{color:"#475569",fontSize:11}}>{stuNames(b.students)}</td>
              <td style={{fontWeight:600}}>{b.checkin_date||"-"}</td>
              <td>{b.checkout_date||"-"}</td>
              <td>{fmtAccom(b)}</td>
              {showAllCols&&<><td>{acaStart(b)}</td><td>{acaEnd(b)}</td><td>{b.flight_in||"-"}</td><td>{b.flight_out||"-"}</td><td>{b.agency||"-"}</td></>}
              <td>{b.balance_date||"-"}{bdday&&<div style={{fontSize:9,color:bdday.color,fontWeight:700,marginTop:1}}>{bdday.label}</div>}</td>
              {showAllCols&&<td style={{fontWeight:700}}>{fmt(b.final_price||b.base_price)}</td>}
              <td className="wrap" title={b.special_request||""} style={{cursor:b.special_request?"pointer":"default",maxWidth:expandedSr.has(b.id)?"none":160}} onClick={e=>{e.stopPropagation();if(!b.special_request)return;setExpandedSr(prev=>{const n=new Set(prev);if(n.has(b.id))n.delete(b.id);else n.add(b.id);return n;});}}>
                {!b.special_request?"-":expandedSr.has(b.id)?b.special_request:(b.special_request.length>22?b.special_request.slice(0,22)+"...":b.special_request)}
              </td>
              <td>{isCancelledBooking(b)?cancelBadge(b):(()=>{const m=missingItems(b);return m.length===0?<span style={{color:"#16a34a",fontWeight:700}}>✓</span>:m.map((x,i)=><span key={i} style={{display:"inline-block",margin:"1px",fontSize:10,background:"#fffbeb",color:"#b45309",border:"1px solid #fde68a",padding:"1px 5px",borderRadius:8,fontWeight:700}}>{x}</span>);})()}</td>
              <td onClick={e=>e.stopPropagation()} style={{textAlign:"center"}}>
                <input type="checkbox" className="chk" disabled={isCancelledBooking(b)} checked={!!b.confirmed} onChange={async e=>{
                  const v=e.target.checked;
                  await supabase.from("bookings").update({confirmed:v}).eq("id",b.id);
                  setBookings(prev=>prev.map(x=>x.id===b.id?{...x,confirmed:v}:x));
                }}/>
              </td>
            </tr>);
          })}
        </tbody></table></div>
      </>);
    })()}

    {/* ── 탭6: 학생관리 (bookings.students JSONB 평탄화) ── */}
    {mainTab==="students"&&(()=>{
      const q=stuSearch.toLowerCase();
      const stuCols:{key:string;label:string;get:(s:StudentRow)=>string|number}[]=[
        {key:"reservation_no",label:"예약번호",get:s=>shortNo(s.reservation_no)},
        {key:"academyStart",label:"시작일",get:s=>s.academyStart||""},
        {key:"academyEnd",label:"종료일",get:s=>s.academyEnd||""},
        {key:"academyWeeks",label:"기간",get:s=>s.academyWeeks?s.academyWeeks+"주":""},
        {key:"grade",label:"킨더/주니어",get:s=>s.grade||""},
        {key:"korName",label:"한글이름",get:s=>s.korName||""},
        {key:"engName",label:"영어이름",get:s=>s.engName||""},
        {key:"age",label:"나이",get:s=>s.age||""},
        {key:"accom",label:"숙소/룸",get:s=>fmtAccom(s as unknown as Record<string,string>)},
        {key:"checkin_date",label:"체크인",get:s=>s.checkin_date||""},
        {key:"checkout_date",label:"체크아웃",get:s=>s.checkout_date||""},
        {key:"booker_name",label:"예약자명",get:s=>s.booker_name||""},
        {key:"assignee",label:"한국인 담당",get:s=>s.assignee||"미지정"},
        {key:"photo",label:"사진허용",get:s=>s.photo||""},
        {key:"special_request",label:"특이사항",get:s=>s.special_request||""},
        {key:"_copy",label:"재방문",get:()=>""},
      ];
      const matchesStudent=(s:StudentRow)=>(!studentStaff||s.assignee===studentStaff)&&(!q||[s.korName,s.engName,s.booker_name,s.reservation_no,s.house_no,s.accom_room].some(v=>v&&v.toLowerCase().includes(q)));
      const calendarStudents=studentsList.filter(matchesStudent);
      const searched=studentsList.filter(s=>{
        if(!matchesStudent(s))return false;
        // 년 필터: academyStart의 년도가 일치해야 함 (시작 기준 유지)
        if(stuYear&&(!s.academyStart||!s.academyStart.startsWith(stuYear+"-")))return false;
        // 월 필터(overlap): 수업 기간[start, end]이 선택 월에 조금이라도 걸치면 포함
        if(stuMonthNum){
          if(!s.academyStart)return false;
          const year=Number(stuYear)||new Date(s.academyStart).getFullYear();
          const month=Number(stuMonthNum);
          const monthStart=new Date(year,month-1,1);
          const monthEnd=new Date(year,month,0);
          const startDate=new Date(s.academyStart);
          const endDate=new Date(s.academyEnd||s.academyStart);
          if(startDate>monthEnd||endDate<monthStart)return false;
        }
        if(!q)return true;
        return [s.korName,s.engName,s.booker_name,s.reservation_no].some(v=>v&&v.toLowerCase().includes(q));
      });
      const sorted=[...searched].sort((a,b)=>{
        const {key,asc}=stuSort;
        const col=stuCols.find(c=>c.key===key);
        if(!col)return 0;
        const va=String(col.get(a));const vb=String(col.get(b));
        return asc?va.localeCompare(vb):vb.localeCompare(va);
      });
      const toggleStuSort=(k:string)=>setStuSort(p=>p.key===k?{key:k,asc:!p.asc}:{key:k,asc:true});
      const arr=(k:string)=>stuSort.key===k?(stuSort.asc?"▲":"▼"):"⇅";
      const arrCls=(k:string)=>stuSort.key===k?"arr ac":"arr";
      const liveWarn=(s:StudentRow)=>s.mismatch&&!stuAck.includes(stuAckKey(s));
      const ackedWarn=(s:StudentRow)=>s.mismatch&&stuAck.includes(stuAckKey(s));
      const mismatchCount=sorted.filter(liveWarn).length;
      const modernStudents=(rows:StudentRow[])=><StudentViews rows={rows} allRows={studentsList} list={stuView==="list"}  room={s=>fmtAccom(s as unknown as Record<string,string>)} onCare={openStudentCare} onBooking={s=>router.push("/admin/bookings/"+s.booking_id)} onCopy={s=>window.open(copyBookingUrl({id:s.booking_id,accom_type:s.accom_type}),"_blank","noopener,noreferrer")} onNote={s=>{setStuSpecialPopup({booking_id:s.booking_id,current:s.special_request||""});setStuSpecialEdit(s.special_request||"");}}/>;
      return(<>
        <div className="cf-search">
          <input placeholder="🔍 한글/영어 이름, 예약자명, 예약번호 검색..." value={stuSearch} onChange={e=>setStuSearch(e.target.value)}/>
          {!stuOnly&&<div style={{display:"flex",gap:4}}>
            <button className={`sub-tab${stuView==="list"?" ac":""}`} onClick={()=>setStuView("list")}>📋 리스트</button>
            <button className={`sub-tab${stuView==="cal"?" ac":""}`} onClick={()=>setStuView("cal")}>📅 달력</button>
            <button className={`sub-tab${stuView==="now"?" ac":""}`} onClick={()=>setStuView("now")}>🏫 등원중</button>
          </div>}
          <select aria-label="한국인 담당 필터" value={studentStaff} onChange={e=>setStudentStaff(e.target.value)} style={{padding:10,border:"1px solid #d9e3df",borderRadius:8}}><option value="">한국인 담당 전체</option>{Array.from(new Set(studentsList.map(s=>s.assignee).filter(Boolean))).sort().map(n=><option key={n} value={n}>{n}</option>)}</select>
          {stuView!=="cal"&&<button className="sub-tab no-print" aria-pressed={allStudentColumns} onClick={()=>setAllStudentColumns(v=>!v)}>{allStudentColumns?"새 디자인 보기":"기존 전체 항목 표"}</button>}
          {stuView==="cal"&&<div className="sv-toolbar no-print"><button aria-pressed={!timeline} onClick={()=>changeTimeline(false)}>월간 달력</button><button aria-pressed={timeline} onClick={()=>changeTimeline(true)}>기간별 보기</button></div>}
          <span className="cnt">{stuView==="list"?`${sorted.length}명`:""}</span>
          {stuView==="list"&&<button className="sub-tab" style={{marginLeft:"auto",background:"#dcfce7",color:"#166534",padding:"6px 14px",fontSize:12,fontWeight:600,border:"none",borderRadius:7,cursor:"pointer",fontFamily:"inherit"}} onClick={()=>exportStudentsXlsx(sorted)}>📥 엑셀 내보내기</button>}
          {stuView==="now"&&<button className="sub-tab no-print" style={{marginLeft:"auto",background:"#dbeafe",color:"#1e40af",padding:"6px 14px",fontSize:12,fontWeight:600,border:"none",borderRadius:7,cursor:"pointer",fontFamily:"inherit"}} onClick={()=>window.print()}>🖨️ 인쇄</button>}
          {stuView==="cal"&&<div style={{display:"flex",gap:4,marginLeft:"auto",alignItems:"center"}}>
            <select className="no-print" value={calPrintHalf} onChange={e=>setCalPrintHalf(e.target.value as any)} style={{padding:"6px 10px",border:"1px solid #e2e8f0",borderRadius:7,fontSize:12,fontFamily:"inherit",cursor:"pointer"}}>
              <option value="all">전체 (한 장)</option>
              <option value="1st">1~15일 (전반)</option>
              <option value="2nd">16~말일 (후반)</option>
            </select>
            <button className="sub-tab" style={{background:"#dbeafe",color:"#1e40af",padding:"6px 14px",fontSize:12,fontWeight:600,border:"none",borderRadius:7,cursor:"pointer",fontFamily:"inherit"}} onClick={()=>{
              // 한 장 자동 축소: 인쇄 폰트로 시뮬레이션해 높이 측정 → A4 가로 1장에 맞는 zoom 계산
              const wrap=document.querySelector(".cal-wrap") as HTMLElement|null;
              if(!wrap){window.print();return;}
              const prevW=wrap.style.width;
              wrap.classList.add("print-sim");
              wrap.style.width="1062px"; // A4 landscape 사용폭(297-16mm) @96dpi
              const h=wrap.scrollHeight;
              wrap.classList.remove("print-sim");
              wrap.style.width=prevW;
              const avail=733; // A4 landscape 사용높이(210-16mm) @96dpi
              const z=Math.max(0.4,Math.min(1,avail/Math.max(1,h)));
              document.documentElement.style.setProperty("--cal-print-zoom",z.toFixed(3));
              setTimeout(()=>window.print(),60);
            }}>🖨️ 인쇄</button>
          </div>}
        </div>
        {mismatchCount>0&&(
          <details className="student-date-notice"><summary>날짜 확인 필요 <b>{mismatchCount}명</b><span>예약과 달력의 날짜 비교 · 펼쳐보기</span></summary><p>예약과 달력 값이 다릅니다: {sorted.filter(liveWarn).map(s=>s.korName||s.engName).join(", ")}. 달력의 🔴❗를 눌러 실제 날짜를 확인해 주세요. 의도된 중도입학·아웃인 경우에만 확인 처리하세요.</p></details>
        )}
        {stuView!=="now"&&(<>
        <div className="sub-tabs" style={{marginBottom:8}}>
          <span style={{fontSize:11,color:"#6b7c93",fontWeight:700,padding:"6px 8px"}}>년도:</span>
          {["",String(_now.getFullYear()-1),String(_now.getFullYear()),String(_now.getFullYear()+1)].map(y=>(
            <button key={y||"all-y"} className={`sub-tab${stuYear===y?" ac":""}`} onClick={()=>setStuYear(y)}>{y||"전체"}</button>
          ))}
        </div>
        <div className="sub-tabs">
          <span style={{fontSize:11,color:"#6b7c93",fontWeight:700,padding:"6px 8px"}}>월:</span>
          {["","01","02","03","04","05","06","07","08","09","10","11","12"].map(m=>(
            <button key={m||"all-m"} className={`sub-tab${stuMonthNum===m?" ac":""}`} onClick={()=>setStuMonthNum(m)}>{m?parseInt(m)+"월":"전체"}</button>
          ))}
        </div>
        </>)}
        {stuView==="now"?(()=>{
          const _fmt=(d:Date)=>`${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,"0")}-${String(d.getDate()).padStart(2,"0")}`;
          const _tds=_fmt(new Date());
          const _mon=(()=>{const d=new Date();d.setHours(0,0,0,0);d.setDate(d.getDate()-((d.getDay()+6)%7));return d;})();
          let rangeS=_tds,rangeE=_tds;
          if(attWeekOff!=null){
            const ws=new Date(_mon);ws.setDate(ws.getDate()+attWeekOff*7);
            const we=new Date(ws);we.setDate(ws.getDate()+6);
            rangeS=_fmt(ws);rangeE=_fmt(we);
          }
          const att=studentsList.filter(s=>{
            if((s.status||"").includes("취소"))return false;
            if(!s.academyStart||!s.academyEnd)return false;
            if(!(s.academyStart<=rangeE&&s.academyEnd>=rangeS))return false;
            return matchesStudent(s);
          }).sort((a,b)=>(a.academyEnd||"9999").localeCompare(b.academyEnd||"9999"));
          const kN=att.filter(s=>s.grade==="킨더").length;
          const jN=att.length-kN;
          const dd=(s:StudentRow)=>{const d=Math.round((new Date(s.academyEnd).getTime()-new Date(_tds).getTime())/86400000);return d<=0?"오늘 종료":`D-${d}`;};
          const KRD=["일","월","화","수","목","금","토"];
          const tdd=new Date(_tds+"T00:00:00");
          const _lbl=(ds:string)=>{const d=new Date(ds+"T00:00:00");return `${d.getMonth()+1}/${d.getDate()}(${KRD[d.getDay()]})`;};
          const navBtn={padding:"5px 11px",borderRadius:8,border:"1px solid #cbd5e1",background:"#fff",color:"#475569",fontSize:12,fontWeight:700,cursor:"pointer",fontFamily:"inherit"} as const;
          const navAc={...navBtn,background:"#4f46e5",borderColor:"#4f46e5",color:"#fff"} as const;
          return(<div className="att-wrap">
            <div style={{display:"flex",alignItems:"center",gap:10,margin:"4px 0 10px",flexWrap:"wrap"}}>
              <div style={{fontSize:16,fontWeight:800,color:"#1a1a2e"}}>
                {attWeekOff==null
                  ?`🏫 오늘 등원중 학생 · ${tdd.getFullYear()}.${tdd.getMonth()+1}.${tdd.getDate()} (${KRD[tdd.getDay()]})`
                  :`🏫 재학중 학생 · ${_lbl(rangeS)} ~ ${_lbl(rangeE)}`}
              </div>
              <span style={{fontSize:12.5,fontWeight:700,background:"#eef2ff",color:"#4338ca",borderRadius:999,padding:"3px 12px"}}>총 {att.length}명 · 킨더 {kN} · 주니어 {jN}</span>
              <div className="no-print" style={{display:"flex",gap:5,marginLeft:"auto",alignItems:"center"}}>
                <button style={attWeekOff==null?navAc:navBtn} onClick={()=>setAttWeekOff(null)}>오늘</button>
                <button style={attWeekOff===0?navAc:navBtn} onClick={()=>setAttWeekOff(0)}>이번주</button>
                <button style={navBtn} onClick={()=>setAttWeekOff(o=>(o==null?0:o)-1)}>◀ 이전주</button>
                <button style={navBtn} onClick={()=>setAttWeekOff(o=>(o==null?0:o)+1)}>다음주 ▶</button>
              </div>
            </div>
            {!allStudentColumns?modernStudents(att):<div className="ss-w"><table className="ss"><thead><tr>
              <th>한국인 담당</th><th>킨더/주니어</th><th>한글이름</th><th>영어이름</th><th>나이</th><th>숙소/룸</th><th>수업 시작</th><th>수업 종료</th><th>남은 기간</th><th>예약자명</th><th>사진허용</th>{stuOnly&&<th className="no-print">학생케어</th>}
            </tr></thead><tbody>
              {att.length===0?<tr><td colSpan={stuOnly?11:10} className="empty">선택한 기간에 등원 중인 학생이 없습니다.</td></tr>:
              att.map(s=>(<tr key={s.key}>
                <td>{s.assignee||"미지정"}</td>
                <td>{s.grade||"-"}</td>
                <td style={{fontWeight:700}}>{s.korName||"-"}</td>
                <td>{s.engName||"-"}</td>
                <td>{s.age||"-"}</td>
                <td>{fmtAccom(s as unknown as Record<string,string>)}</td>
                <td>{s.academyStart}</td>
                <td>{s.academyEnd}</td>
                <td style={{fontWeight:700,color:dd(s)==="오늘 종료"?"#dc2626":"#166534"}}>{dd(s)}</td>
                <td>{s.booker_name||"-"}</td>
                <td>{s.photo||""}</td>
                {stuOnly&&<td className="no-print"><button type="button" className="student-care-button" onClick={()=>openStudentCare(s)} aria-label={`${s.korName||s.engName||"학생"} 학생케어 열기`}>케어 열기</button></td>}
              </tr>))}
            </tbody></table></div>}
          </div>);
        })():stuView==="list"&&!allStudentColumns?modernStudents(sorted):stuView==="list"?(
        <div className="ss-w"><table className="ss"><thead><tr>
          {stuCols.map(c=><th key={c.key} onClick={()=>toggleStuSort(c.key)}>{c.label}<span className={arrCls(c.key)}>{arr(c.key)}</span></th>)}
        </tr></thead><tbody>
          {sorted.length===0?<tr><td colSpan={stuCols.length} className="empty">학생 데이터가 없습니다.</td></tr>:
          sorted.map(s=>{
            return(
            <tr key={s.key} onClick={()=>router.push("/admin/bookings/"+s.booking_id)} style={{cursor:"pointer"}}>
              <td style={{fontWeight:700,color:"#1a6fc4"}}>{shortNo(s.reservation_no)}</td>
              <td>{s.academyStart||"-"}</td>
              <td>{s.academyEnd||"-"}</td>
              <td>{s.academyWeeks?s.academyWeeks+"주":"-"}</td>
              <td>{s.grade||"-"}</td>
              <td style={{fontWeight:700}}>{s.korName||"-"}
                {liveWarn(s)&&<span onClick={e=>{e.stopPropagation();toggleStuAck(s,true);}} title={`예약기준 ${s.refStart}~${s.refEnd} ≠ 달력값 ${s.academyStart}~${s.academyEnd} — 클릭하면 "의도된 날짜(중도입학/아웃)"로 확인 처리`} style={{marginLeft:4,cursor:"pointer"}}>🔴❗</span>}
                {ackedWarn(s)&&<span onClick={e=>{e.stopPropagation();toggleStuAck(s,false);}} title={`중도입학/아웃으로 확인됨 (예약기준 ${s.refStart}~${s.refEnd}) — 클릭하면 해제`} style={{marginLeft:4,cursor:"pointer",color:"#16a34a",fontSize:11,fontWeight:800}}>✓중도</span>}
              </td>
              <td>{s.engName
                ? s.engName
                : <span title="영문명 없음 — 현지직원 화면에 한글로 표시됩니다. 예약 상세 > 학생 탭에서 입력해주세요" style={{background:"#fee2e2",color:"#dc2626",fontSize:11,fontWeight:800,padding:"2px 8px",borderRadius:8,cursor:"help",whiteSpace:"nowrap"}}>❗ 영문명 없음</span>}
              </td>
              <td>{fmtStudentAge(s.age)}</td>
              <td>{fmtAccom(s as unknown as Record<string,string>)}</td>
              <td>{s.checkin_date||"-"}</td>
              <td>{s.checkout_date||"-"}</td>
              <td>{s.booker_name||"-"}</td>
              <td>{s.assignee||"미지정"}</td>
              <td style={{textAlign:"center"}}>{s.photo||""}</td>
              <td className="wrap" onClick={e=>{e.stopPropagation();setStuSpecialPopup({booking_id:s.booking_id,current:s.special_request||""});setStuSpecialEdit(s.special_request||"");}} style={{cursor:"pointer",color:s.special_request?"#1a6fc4":"#94a3b8",textDecoration:s.special_request?"underline":"none"}}>
                {s.special_request?(s.special_request.length>30?s.special_request.slice(0,30)+"...":s.special_request):"+ 추가"}
              </td>
              <td onClick={e=>e.stopPropagation()} style={{whiteSpace:"nowrap"}}>
                <button className="act" title="이 예약 정보(예약자·학생·숙소 유형)로 새 접수 폼 열기 — 날짜·항공편만 새로 입력" style={{background:"#ecfdf5",color:"#047857",border:"1px solid #a7f3d0",padding:"3px 8px",fontSize:11.5}} onClick={()=>window.open(copyBookingUrl({id:s.booking_id,accom_type:s.accom_type}),"_blank")}>🔁 복사</button>
              </td>
            </tr>);
          })}
        </tbody></table></div>
        ) : timeline ? <StudentTimeline rows={searched} year={Number(stuYear)||_now.getFullYear()} month={Number(stuMonthNum)||_now.getMonth()+1} onSelect={openStudentCare}/> :(
          (()=>{
            const calYear=Number(stuYear)||_now.getFullYear();
            const calMonth=Number(stuMonthNum)||(_now.getMonth()+1);
            if(stuOnly)return <StudentMonthCalendar rows={calendarStudents} year={calYear} month={calMonth} half={calPrintHalf} onMonth={(y,m)=>{setStuYear(String(y));setStuMonthNum(String(m).padStart(2,"0"));}} onSelect={openStudentCare}/>;
            const allWeeks=genCalWeeks(calYear,calMonth);
            // 2주 분할 인쇄: 전반(1~15일 포함 주) / 후반(16~말일 포함 주)
            const weeks=calPrintHalf==="all"?allWeeks:allWeeks.filter(wk=>{
              const hasInRange=wk.some(d=>{
                if(d.getMonth()!==calMonth-1)return false;
                const dd=d.getDate();
                return calPrintHalf==="1st"?dd<=15:dd>=16;
              });
              return hasInRange;
            });
            const halfLabel=calPrintHalf==="1st"?" (1~15일)":calPrintHalf==="2nd"?" (16~말일)":"";
            return (
              <div className="cal-wrap">
                <div style={{display:"flex",alignItems:"center",justifyContent:"space-between",marginBottom:10}}>
                  <button className="sub-tab no-print" onClick={()=>{
                    let y=calYear,m=calMonth-1;
                    if(m<1){y-=1;m=12;}
                    setStuYear(String(y));setStuMonthNum(String(m).padStart(2,"0"));
                  }}>← 이전달</button>
                  <div className="cal-title" style={{fontSize:16,fontWeight:800,color:"#1a1a2e"}}>{calYear}년 {calMonth}월 학생 캘린더{halfLabel}</div>
                  <button className="sub-tab no-print" onClick={()=>{
                    let y=calYear,m=calMonth+1;
                    if(m>12){y+=1;m=1;}
                    setStuYear(String(y));setStuMonthNum(String(m).padStart(2,"0"));
                  }}>다음달 →</button>
                </div>
                <table className="cal-tbl">
                  <thead>
                    <tr>
                      <th className="cal-side">주별 요약</th>
                      <th>월</th><th>화</th><th>수</th><th>목</th><th>금</th><th>토</th>
                    </tr>
                  </thead>
                  <tbody>
                    {weeks.map((week,wi)=>{
                      const wsStr=calYmd(week[0]);
                      const weStr=calYmd(week[6]);
                      // 주별 재학중인 학생 (start <= weekEnd && end >= weekStart)
                      // guardian "-/-" 같은 placeholder 엔트리는 카운트/배지에서 제외
                      const isRealStudent=(s:StudentRow)=>{
                        const k=s.korName||""; const e=s.engName||"";
                        if(!k&&!e) return false;          // 이름 필드 자체가 없는 경우 일단 표시 안함
                        if(k==="-"&&(e==="-"||!e)) return false; // guardian "-/-" 항목만 숨김
                        return true;
                      };
                      const active=calendarStudents.filter(s=>{
                        if(!isRealStudent(s))return false;
                        if(!s.academyStart)return false;
                        const aen=s.academyEnd||s.academyStart;
                        return s.academyStart<=weStr&&aen>=wsStr;
                      });
                      const kCount=active.filter(s=>s.grade==="킨더").length;
                      const jCount=active.filter(s=>s.grade==="주니어").length;
                      const newIns=calendarStudents.filter(s=>isRealStudent(s)&&s.academyStart&&s.academyStart>=wsStr&&s.academyStart<=weStr);
                      const outs=calendarStudents.filter(s=>isRealStudent(s)&&s.academyEnd&&s.academyEnd>=wsStr&&s.academyEnd<=weStr);
                      return (
                        <tr key={wi}>
                          <td className="cal-side">
                            <div>Kinder-{kCount}</div>
                            <div>Junior-{jCount}</div>
                            <div className="cal-total">{jCount}/{kCount}</div>
                          </td>
                          {week.slice(0,6).map((day,di)=>{
                            const dStr=calYmd(day);
                            const inMonth=day.getMonth()===calMonth-1;
                            const isMon=day.getDay()===1;
                            const isFri=day.getDay()===5;
                            const startList=calendarStudents.filter(s=>s.academyStart===dStr);
                            const endList=calendarStudents.filter(s=>s.academyEnd===dStr);
                            return (
                              <td key={di} className={`cal-cell${inMonth?"":" out-month"}`}>
                                <div className="cal-d">{day.getMonth()+1}/{day.getDate()}</div>
                                {isMon&&newIns.length>0&&<span className="cal-newin">{newIns.length} New in</span>}
                                {isFri&&outs.length>0&&<span className="cal-out">Graduation / {outs.length} out</span>}
                                <div className="cal-stu-list">
                                {startList.map(s=>{const isKinder=s.grade==="킨더";const age=getStudentAge(s);const warn=liveWarn(s);const mmTitle=warn?`예약기준 ${s.refStart}~${s.refEnd} ≠ 달력값 ${s.academyStart}~${s.academyEnd}, 확인 필요`:`${s.korName||""} ${s.engName||""}`.trim();return (<div key={`s${s.key}`} className="cal-stu-in" title={mmTitle}><span className="pm">＋</span>{isKinder&&<span className="kbadge">K</span>}<b>{s.korName||""}</b>{s.engName&&<span className="en"> {s.engName}</span>}<span className="meta"> 만{age||"-"}·{s.calWeeks}w</span>{warn&&<span> 🔴❗</span>}{ackedWarn(s)&&<span title="중도입학/아웃 확인됨" style={{color:"#16a34a",fontSize:10,fontWeight:800}}> ✓</span>}</div>);})}
                                {endList.map(s=>{const isKinder=s.grade==="킨더";const age=getStudentAge(s);const warn=liveWarn(s);const mmTitle=warn?`예약기준 ${s.refStart}~${s.refEnd} ≠ 달력값 ${s.academyStart}~${s.academyEnd}, 확인 필요`:`${s.korName||""} ${s.engName||""}`.trim();return (<div key={`e${s.key}`} className="cal-stu-out" title={mmTitle}><span className="pm">－</span>{isKinder&&<span className="kbadge">K</span>}<b>{s.korName||""}</b>{s.engName&&<span className="en"> {s.engName}</span>}<span className="meta"> 만{age||"-"}·{s.calWeeks}w</span>{warn&&<span> 🔴❗</span>}{ackedWarn(s)&&<span title="중도입학/아웃 확인됨" style={{color:"#16a34a",fontSize:10,fontWeight:800}}> ✓</span>}</div>);})}
                                </div>
                              </td>
                            );
                          })}
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            );
          })()
        )}
      </>);
    })()}

    {/* ── 탭5: 견적계산기 ── */}
    {mainTab==="estimate"&&<EstimateCalc/>}
    </div>
  </div>

  {careStudent&&<StudentCareDialog student={careStudent} onClose={()=>setCareStudent(null)}/>}

  {/* 특이사항 편집 팝업 */}
  {stuSpecialPopup&&(<div style={{position:"fixed",inset:0,background:"rgba(0,0,0,0.45)",display:"flex",alignItems:"center",justifyContent:"center",zIndex:200,padding:16}} onClick={()=>setStuSpecialPopup(null)}>
    <div style={{background:"#fff",borderRadius:16,padding:24,width:"100%",maxWidth:520,boxShadow:"0 20px 60px rgba(0,0,0,0.2)"}} onClick={e=>e.stopPropagation()}>
      <h2 style={{fontSize:17,fontWeight:800,marginBottom:14}}>특이사항 편집</h2>
      <textarea value={stuSpecialEdit} onChange={e=>setStuSpecialEdit(e.target.value)}
        style={{width:"100%",padding:12,border:"1px solid #e2e8f0",borderRadius:10,fontSize:13,fontFamily:"inherit",outline:"none",resize:"vertical",minHeight:200,lineHeight:1.6}}
        placeholder="특이사항을 입력하세요..."/>
      <div style={{fontSize:11,color:"#94a3b8",marginTop:6}}>기존 내용에 추가하거나 수정할 수 있습니다. 저장 시 해당 예약의 모든 학생에 공통 반영됩니다.</div>
      <div style={{display:"flex",gap:8,justifyContent:"flex-end",marginTop:14}}>
        <button onClick={()=>setStuSpecialPopup(null)} style={{padding:"10px 20px",border:"1px solid #e2e8f0",borderRadius:8,background:"#f1f5f9",fontSize:13,fontWeight:700,cursor:"pointer",fontFamily:"inherit"}}>취소</button>
        <button onClick={async()=>{
          await supabase.from("bookings").update({special_request:stuSpecialEdit}).eq("id",stuSpecialPopup.booking_id);
          setBookings(prev=>prev.map(b=>b.id===stuSpecialPopup.booking_id?{...b,special_request:stuSpecialEdit}:b));
          setStuSpecialPopup(null);
        }} style={{padding:"10px 24px",border:"none",borderRadius:8,background:"#1a6fc4",color:"#fff",fontSize:13,fontWeight:700,cursor:"pointer",fontFamily:"inherit"}}>저장</button>
      </div>
    </div>
  </div>)}

  {/* ── STEP 22: 예약 유형 선택 모달 ── */}
  {showNewBooking&&(<div style={{position:"fixed",inset:0,background:"rgba(0,0,0,0.45)",display:"flex",alignItems:"center",justifyContent:"center",zIndex:200,padding:16}} onClick={()=>setShowNewBooking(false)}>
    <div style={{background:"#fff",borderRadius:16,padding:28,width:"100%",maxWidth:540,maxHeight:"90vh",overflowY:"auto",boxShadow:"0 20px 60px rgba(0,0,0,0.2)"}} onClick={e=>e.stopPropagation()}>
      <h2 style={{fontSize:20,fontWeight:800,marginBottom:14}}>신규 예약 등록</h2>

      {/* 탭 분리 */}
      <div style={{display:"flex",gap:6,marginBottom:18,borderBottom:"2px solid #e2e8f0"}}>
        <button onClick={()=>setModalTab('allInOne')} style={{flex:1,padding:"10px 12px",background:"none",border:"none",borderBottom:modalTab==='allInOne'?"3px solid #7c3aed":"3px solid transparent",fontSize:13,fontWeight:700,cursor:"pointer",fontFamily:"inherit",color:modalTab==='allInOne'?"#7c3aed":"#6b7c93",marginBottom:-2}}>🌟 올인원 패키지</button>
        <button onClick={()=>setModalTab('nonPackage')} style={{flex:1,padding:"10px 12px",background:"none",border:"none",borderBottom:modalTab==='nonPackage'?"3px solid #7c3aed":"3px solid transparent",fontSize:13,fontWeight:700,cursor:"pointer",fontFamily:"inherit",color:modalTab==='nonPackage'?"#7c3aed":"#6b7c93",marginBottom:-2}}>📋 비패키지</button>
      </div>

      {modalTab==='allInOne'&&(<>

      {/* 유형 선택 */}
      <div style={{marginBottom:20}}>
        <div style={{fontSize:13,fontWeight:700,color:"#475569",marginBottom:8}}>예약 유형</div>
        <div style={{display:"grid",gridTemplateColumns:"1fr 1fr",gap:8}}>
          {BOOKING_TYPES.map(t=>(
            <div key={t.value} onClick={()=>setBType(t.value)} style={{
              border:bType===t.value?"2px solid #7c3aed":"2px solid #e2e8f0",
              borderRadius:12,padding:"12px 14px",cursor:"pointer",transition:"all 150ms",
              background:bType===t.value?"#f5f3ff":"#fff",
            }}>
              <div style={{fontSize:14,fontWeight:700,color:bType===t.value?"#7c3aed":"#1a1a2e"}}>{t.label}</div>
              <div style={{fontSize:11,color:"#6b7c93",marginTop:2}}>{t.desc}</div>
            </div>
          ))}
        </div>
      </div>

      {/* 동적 필드 — 통학형은 숙소 정보 없음 */}
      {bType!=="commute"&&(
      <div style={{marginBottom:16,padding:14,background:"#f8fafc",borderRadius:10}}>
        <div style={{fontSize:13,fontWeight:700,color:"#475569",marginBottom:10}}>숙소 상세</div>
        {(bType==="dreamhouse"||bType==="dreamhouse_jaypark"||bType==="dreamhouse_cubenine")&&(
          <div style={{display:"flex",gap:8,alignItems:"center",marginBottom:8}}>
            <label style={{fontSize:13,minWidth:90}}>드림하우스</label>
            <select value={newForm.dh_weeks} onChange={e=>setNewForm({...newForm,dh_weeks:Number(e.target.value)})}
              style={{padding:"6px 10px",border:"1px solid #e2e8f0",borderRadius:6,fontSize:13,fontFamily:"inherit"}}>
              {[1,2,3,4,5,6,7,8,9,10,11,12,13,14,15,16].map(w=><option key={w} value={w}>{w}주</option>)}
            </select>
          </div>
        )}
        {bType==="dreamhouse_jaypark"&&(
          <div style={{display:"flex",gap:8,alignItems:"center",marginBottom:8,flexWrap:"wrap"}}>
            <label style={{fontSize:13,minWidth:90}}>제이파크</label>
            <select value={newForm.jp_weeks} onChange={e=>setNewForm({...newForm,jp_weeks:Number(e.target.value)})}
              style={{padding:"6px 10px",border:"1px solid #e2e8f0",borderRadius:6,fontSize:13,fontFamily:"inherit"}}>
              {[1,2,3,4,5,6,7,8,9,10,11,12,13,14,15,16].map(w=><option key={w} value={w}>{w}주</option>)}
            </select>
            <select value={newForm.jp_room_type} onChange={e=>setNewForm({...newForm,jp_room_type:e.target.value})}
              style={{padding:"6px 10px",border:"1px solid #e2e8f0",borderRadius:6,fontSize:13,fontFamily:"inherit"}}>
              {["디럭스","프리미어","막탄스윗"].map(r=><option key={r} value={r}>{r} 가든뷰</option>)}
            </select>
          </div>
        )}
        {bType==="dreamhouse_cubenine"&&(
          <div style={{display:"flex",gap:8,alignItems:"center",marginBottom:8,flexWrap:"wrap"}}>
            <label style={{fontSize:13,minWidth:90}}>큐브나인</label>
            <select value={newForm.cn_period} onChange={e=>setNewForm({...newForm,cn_period:e.target.value})}
              style={{padding:"6px 10px",border:"1px solid #e2e8f0",borderRadius:6,fontSize:13,fontFamily:"inherit"}}>
              {CN_PERIODS.map(p=><option key={p} value={p}>{p}</option>)}
            </select>
            <select value={newForm.cn_room_type} onChange={e=>setNewForm({...newForm,cn_room_type:e.target.value})}
              style={{padding:"6px 10px",border:"1px solid #e2e8f0",borderRadius:6,fontSize:13,fontFamily:"inherit"}}>
              {["디럭스","풀억세스룸"].map(r=><option key={r} value={r}>{r}</option>)}
            </select>
          </div>
        )}
        {nbIsCombo&&(
          <div style={{marginTop:6,paddingTop:10,borderTop:"1px solid #e2e8f0"}}>
            <div style={{display:"flex",alignItems:"center",gap:8,marginBottom:8,flexWrap:"wrap"}}>
              <span style={{fontSize:13,fontWeight:700,color:"#475569"}}>숙소 구간별 체크인·체크아웃 (순서대로)</span>
              <button type="button" onClick={()=>setNewSegs([{...newSegs[1]},{...newSegs[0]}])} style={{padding:"3px 9px",background:"#fff",border:"1px solid #3b82f6",color:"#3b82f6",borderRadius:6,cursor:"pointer",fontSize:12,fontWeight:600}}>⇅ 순서</button>
            </div>
            {newSegs.map((sg,i)=>(
              <div key={i} style={{display:"flex",gap:6,alignItems:"center",marginBottom:6,flexWrap:"wrap"}}>
                <span style={{fontSize:12,fontWeight:700,color:"#1e40af",minWidth:80}}>{i+1}. {NB_ACC_KR[sg.type]||sg.type}</span>
                <input type="date" value={sg.checkin} onChange={e=>{const n=[...newSegs];n[i]={...n[i],checkin:e.target.value};setNewSegs(n);}} style={{padding:"6px 8px",border:"1px solid #e2e8f0",borderRadius:6,fontSize:13,fontFamily:"inherit"}}/>
                <span style={{color:"#94a3b8"}}>~</span>
                <input type="date" value={sg.checkout} onChange={e=>{const n=[...newSegs];n[i]={...n[i],checkout:e.target.value};setNewSegs(n);}} style={{padding:"6px 8px",border:"1px solid #e2e8f0",borderRadius:6,fontSize:13,fontFamily:"inherit"}}/>
              </div>
            ))}
            <div style={{fontSize:11,color:"#94a3b8",marginTop:2}}>픽드랍·셔틀이 이 구간에 맞춰 연결됩니다.</div>
          </div>
        )}
        {bType==="jaypark"&&(
          <div style={{display:"flex",gap:8,alignItems:"center",marginBottom:8}}>
            <label style={{fontSize:13,minWidth:90}}>제이파크</label>
            <select value={newForm.jp_weeks} onChange={e=>setNewForm({...newForm,jp_weeks:Number(e.target.value)})}
              style={{padding:"6px 10px",border:"1px solid #e2e8f0",borderRadius:6,fontSize:13,fontFamily:"inherit"}}>
              {[1,2,3,4,5,6,7,8,9,10,11,12,13,14,15,16].map(w=><option key={w} value={w}>{w}주</option>)}
            </select>
          </div>
        )}
        {bType==="cubenine"&&(
          <div style={{display:"flex",gap:8,alignItems:"center",marginBottom:8}}>
            <label style={{fontSize:13,minWidth:90}}>큐브나인</label>
            <select value={newForm.cn_period} onChange={e=>setNewForm({...newForm,cn_period:e.target.value})}
              style={{padding:"6px 10px",border:"1px solid #e2e8f0",borderRadius:6,fontSize:13,fontFamily:"inherit"}}>
              {CN_PERIODS.map(p=><option key={p} value={p}>{p}</option>)}
            </select>
          </div>
        )}
        {bType==="room_only"&&(<>
          <div style={{display:"flex",gap:8,alignItems:"center",marginBottom:8}}>
            <label style={{fontSize:13,minWidth:90}}>숙소</label>
            <select value={newForm.room_accom} onChange={e=>setNewForm({...newForm,room_accom:e.target.value})}
              style={{padding:"6px 10px",border:"1px solid #e2e8f0",borderRadius:6,fontSize:13,fontFamily:"inherit"}}>
              {ROOM_ACCOMS.map(a=><option key={a.v} value={a.v}>{a.l}</option>)}
            </select>
          </div>
          <div style={{display:"flex",gap:8,alignItems:"center"}}>
            <label style={{fontSize:13,minWidth:90}}>기간</label>
            <select value={newForm.room_weeks} onChange={e=>setNewForm({...newForm,room_weeks:Number(e.target.value)})}
              style={{padding:"6px 10px",border:"1px solid #e2e8f0",borderRadius:6,fontSize:13,fontFamily:"inherit"}}>
              {[1,2,3,4,5,6,7,8,9,10,11,12,13,14,15,16].map(w=><option key={w} value={w}>{w}주</option>)}
            </select>
          </div>
        </>)}
      </div>
      )}

      {/* 기본 정보 */}
      {[
        {label:"예약자명 *",key:"booker_name",type:"text",ph:"홍길동"},
        {label:"보호자 영문이름",key:"booker_english",type:"text",ph:"HONG GILDONG"},
        {label:"연락처",key:"booker_phone",type:"text",ph:"010-0000-0000"},
        {label:bType==="commute"?"수업시작":"체크인",key:"check_in",type:"date",ph:""},
        {label:bType==="commute"?"수업종료":"체크아웃",key:"check_out",type:"date",ph:""},
        {label:"픽업장소",key:"pickup_place",type:"text",ph:"공항"},
        {label:"드랍장소",key:"drop_place",type:"text",ph:"공항"},
        {label:"유학원",key:"agency",type:"text",ph:""},
      ].map(f=>(
        <div key={f.key} style={{marginBottom:10}}>
          <label style={{fontSize:12,fontWeight:600,color:"#475569",display:"block",marginBottom:3}}>{f.label}</label>
          <input type={f.type} placeholder={f.ph} list={f.key==="agency"?"agencyOpts":undefined} value={(newForm as Record<string,any>)[f.key]}
            onChange={e=>setNewForm({...newForm,[f.key]:e.target.value})}
            style={{width:"100%",padding:"8px 10px",border:"1px solid #e2e8f0",borderRadius:8,fontSize:13,fontFamily:"inherit",outline:"none"}}/>
        </div>
      ))}
      <div style={{marginBottom:16}}>
        <label style={{fontSize:12,fontWeight:600,color:"#475569",display:"block",marginBottom:3}}>특이사항</label>
        <textarea value={newForm.special_request} onChange={e=>setNewForm({...newForm,special_request:e.target.value})}
          style={{width:"100%",padding:"8px 10px",border:"1px solid #e2e8f0",borderRadius:8,fontSize:13,fontFamily:"inherit",outline:"none",resize:"vertical",minHeight:50}}/>
      </div>

      {/* STEP 23: 항공권 */}
      <div style={{marginBottom:16,padding:14,background:"#f0f4ff",borderRadius:10}}>
        <div style={{fontSize:13,fontWeight:700,color:"#1e40af",marginBottom:10}}>입국편</div>
        <label style={{fontSize:12,display:"flex",alignItems:"center",gap:6,marginBottom:8,cursor:"pointer"}}>
          <input type="checkbox" checked={flightIn.undecided} onChange={e=>setFlightIn({...flightIn,undecided:e.target.checked})}/>
          <span style={{color:"#6b7c93"}}>미정</span>
        </label>
        {!flightIn.undecided&&(<div style={{display:"grid",gridTemplateColumns:"1fr 1fr",gap:6}}>
          <input placeholder="항공사 (예: 대한항공)" value={flightIn.airline} onChange={e=>setFlightIn({...flightIn,airline:e.target.value})} style={{padding:"7px 10px",border:"1px solid #e2e8f0",borderRadius:6,fontSize:12,fontFamily:"inherit",outline:"none"}}/>
          <input placeholder="편명 (예: KE631)" value={flightIn.flight_no} onChange={e=>setFlightIn({...flightIn,flight_no:e.target.value})} style={{padding:"7px 10px",border:"1px solid #e2e8f0",borderRadius:6,fontSize:12,fontFamily:"inherit",outline:"none"}}/>
          <input type="date" value={flightIn.date} onChange={e=>setFlightIn({...flightIn,date:e.target.value})} style={{padding:"7px 10px",border:"1px solid #e2e8f0",borderRadius:6,fontSize:12,fontFamily:"inherit",outline:"none"}}/>
          <input type="time" value={flightIn.time} onChange={e=>setFlightIn({...flightIn,time:e.target.value})} style={{padding:"7px 10px",border:"1px solid #e2e8f0",borderRadius:6,fontSize:12,fontFamily:"inherit",outline:"none"}}/>
          <input placeholder="출발지 (예: 인천)" value={flightIn.place} onChange={e=>setFlightIn({...flightIn,place:e.target.value})} style={{padding:"7px 10px",border:"1px solid #e2e8f0",borderRadius:6,fontSize:12,fontFamily:"inherit",outline:"none",gridColumn:"1/3"}}/>
        </div>)}
        <div style={{fontSize:13,fontWeight:700,color:"#166534",marginTop:14,marginBottom:10}}>출국편</div>
        <label style={{fontSize:12,display:"flex",alignItems:"center",gap:6,marginBottom:8,cursor:"pointer"}}>
          <input type="checkbox" checked={flightOut.undecided} onChange={e=>setFlightOut({...flightOut,undecided:e.target.checked})}/>
          <span style={{color:"#6b7c93"}}>미정</span>
        </label>
        {!flightOut.undecided&&(<div style={{display:"grid",gridTemplateColumns:"1fr 1fr",gap:6}}>
          <input placeholder="항공사" value={flightOut.airline} onChange={e=>setFlightOut({...flightOut,airline:e.target.value})} style={{padding:"7px 10px",border:"1px solid #e2e8f0",borderRadius:6,fontSize:12,fontFamily:"inherit",outline:"none"}}/>
          <input placeholder="편명" value={flightOut.flight_no} onChange={e=>setFlightOut({...flightOut,flight_no:e.target.value})} style={{padding:"7px 10px",border:"1px solid #e2e8f0",borderRadius:6,fontSize:12,fontFamily:"inherit",outline:"none"}}/>
          <input type="date" value={flightOut.date} onChange={e=>setFlightOut({...flightOut,date:e.target.value})} style={{padding:"7px 10px",border:"1px solid #e2e8f0",borderRadius:6,fontSize:12,fontFamily:"inherit",outline:"none"}}/>
          <input type="time" value={flightOut.time} onChange={e=>setFlightOut({...flightOut,time:e.target.value})} style={{padding:"7px 10px",border:"1px solid #e2e8f0",borderRadius:6,fontSize:12,fontFamily:"inherit",outline:"none"}}/>
          <input placeholder="도착지 (예: 인천)" value={flightOut.place} onChange={e=>setFlightOut({...flightOut,place:e.target.value})} style={{padding:"7px 10px",border:"1px solid #e2e8f0",borderRadius:6,fontSize:12,fontFamily:"inherit",outline:"none",gridColumn:"1/3"}}/>
        </div>)}
      </div>

      {/* STEP 23: 학생 */}
      <div style={{marginBottom:16,padding:14,background:"#fefce8",borderRadius:10}}>
        <div style={{display:"flex",alignItems:"center",gap:8,marginBottom:10}}>
          <span style={{fontSize:13,fontWeight:700,color:"#854d0e"}}>학생 정보</span>
          <span style={{fontSize:11,color:"#a16207"}}>{students23.length}/5명</span>
          {students23.length<5&&<button onClick={addStudent} style={{marginLeft:"auto",padding:"4px 12px",border:"1px solid #e2e8f0",borderRadius:6,background:"#fff",fontSize:11,fontWeight:700,cursor:"pointer",fontFamily:"inherit"}}>+ 학생 추가</button>}
        </div>
        {students23.map((s,i)=>(
          <div key={i} style={{padding:10,background:"#fff",borderRadius:8,marginBottom:8,border:"1px solid #e2e8f0"}}>
            <div style={{display:"flex",alignItems:"center",gap:6,marginBottom:6}}>
              <span style={{fontSize:12,fontWeight:700,color:"#475569"}}>학생 {i+1}</span>
              {students23.length>1&&<button onClick={()=>removeStudent(i)} style={{marginLeft:"auto",padding:"2px 8px",border:"none",background:"#fef2f2",color:"#dc2626",borderRadius:4,fontSize:10,fontWeight:700,cursor:"pointer",fontFamily:"inherit"}}>삭제</button>}
            </div>
            <div style={{display:"grid",gridTemplateColumns:"1fr 1fr",gap:6}}>
              <input placeholder="한글 이름 *" value={s.name_kr} onChange={e=>updateStudent(i,"name_kr",e.target.value)} onBlur={async()=>{if(s.name_kr.trim()&&!s.name_en.trim()){const k=s.name_kr.trim();const{data}=await supabase.from("students").select("name_en").eq("name_kr",k);const found=(data||[]).find(r=>r.name_en&&r.name_en.trim());if(found?.name_en)updateStudent(i,"name_en",found.name_en);}}} style={{padding:"7px 10px",border:"1px solid #e2e8f0",borderRadius:6,fontSize:12,fontFamily:"inherit",outline:"none"}}/>
              <input placeholder="영어 이름" value={s.name_en} onChange={e=>updateStudent(i,"name_en",e.target.value)} style={{padding:"7px 10px",border:"1px solid #e2e8f0",borderRadius:6,fontSize:12,fontFamily:"inherit",outline:"none"}}/>
              <input placeholder="생년월일/나이" value={s.birth_date} onChange={e=>updateStudent(i,"birth_date",e.target.value)} style={{padding:"7px 10px",border:"1px solid #e2e8f0",borderRadius:6,fontSize:12,fontFamily:"inherit",outline:"none"}}/>
              <select value={s.level} onChange={e=>updateStudent(i,"level",e.target.value)} style={{padding:"7px 10px",border:"1px solid #e2e8f0",borderRadius:6,fontSize:12,fontFamily:"inherit",outline:"none",background:"#fff"}}>
                <option value="">킨더/주니어 선택</option>
                <option value="kinder">킨더 (Kinder)</option>
                <option value="junior">주니어 (Junior)</option>
              </select>
            </div>
          </div>
        ))}
      </div>

      {/* STEP 24: 결제 */}
      <div style={{marginBottom:16,padding:14,background:"#f0fdf4",borderRadius:10}}>
        <div style={{fontSize:13,fontWeight:700,color:"#166534",marginBottom:10}}>결제 정보</div>
        <div style={{display:"grid",gridTemplateColumns:"1fr 1fr",gap:6,marginBottom:8}}>
          <div>
            <label style={{fontSize:11,fontWeight:600,color:"#475569",display:"block",marginBottom:2}}>전체 금액 (원)</label>
            <input type="number" placeholder="0" value={payForm.total_amount||""} onChange={e=>setPayForm({...payForm,total_amount:parseInt(e.target.value)||0})}
              style={{width:"100%",padding:"7px 10px",border:"1px solid #e2e8f0",borderRadius:6,fontSize:12,fontFamily:"inherit",outline:"none"}}/>
          </div>
          <div>
            <label style={{fontSize:11,fontWeight:600,color:"#475569",display:"block",marginBottom:2}}>예약금 (원)</label>
            <input type="number" placeholder="0" value={payForm.deposit_amount||""} onChange={e=>setPayForm({...payForm,deposit_amount:parseInt(e.target.value)||0})}
              style={{width:"100%",padding:"7px 10px",border:"1px solid #e2e8f0",borderRadius:6,fontSize:12,fontFamily:"inherit",outline:"none"}}/>
          </div>
        </div>
        <div style={{display:"flex",gap:12,alignItems:"center",marginBottom:8}}>
          <label style={{fontSize:12,display:"flex",alignItems:"center",gap:6,cursor:"pointer"}}>
            <input type="checkbox" checked={payForm.deposit_paid} onChange={e=>setPayForm({...payForm,deposit_paid:e.target.checked})}/>
            <span>예약금 입금 완료</span>
          </label>
          {payForm.total_amount>0&&payForm.deposit_amount>0&&(
            <span style={{fontSize:11,color:"#6b7c93"}}>잔금: {(payForm.total_amount-payForm.deposit_amount).toLocaleString()}원</span>
          )}
        </div>
        <input placeholder="결제 메모 (선택)" value={payForm.payment_memo} onChange={e=>setPayForm({...payForm,payment_memo:e.target.value})}
          style={{width:"100%",padding:"7px 10px",border:"1px solid #e2e8f0",borderRadius:6,fontSize:12,fontFamily:"inherit",outline:"none"}}/>
      </div>

      </>)}

      {modalTab==='nonPackage'&&(<>
        <div style={{marginBottom:18}}>
          <div style={{fontSize:13,fontWeight:700,color:"#475569",marginBottom:8}}>예약 유형</div>
          <div style={{display:"grid",gridTemplateColumns:"1fr 1fr",gap:8}}>
            {NP_TYPES.map(t=>(
              <div key={t.v} onClick={()=>setNpType(t.v)} style={{
                border:npType===t.v?"2px solid #7c3aed":"2px solid #e2e8f0",
                borderRadius:12,padding:"12px 14px",cursor:"pointer",
                background:npType===t.v?"#f5f3ff":"#fff",
              }}>
                <div style={{fontSize:14,fontWeight:700,color:npType===t.v?"#7c3aed":"#1a1a2e"}}>{t.label}</div>
                <div style={{fontSize:11,color:"#6b7c93",marginTop:2}}>{t.desc}</div>
              </div>
            ))}
          </div>
        </div>

        <div style={{marginBottom:14,padding:14,background:"#f8fafc",borderRadius:10}}>
          <div style={{fontSize:13,fontWeight:700,color:"#475569",marginBottom:10}}>{npType==='commute'?"수업 일정":"체크인 · 체크아웃"}</div>
          <div style={{display:"grid",gridTemplateColumns:"1fr 1fr",gap:8}}>
            <div>
              <label style={{fontSize:11,fontWeight:600,color:"#475569",display:"block",marginBottom:3}}>{npType==='commute'?"수업시작 *":"체크인 *"}</label>
              <input type="date" value={newForm.check_in} onChange={e=>setNewForm({...newForm,check_in:e.target.value})}
                style={{width:"100%",padding:"8px 10px",border:"1px solid #e2e8f0",borderRadius:8,fontSize:13,fontFamily:"inherit",outline:"none"}}/>
            </div>
            <div>
              <label style={{fontSize:11,fontWeight:600,color:"#475569",display:"block",marginBottom:3}}>{npType==='commute'?"수업종료 *":"체크아웃 *"}</label>
              <input type="date" value={newForm.check_out} onChange={e=>setNewForm({...newForm,check_out:e.target.value})}
                style={{width:"100%",padding:"8px 10px",border:"1px solid #e2e8f0",borderRadius:8,fontSize:13,fontFamily:"inherit",outline:"none"}}/>
            </div>
          </div>
        </div>

        {[
          {label:"예약자명 *",key:"booker_name",type:"text",ph:"홍길동"},
          {label:"보호자 영문이름",key:"booker_english",type:"text",ph:"HONG GILDONG"},
          {label:"연락처",key:"booker_phone",type:"text",ph:"010-0000-0000"},
          ...(npType!=='commute'?[
            {label:"픽업장소",key:"pickup_place",type:"text",ph:"공항"},
            {label:"드랍장소",key:"drop_place",type:"text",ph:"공항"},
          ]:[]),
          {label:"유학원",key:"agency",type:"text",ph:""},
        ].map(f=>(
          <div key={f.key} style={{marginBottom:10}}>
            <label style={{fontSize:12,fontWeight:600,color:"#475569",display:"block",marginBottom:3}}>{f.label}</label>
            <input type={f.type} placeholder={f.ph} list={f.key==="agency"?"agencyOpts":undefined} value={(newForm as Record<string,any>)[f.key]}
              onChange={e=>setNewForm({...newForm,[f.key]:e.target.value})}
              style={{width:"100%",padding:"8px 10px",border:"1px solid #e2e8f0",borderRadius:8,fontSize:13,fontFamily:"inherit",outline:"none"}}/>
          </div>
        ))}

        <div style={{marginBottom:16,padding:14,background:"#fefce8",borderRadius:10}}>
          <div style={{display:"flex",alignItems:"center",gap:8,marginBottom:10}}>
            <span style={{fontSize:13,fontWeight:700,color:"#854d0e"}}>학생 정보</span>
            <span style={{fontSize:11,color:"#a16207"}}>{students23.length}/5명</span>
            {students23.length<5&&<button onClick={addStudent} style={{marginLeft:"auto",padding:"4px 12px",border:"1px solid #e2e8f0",borderRadius:6,background:"#fff",fontSize:11,fontWeight:700,cursor:"pointer",fontFamily:"inherit"}}>+ 학생 추가</button>}
          </div>
          {students23.map((s,i)=>(
            <div key={i} style={{padding:10,background:"#fff",borderRadius:8,marginBottom:8,border:"1px solid #e2e8f0"}}>
              <div style={{display:"flex",alignItems:"center",gap:6,marginBottom:6}}>
                <span style={{fontSize:12,fontWeight:700,color:"#475569"}}>학생 {i+1}</span>
                {students23.length>1&&<button onClick={()=>removeStudent(i)} style={{marginLeft:"auto",padding:"2px 8px",border:"none",background:"#fef2f2",color:"#dc2626",borderRadius:4,fontSize:10,fontWeight:700,cursor:"pointer",fontFamily:"inherit"}}>삭제</button>}
              </div>
              <div style={{display:"grid",gridTemplateColumns:"1fr 1fr",gap:6}}>
                <input placeholder="한글 이름 *" value={s.name_kr} onChange={e=>updateStudent(i,"name_kr",e.target.value)} style={{padding:"7px 10px",border:"1px solid #e2e8f0",borderRadius:6,fontSize:12,fontFamily:"inherit",outline:"none"}}/>
                <input placeholder="영어 이름" value={s.name_en} onChange={e=>updateStudent(i,"name_en",e.target.value)} style={{padding:"7px 10px",border:"1px solid #e2e8f0",borderRadius:6,fontSize:12,fontFamily:"inherit",outline:"none"}}/>
                <input placeholder="생년월일/나이" value={s.birth_date} onChange={e=>updateStudent(i,"birth_date",e.target.value)} style={{padding:"7px 10px",border:"1px solid #e2e8f0",borderRadius:6,fontSize:12,fontFamily:"inherit",outline:"none"}}/>
                <select value={s.level} onChange={e=>updateStudent(i,"level",e.target.value)} style={{padding:"7px 10px",border:"1px solid #e2e8f0",borderRadius:6,fontSize:12,fontFamily:"inherit",outline:"none",background:"#fff"}}>
                  <option value="">킨더/주니어 선택</option>
                  <option value="kinder">킨더 (Kinder)</option>
                  <option value="junior">주니어 (Junior)</option>
                </select>
              </div>
            </div>
          ))}
        </div>

        <div style={{marginBottom:16}}>
          <label style={{fontSize:12,fontWeight:600,color:"#475569",display:"block",marginBottom:3}}>특이사항</label>
          <textarea value={newForm.special_request} onChange={e=>setNewForm({...newForm,special_request:e.target.value})}
            style={{width:"100%",padding:"8px 10px",border:"1px solid #e2e8f0",borderRadius:8,fontSize:13,fontFamily:"inherit",outline:"none",resize:"vertical",minHeight:50}}/>
        </div>
      </>)}

      <div style={{display:"flex",gap:8,justifyContent:"flex-end"}}>
        <button onClick={()=>setShowNewBooking(false)}
          style={{padding:"10px 20px",border:"1px solid #e2e8f0",borderRadius:8,background:"#f1f5f9",fontSize:13,fontWeight:700,cursor:"pointer",fontFamily:"inherit"}}>취소</button>
        <button onClick={modalTab==='allInOne'?saveNewBooking:saveNewNonPackage} disabled={savingNew}
          style={{padding:"10px 24px",border:"none",borderRadius:8,background:"#7c3aed",color:"#fff",fontSize:13,fontWeight:700,cursor:"pointer",fontFamily:"inherit"}}>
          {savingNew?"저장 중...":"예약 등록"}
        </button>
      </div>
    </div>
  </div>)}
  </>);
}
