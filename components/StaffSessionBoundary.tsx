'use client';
import {useCallback,useEffect,useRef,useState} from 'react';
import {clearStoredStaffIdentity,openStaffSignIn,storeVerifiedStaff} from '@/lib/staffSessionClient';
export default function StaffSessionBoundary({children,requiredRole,englishOnly=false}:{children:React.ReactNode;requiredRole?:string;englishOnly?:boolean}){
 const [state,setState]=useState<'loading'|'ready'|'signin'|'error'|'forbidden'>('loading');
 const [connectionError,setConnectionError]=useState(false);
 const [retryAttempt,setRetryAttempt]=useState(0);
 const running=useRef(false);
 const check=useCallback(async()=>{
  if(running.current)return;running.current=true;
  try{
   const response=await fetch('/api/staff/session',{method:'POST',credentials:'same-origin',cache:'no-store',signal:AbortSignal.timeout(15000)});
   if(response.status===401){clearStoredStaffIdentity();setState('signin');return;}
   if(response.status===403){setState('forbidden');return;}
   if(!response.ok){setConnectionError(true);setState(s=>s==='ready'?'ready':'error');return;}
   const {staff}=await response.json();
   storeVerifiedStaff(staff);
   setConnectionError(false);
   setRetryAttempt(0);
   setState(requiredRole&&staff.role!==requiredRole?'forbidden':'ready');
  }catch{setConnectionError(true);setState(s=>s==='ready'?'ready':'error');}finally{running.current=false;}
 },[requiredRole]);
 // A transient network/503 error must not strand a newly opened print window.
 // Never retry invalid credentials or render protected content before verification.
 useEffect(()=>{
  if(!connectionError||retryAttempt>=2||!['error','ready'].includes(state))return;
  const retry=setTimeout(async()=>{await check();setRetryAttempt(n=>n+1);},retryAttempt===0?2000:5000);
  return()=>clearTimeout(retry);
 },[connectionError,retryAttempt,check,state]);
 useEffect(()=>{
  void check();
  const visible=()=>{if(document.visibilityState==='visible')void check();};
  const timer=setInterval(visible,4*60*1000);
  window.addEventListener('focus',visible);document.addEventListener('visibilitychange',visible);
  window.addEventListener('online',visible);
  return()=>{clearInterval(timer);window.removeEventListener('focus',visible);window.removeEventListener('online',visible);document.removeEventListener('visibilitychange',visible);};
 },[check]);
 useEffect(()=>{
  if(state!=='signin'&&state!=='error')return;
  const changed=(event:StorageEvent)=>{if(event.newValue&&['adminToken','teacherSession'].includes(event.key||''))void check();};
  window.addEventListener('storage',changed);
  return()=>window.removeEventListener('storage',changed);
 },[check,state]);
 const label = (english: string, bilingual: string) => englishOnly ? english : bilingual;
 const retryLabel = label('Retry', '다시 확인 / Retry');

 if(state==='ready')return <>
  {connectionError&&<p role="status" style={{padding:12,background:'#fff7df'}}>
   {label('Checking connection.', '로그인 서버 연결을 다시 확인하고 있습니다. / Checking connection.')}{' '}
   <button onClick={()=>void check()}>{retryLabel}</button>
  </p>}
  {children}
 </>;

 const copy = {
  loading: {
   title: label('Loading', '화면을 불러오는 중입니다 · Loading'),
   message: label('Please wait.', '잠시만 기다려주세요. / Please wait.'),
  },
  signin: {
   title: label('Sign in', '로그인 연결이 필요합니다 · Sign in'),
   message: label('Sign in to return to this page.', '이 브라우저의 서버 로그인이 만료되었거나 연결되지 않았습니다. 로그인하면 지금 보던 화면으로 돌아옵니다. / Sign in to return to this page.'),
  },
  forbidden: {
   title: label('Access restricted', '접근 권한 확인 · Access restricted'),
   message: label('This page is not available for this account.', '현재 계정에서 사용할 수 없는 화면입니다. / This page is not available for this account.'),
  },
  error: {
   title: label('Connection unavailable', '서버 연결 확인 · Connection unavailable'),
   message: label('Please try connecting again.', '일시적으로 로그인 서버에 연결하지 못했습니다. 아래 버튼으로 다시 확인해주세요. / Please retry; this is not a sign-out.'),
  },
 }[state];

 return <section style={{maxWidth:620,margin:'60px auto',padding:28,lineHeight:1.8,fontFamily:'Arial, sans-serif',color:'#243b53'}}>
  <h2>{copy.title}</h2>
  <p role={state==='error'?'alert':'status'}>{copy.message}</p>
  {state==='signin'&&<button onClick={openStaffSignIn}>{label('Sign in and return', '로그인하고 돌아오기 / Sign in and return')}</button>}
  {state==='error'&&<button onClick={()=>void check()}>{retryLabel}</button>}
  {state==='forbidden'&&<button onClick={openStaffSignIn}>{label('My home', '내 홈으로 / My home')}</button>}
 </section>;
}

