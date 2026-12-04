'use client';
import {useRef,useState} from 'react';
import {createPortal} from 'react-dom';
import {studentNamePrintHtml,type NameLabel} from '@/lib/studentNamePrint';
export default function StudentNamePrint({rows,language="ko"}:{rows:{한글이름:string;영어이름:string}[];language?:"ko"|"en"}){
 const t=(ko:string,en:string)=>language==="en"?en:ko;
 const [draft,setDraft]=useState<NameLabel[]|null>(null),[preview,setPreview]=useState(false);
 const frame=useRef<HTMLIFrameElement>(null);
 const selected=draft?.filter(r=>r.selected)||[];
 const valid=selected.length>0&&selected.every(r=>r.korean.trim()||r.english.trim());
 const button={padding:'11px 18px',borderRadius:9,border:'1px solid #cbd5e1',cursor:'pointer',fontWeight:700,background:'#fff',color:'#26335d'};
 return <><button type="button" disabled={!rows.length} style={button} onClick={()=>{setDraft(rows.map(r=>({korean:r.한글이름,english:r.영어이름,selected:true})));setPreview(false);}}>{t("이름 확인 · 이름표 출력","Review names · Print")}</button>
 {draft&&createPortal(<div role="dialog" aria-modal="true" aria-label={t("학생 이름표 출력","Student Name Print")} style={{position:'fixed',inset:0,zIndex:10000,background:'#f3f5fa',overflow:'auto',padding:20}}>
 <div style={{maxWidth:1100,margin:'0 auto'}}><header style={{display:'flex',gap:12,alignItems:'center',flexWrap:'wrap',marginBottom:20}}><h2 style={{fontSize:22,fontWeight:800,flex:1}}>{preview?t('2. 인쇄 미리보기','2. Print preview'):t('1. 이름 확인·수정','1. Review and edit names')}</h2><button style={button} onClick={()=>setDraft(null)}>{t("닫기","Close")}</button></header>
 <p style={{marginBottom:16}}>{t("A4 가로 · 한 장에 이름표 3개 · 영어이름 → 한글이름 순서","A4 landscape · 3 name labels per sheet · English name → Korean name")}</p>
 {!preview?<><p style={{color:'#596579',marginBottom:16}}>{t("출력할 이름과 영어이름의 괄호 별명을 확인해 주세요. 수정한 내용은 이번 출력에만 적용됩니다.","Check the names and nicknames in parentheses. Changes apply to this printout only.")}</p>
 <label><input type="checkbox" checked={draft.every(r=>r.selected)} onChange={e=>setDraft(draft.map(r=>({...r,selected:e.target.checked})))}/> {t("전체 선택","Select all")} ({selected.length})</label>
 <div style={{display:'grid',gap:12,margin:'16px 0'}}>{draft.map((r,i)=><div key={i} style={{display:'flex',flexWrap:'wrap',gap:12,padding:16,background:'#fff',border:'1px solid #dce2f0',borderRadius:12}}><label style={{alignSelf:'center'}}><input aria-label={`Print student ${i+1}`} type="checkbox" checked={r.selected} onChange={e=>setDraft(draft.map((x,j)=>j===i?{...x,selected:e.target.checked}:x))}/> {i+1}</label>{(['english','korean'] as const).map(field=><label key={field} style={{flex:'1 1 230px'}}>{field==='english'?t('영어이름 (별명 포함)','English name (including nickname)'):t('한글이름','Korean name')}<input aria-label={`${i+1} ${field}`} value={r[field]} onChange={e=>setDraft(draft.map((x,j)=>j===i?{...x,[field]:e.target.value}:x))} style={{display:'block',width:'100%',padding:12,border:'1px solid #bcc6d9',borderRadius:8,marginTop:6,fontSize:18}}/></label>)}</div>)}</div>
 {!valid&&<p role="status">{t("출력할 학생을 선택하고 빈 이름을 입력해 주세요.","Select students and fill in any blank names.")}</p>}<button style={{...button,background:'#4f59b8',color:'white'}} disabled={!valid} onClick={()=>setPreview(true)}>{t("이름 확인 완료 · 미리보기","Confirm names · Preview")} ({Math.ceil(selected.length/3)} {t("장","pages")})</button></>:<>
 <div style={{display:'flex',gap:10,marginBottom:16,flexWrap:'wrap'}}><button style={button} onClick={()=>setPreview(false)}>{t("이름 다시 수정","Edit names")}</button><button style={{...button,background:'#4f59b8',color:'white'}} onClick={async()=>{const w=frame.current?.contentWindow;if(w){await w.document.fonts.ready;w.focus();w.print();}}}>{t("인쇄 / PDF 저장","Print / Save PDF")}</button><span>{t("용지 A4 · 가로 · 배율 100% · 머리글/바닥글 끄기","Paper: A4 · Landscape · Scale: 100% · Headers/footers: off")}</span></div>
 <iframe ref={frame} title={t("A4 가로 이름표 인쇄 미리보기","A4 landscape name label preview")} srcDoc={studentNamePrintHtml(draft)} style={{width:'100%',height:'70vh',border:'1px solid #cbd5e1',background:'white'}}/>
 </>}</div></div>,document.body)}</>;
}
