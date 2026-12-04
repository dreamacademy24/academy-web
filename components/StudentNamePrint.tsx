'use client';
import {useRef,useState} from 'react';
import {createPortal} from 'react-dom';
import {studentNamePrintHtml,type NameLabel} from '@/lib/studentNamePrint';
export default function StudentNamePrint({rows}:{rows:{한글이름:string;영어이름:string}[]}){
 const [draft,setDraft]=useState<NameLabel[]|null>(null),[preview,setPreview]=useState(false);
 const frame=useRef<HTMLIFrameElement>(null);
 const selected=draft?.filter(r=>r.selected)||[];
 const valid=selected.length>0&&selected.every(r=>r.korean.trim()||r.english.trim());
 const button={padding:'11px 18px',borderRadius:9,border:'1px solid #cbd5e1',cursor:'pointer',fontWeight:700,background:'#fff',color:'#26335d'};
 return <><button type="button" disabled={!rows.length} style={button} onClick={()=>{setDraft(rows.map(r=>({korean:r.한글이름,english:r.영어이름,selected:true})));setPreview(false);}}>이름 확인 · 이름표 출력</button>
 {draft&&createPortal(<div role="dialog" aria-modal="true" aria-label="학생 이름표 출력" style={{position:'fixed',inset:0,zIndex:10000,background:'#f3f5fa',overflow:'auto',padding:20}}>
 <div style={{maxWidth:1100,margin:'0 auto'}}><header style={{display:'flex',gap:12,alignItems:'center',flexWrap:'wrap',marginBottom:20}}><h2 style={{fontSize:22,fontWeight:800,flex:1}}>{preview?'2. 인쇄 미리보기':'1. 이름 확인·수정'}</h2><button style={button} onClick={()=>setDraft(null)}>닫기</button></header>
 <p style={{marginBottom:16}}>A4 가로 · 한 장에 이름표 3개 · 영어이름 → 한글이름 순서</p>
 {!preview?<><p style={{color:'#596579',marginBottom:16}}>출력할 이름과 영어이름의 괄호 별명을 확인해 주세요. 수정한 내용은 이번 출력에만 적용됩니다.</p>
 <label><input type="checkbox" checked={draft.every(r=>r.selected)} onChange={e=>setDraft(draft.map(r=>({...r,selected:e.target.checked})))}/> 전체 선택 ({selected.length}명)</label>
 <div style={{display:'grid',gap:12,margin:'16px 0'}}>{draft.map((r,i)=><div key={i} style={{display:'flex',flexWrap:'wrap',gap:12,padding:16,background:'#fff',border:'1px solid #dce2f0',borderRadius:12}}><label style={{alignSelf:'center'}}><input aria-label={`${i+1}번 학생 출력`} type="checkbox" checked={r.selected} onChange={e=>setDraft(draft.map((x,j)=>j===i?{...x,selected:e.target.checked}:x))}/> {i+1}</label>{(['english','korean'] as const).map(field=><label key={field} style={{flex:'1 1 230px'}}>{field==='english'?'영어이름 (별명 포함)':'한글이름'}<input aria-label={`${i+1}번 ${field==='english'?'영어이름':'한글이름'}`} value={r[field]} onChange={e=>setDraft(draft.map((x,j)=>j===i?{...x,[field]:e.target.value}:x))} style={{display:'block',width:'100%',padding:12,border:'1px solid #bcc6d9',borderRadius:8,marginTop:6,fontSize:18}}/></label>)}</div>)}</div>
 {!valid&&<p role="status">출력할 학생을 선택하고 빈 이름을 입력해 주세요.</p>}<button style={{...button,background:'#4f59b8',color:'white'}} disabled={!valid} onClick={()=>setPreview(true)}>이름 확인 완료 · 미리보기 ({Math.ceil(selected.length/3)}장)</button></>:<>
 <div style={{display:'flex',gap:10,marginBottom:16,flexWrap:'wrap'}}><button style={button} onClick={()=>setPreview(false)}>이름 다시 수정</button><button style={{...button,background:'#4f59b8',color:'white'}} onClick={async()=>{const w=frame.current?.contentWindow;if(w){await w.document.fonts.ready;w.focus();w.print();}}}>인쇄 / PDF 저장</button><span>용지 A4 · 가로 · 배율 100% · 머리글/바닥글 끄기</span></div>
 <iframe ref={frame} title="A4 가로 이름표 인쇄 미리보기" srcDoc={studentNamePrintHtml(draft)} style={{width:'100%',height:'70vh',border:'1px solid #cbd5e1',background:'white'}}/>
 </>}</div></div>,document.body)}</>;
}
