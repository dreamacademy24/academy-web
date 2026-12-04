'use client';
import {useState} from 'react';
import StudentNamePrint from './StudentNamePrint';
import * as XLSX from 'xlsx';
import {intakeRows,upcomingMonday,type IntakeStudent} from '@/lib/studentIntakeExport';
export default function StudentIntakeExport({students,loading}:{students:IntakeStudent[];loading:boolean}) {
  const [date,setDate]=useState(upcomingMonday);
  const rows=intakeRows(students,date);
  const dates=Array.from(new Set(students.map(s=>s.academyStart.slice(0,10)).filter(d=>/^\d{4}-\d{2}-\d{2}$/.test(d)&&new Date(d+'T00:00:00Z').getUTCDay()===1))).sort();
  function download(){
    if(loading||!rows.length)return;
    const sheet=XLSX.utils.json_to_sheet(rows,{header:['입학일','한글이름','영어이름']});
    sheet['!cols']=[{wch:14},{wch:20},{wch:30}];
    const book=XLSX.utils.book_new();XLSX.utils.book_append_sheet(book,sheet,'입학생 이름표');
    const stamp=new Date().toISOString().replace(/[-:.TZ]/g,'');
    XLSX.writeFile(book,`입학생_이름표_${date}_${stamp}.xlsx`);
  }
  return <section aria-label="입학생 이름표 엑셀" style={{background:'#fff',border:'1px solid #dce2f0',borderRadius:14,padding:18,margin:'16px 0'}}>
    <h2 style={{fontSize:17,marginBottom:8}}>입학생 이름표 · 엑셀 / 출력</h2>
    <p style={{fontSize:13,color:'#64748b',marginBottom:12}}>선택한 날 처음 수업을 시작하는 학생만 입학일·한글이름·영어이름으로 저장합니다.</p>
    <div style={{display:'flex',gap:10,alignItems:'center',flexWrap:'wrap'}}>
      <label>입학일 <input aria-label="이름표 입학일" type="date" value={date} onChange={e=>setDate(e.target.value)} style={{padding:9,border:'1px solid #cbd5e1',borderRadius:8}}/></label>
      <select aria-label="월요일 입학생 선택" value={dates.includes(date)?date:''} onChange={e=>{if(e.target.value)setDate(e.target.value)}} style={{padding:10,border:'1px solid #cbd5e1',borderRadius:8,maxWidth:'100%'}}>
        <option value="">월요일 입학일 선택</option>{dates.map(d=><option key={d} value={d}>{d} (월)</option>)}
      </select>
      <b>{loading?'불러오는 중':`${rows.length}명`}</b>
      {!loading&&<StudentNamePrint rows={rows}/>}
      <button type="button" onClick={download} disabled={loading||!rows.length} style={{background:loading||!rows.length?'#cbd5e1':'#4f59b8',color:'#fff',padding:'11px 18px',border:0,borderRadius:9,fontWeight:700,cursor:rows.length?'pointer':'default'}}>입학생 엑셀 저장</button>
    </div>
    {!loading&&!rows.length&&<p style={{fontSize:13,color:'#64748b',marginTop:10}}>선택한 날짜에 입학하는 학생이 없습니다.</p>}
    {!!rows.length&&<details style={{marginTop:12,fontSize:13}}><summary>저장할 명단 미리보기 ({rows.length}명)</summary><div style={{overflowX:'auto',marginTop:8}}><table style={{width:'100%',textAlign:'left'}}><thead><tr><th>입학일</th><th>한글이름</th><th>영어이름</th></tr></thead><tbody>{rows.map((r,i)=><tr key={i}><td>{r.입학일}</td><td>{r.한글이름||'미입력'}</td><td>{r.영어이름||'미입력'}</td></tr>)}</tbody></table></div><p style={{marginTop:8,color:'#64748b'}}>이름이 미입력된 경우 엑셀에는 빈칸으로 저장됩니다.</p></details>}
  </section>;
}
