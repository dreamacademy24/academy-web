"use client";
import { getShSlots, shuttleDescription, SHUTTLE_PRESERVED_DATES } from '@/lib/shuttleTours';
import { useState, useEffect, useMemo, useCallback } from "react";
import { toastErr } from "@/lib/toast";
import { createClient } from "@supabase/supabase-js";
import { ILCORSO_APPLICATION_NAME, readRouteDescription, writeRouteDescription } from '@/lib/shuttleRoute';

const supabase = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!
);

interface ScheduleItem {
  id: string;
  type: "shuttle" | "afterschool" | "fieldtrip";
  date: string;
  title: string;
  description: string | null;
  is_deployed: boolean;
  deploy_month: string | null;
  created_at?: string;
}

// ─────────────────────────────────────────────────────────────
// 투어 패턴 — ⚠️ 손님 신청 화면(app/portal/shuttle, app/shuttle)과 동일 규칙 유지 필수!
// 규칙: "그 달의 몇 번째 요일"(nthWeekday) 홀/짝 — 격주 기준주(BASE_A) 방식 아님
// ─────────────────────────────────────────────────────────────
function pad2(n: number) { return String(n).padStart(2, "0"); }
function ymd(d: Date) { return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`; }
export function generateItems(month: string): Omit<ScheduleItem, "id" | "created_at">[] {
  const [yStr, mStr] = month.split("-");
  const year = Number(yStr);
  const monthIdx = Number(mStr) - 1;
  const out: Omit<ScheduleItem, "id" | "created_at">[] = [];
  const lastDay = new Date(year, monthIdx + 1, 0).getDate();
  for (let day = 1; day <= lastDay; day++) {
    const d = new Date(year, monthIdx, day);
    const ds = ymd(d);
    const slots = getShSlots(ds);
    if (slots === 'holiday') continue;
    for (const slot of slots) {
      out.push({ type: 'shuttle', date: ds, title: slot.name,
        description: shuttleDescription(slot), is_deployed: false, deploy_month: month });
    }
  }
  return out;
}

// ─────────────────────────────────────────────────────────────
// 월 네비게이션 유틸
// ─────────────────────────────────────────────────────────────
function curMonth(offset = 0): string {
  const d = new Date();
  d.setDate(1);
  d.setMonth(d.getMonth() + offset);
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}`;
}
function monthShift(m: string, delta: number): string {
  const [y, mm] = m.split("-").map(Number);
  const d = new Date(y, mm - 1 + delta, 1);
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}`;
}
function monthLabel(m: string): string {
  const [y, mm] = m.split("-").map(Number);
  return `${y}년 ${mm}월`;
}
function calendarCells(month: string): { date: string; inMonth: boolean }[] {
  const [y, mm] = month.split("-").map(Number);
  const first = new Date(y, mm - 1, 1);
  const startDow = first.getDay(); // 0=Sun
  const start = new Date(first);
  start.setDate(first.getDate() - startDow);
  const cells: { date: string; inMonth: boolean }[] = [];
  for (let i = 0; i < 42; i++) {
    const d = new Date(start);
    d.setDate(start.getDate() + i);
    cells.push({ date: ymd(d), inMonth: d.getMonth() === mm - 1 });
  }
  return cells;
}

// ─────────────────────────────────────────────────────────────
// 메인 컴포넌트 (투어셔틀 배포 캘린더 전용)
// ─────────────────────────────────────────────────────────────
export default function ScheduleDeploy() {
  const [month, setMonth] = useState<string>(curMonth(0));
  const [items, setItems] = useState<ScheduleItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState<"" | "generate" | "deploy">("");
  const [editing, setEditing] = useState<ScheduleItem | null>(null);
  const [editTitle, setEditTitle] = useState("");
  const [editDesc, setEditDesc] = useState("");
  const [editDisplayName, setEditDisplayName] = useState("");
  const [editRoute, setEditRoute] = useState("");
  const [editSaving, setEditSaving] = useState(false);

  // 장소 직접 추가 모달 상태
  const [placeOpen, setPlaceOpen] = useState(false);
  const [placeForm, setPlaceForm] = useState({ date: "", title: "", desc: "", back: "" });
  const [placeSaving, setPlaceSaving] = useState(false);

  async function saveAddPlace() {
    if (!placeForm.date || !placeForm.title.trim()) { toastErr("날짜와 장소명은 필수입니다."); return; }
    setPlaceSaving(true);
    const dm = placeForm.date.slice(0, 7); // YYYY-MM
    const depart = placeForm.desc.trim();
    const back = placeForm.back.trim();
    // desc 컬럼에 출발/복귀를 함께 저장 (예: "출발 08:30am · 복귀 15:00")
    let description: string | null = null;
    if (depart && back) description = `출발 ${depart} · 복귀 ${back}`;
    else if (depart) description = depart;
    else if (back) description = `복귀 ${back}`;
    const { error } = await supabase.from("schedule_items").insert({
      type: "shuttle",
      date: placeForm.date,
      title: placeForm.title.trim(),
      description,
      is_deployed: true,
      deploy_month: dm,
    });
    setPlaceSaving(false);
    if (error) { toastErr("저장 실패: " + error.message); return; }
    setPlaceOpen(false);
    setPlaceForm({ date: "", title: "", desc: "", back: "" });
    if (dm !== month) setMonth(dm); // 다른 달이면 그 달로 이동 (load는 useEffect가 처리)
    else await load();
  }

  const load = useCallback(async () => {
    setLoading(true);
    const { data, error } = await supabase
      .from("schedule_items")
      .select("*")
      .eq("deploy_month", month)
      .eq("type", "shuttle")
      .order("date", { ascending: true });
    if (error) {
      console.error("[schedule_items] load 실패:", error);
      setItems([]);
    } else {
      setItems((data || []) as ScheduleItem[]);
    }
    setLoading(false);
  }, [month]);

  useEffect(() => { load(); }, [load]);

  const itemsByDate = useMemo(() => {
    const map = new Map<string, ScheduleItem[]>();
    for (const it of items) {
      const arr = map.get(it.date) || [];
      arr.push(it);
      map.set(it.date, arr);
    }
    return map;
  }, [items]);

  const isDeployed = useMemo(() => items.length > 0 && items.every(i => i.is_deployed), [items]);

  async function runGenerate() {
    if (busy) return;
    setBusy("generate");
    const { data: booked, error: bookedError } = await supabase.from("shuttle_applications")
      .select("tour_date,status").gte("tour_date", month + "-01").lt("tour_date", monthShift(month, 1) + "-01");
    if (bookedError) { setBusy(""); toastErr("기존 신청 확인 실패: " + bookedError.message); return; }
    const preserved = new Set(SHUTTLE_PRESERVED_DATES);
    for (const row of booked || []) if (!["cancelled", "cancel", "취소"].includes(row.status || "")) preserved.add(row.tour_date);
    const gen = generateItems(month).filter(item => !preserved.has(item.date));
    if (gen.length === 0) { setBusy(""); toastErr("생성할 항목이 없습니다."); return; }
    const ok = confirm(`${monthLabel(month)} 투어셔틀 ${gen.length}건을 자동 생성합니다.\n기존 신청이 있는 날짜와 지정 예외 날짜는 유지하고, 나머지 날짜의 셔틀 항목을 교체합니다. 계속할까요?`);
    if (!ok) { setBusy(""); return; }
    const { error: delErr } = await supabase
      .from("schedule_items")
      .delete()
      .eq("deploy_month", month)
      .eq("type", "shuttle")
      .not("date", "in", `(${Array.from(preserved).join(",")})`);
    if (delErr) {
      setBusy("");
      toastErr("기존 항목 삭제 실패: " + delErr.message);
      return;
    }
    const { error: insErr } = await supabase.from("schedule_items").insert(gen);
    setBusy("");
    if (insErr) { toastErr("생성 실패: " + insErr.message); return; }
    await load();
  }

  async function runDeploy() {
    if (busy) return;
    if (items.length === 0) { toastErr("배포할 항목이 없습니다. 먼저 자동 생성하세요."); return; }
    const ok = confirm(`${monthLabel(month)} 투어셔틀 ${items.length}건을 배포합니다. 포털에서 보이게 됩니다. 계속할까요?`);
    if (!ok) return;
    setBusy("deploy");
    const { error } = await supabase
      .from("schedule_items")
      .update({ is_deployed: true })
      .eq("deploy_month", month)
      .eq("type", "shuttle");
    setBusy("");
    if (error) { toastErr("배포 실패: " + error.message); return; }
    await load();
  }

  function openEdit(it: ScheduleItem) {
    const description = readRouteDescription(it.description || "");
    setEditing(it);
    setEditTitle(it.title);
    setEditDesc(description.body);
    setEditDisplayName(description.displayName || "");
    setEditRoute(description.route || "");
  }
  function closeEdit() {
    setEditing(null); setEditTitle(""); setEditDesc("");
  }
  async function saveEdit() {
    if (!editing) return;
    setEditSaving(true);
    const description = writeRouteDescription(editDesc, editDisplayName, editRoute);
    const { error } = await supabase
      .from("schedule_items")
      .update({ title: editTitle.trim(), description: description || null })
      .eq("id", editing.id);
    setEditSaving(false);
    if (error) { toastErr("저장 실패: " + error.message); return; }
    closeEdit();
    await load();
  }
  async function deleteEdit() {
    if (!editing) return;
    if (!confirm("이 항목을 삭제할까요?")) return;
    setEditSaving(true);
    const { error } = await supabase.from("schedule_items").delete().eq("id", editing.id);
    setEditSaving(false);
    if (error) { toastErr("삭제 실패: " + error.message); return; }
    closeEdit();
    await load();
  }

  const cells = useMemo(() => calendarCells(month), [month]);
  const today = ymd(new Date());

  return (
    <div>
      <div style={{background:"#fff",borderRadius:14,padding:16,boxShadow:"0 2px 12px rgba(0,0,0,0.05)"}}>
        {/* 상단바 */}
        <div style={{display:"flex",flexWrap:"wrap",gap:10,alignItems:"center",marginBottom:14}}>
          <div style={{display:"flex",gap:4,background:"#f8fafc",border:"1px solid #e2e8f0",borderRadius:10,padding:3}}>
            <button onClick={() => setMonth(m => monthShift(m, -1))} style={{padding:"7px 12px",border:"none",borderRadius:7,fontSize:13,fontWeight:700,cursor:"pointer",fontFamily:"inherit",background:"transparent",color:"#475569"}}>◀</button>
            <button onClick={() => setMonth(curMonth(0))} style={{padding:"7px 14px",border:"none",borderRadius:7,fontSize:13,fontWeight:700,cursor:"pointer",fontFamily:"inherit",background:"#1a6fc4",color:"#fff",minWidth:130,textAlign:"center"}}>{monthLabel(month)}</button>
            <button onClick={() => setMonth(m => monthShift(m, 1))} style={{padding:"7px 12px",border:"none",borderRadius:7,fontSize:13,fontWeight:700,cursor:"pointer",fontFamily:"inherit",background:"transparent",color:"#475569"}}>▶</button>
          </div>

          <button
            onClick={runGenerate}
            disabled={!!busy}
            style={{padding:"9px 14px",border:"none",borderRadius:8,fontSize:13,fontWeight:700,cursor:busy?"not-allowed":"pointer",fontFamily:"inherit",background:"#f59e0b",color:"#fff",opacity:busy?0.6:1}}
          >⚡ {busy==="generate" ? "생성중..." : "자동생성"}</button>

          <button
            onClick={() => { setPlaceForm({ date: "", title: "", desc: "", back: "" }); setPlaceOpen(true); }}
            style={{padding:"9px 14px",border:"none",borderRadius:8,fontSize:13,fontWeight:700,cursor:"pointer",fontFamily:"inherit",background:"#1a6fc4",color:"#fff"}}
          >+ 장소 직접 추가</button>

          <span
            style={{
              padding:"6px 12px",
              borderRadius:999,
              fontSize:12,
              fontWeight:700,
              background:isDeployed?"#dcfce7":"#f1f5f9",
              color:isDeployed?"#15803d":"#64748b",
            }}
          >{isDeployed ? "✅ 배포됨" : "⏸ 미배포"}</span>

          <div style={{flex:1}} />

          <button
            onClick={runDeploy}
            disabled={!!busy || items.length === 0}
            style={{padding:"9px 16px",border:"none",borderRadius:8,fontSize:13,fontWeight:700,cursor:(busy||items.length===0)?"not-allowed":"pointer",fontFamily:"inherit",background:"#16a34a",color:"#fff",opacity:(busy||items.length===0)?0.6:1}}
          >🚀 {busy==="deploy" ? "배포중..." : "이번 달 배포"}</button>
        </div>

        {/* 요일 헤더 */}
        <div style={{display:"grid",gridTemplateColumns:"repeat(7,1fr)",gap:6,marginBottom:6}}>
          {["일","월","화","수","목","금","토"].map((d, i) => (
            <div key={d} style={{textAlign:"center",fontSize:11.5,fontWeight:800,padding:"6px 0",color:i===0?"#dc2626":i===6?"#1a6fc4":"#475569"}}>{d}</div>
          ))}
        </div>

        {/* 달력 */}
        {loading ? (
          <div style={{textAlign:"center",padding:40,color:"#94a3b8",fontSize:13}}>불러오는 중...</div>
        ) : (
          <div style={{display:"grid",gridTemplateColumns:"repeat(7,1fr)",gap:6}}>
            {cells.map((c, i) => {
              const dt = new Date(c.date + "T00:00:00");
              const dayNum = dt.getDate();
              const isToday = c.date === today;
              const dow = dt.getDay();
              const dayItems = itemsByDate.get(c.date) || [];
              return (
                <div
                  key={i}
                  style={{
                    minHeight:96,
                    background:c.inMonth?"#fff":"#f8fafc",
                    border:"1px solid #e2e8f0",
                    borderRadius:8,
                    padding:6,
                    opacity:c.inMonth?1:0.55,
                    display:"flex",
                    flexDirection:"column",
                    gap:3,
                  }}
                >
                  <div style={{display:"flex",alignItems:"center",justifyContent:"space-between"}}>
                    <span style={{
                      fontSize:11.5,fontWeight:800,
                      color:dow===0?"#dc2626":dow===6?"#1a6fc4":"#1a1a2e",
                    }}>{dayNum}</span>
                    {isToday && <span style={{fontSize:9,fontWeight:800,background:"#1a6fc4",color:"#fff",padding:"1px 5px",borderRadius:4}}>TODAY</span>}
                  </div>
                  {dayItems.map(it => {
                    const bg = it.is_deployed ? "#dcfce7" : "#dbeafe";
                    const fg = it.is_deployed ? "#15803d" : "#1e40af";
                    const time = (it.description || "").split("-")[0].trim();
                      const routeName = readRouteDescription(it.description || '').displayName || it.title;
                      const shortTitle = routeName.length > 9 ? routeName.slice(0, 9) + "…" : routeName;
                    return (
                      <button
                        key={it.id}
                        onClick={() => openEdit(it)}
                        title={`${it.description || ""} ${it.title}`}
                        style={{
                          background:bg,color:fg,border:"none",borderRadius:5,
                          padding:"3px 5px",fontSize:10.5,fontWeight:700,textAlign:"left",
                          cursor:"pointer",fontFamily:"inherit",lineHeight:1.25,
                          whiteSpace:"nowrap",overflow:"hidden",textOverflow:"ellipsis",
                        }}
                      >
                        {time ? `${time} ` : ""}{shortTitle}
                      </button>
                    );
                  })}
                </div>
              );
            })}
          </div>
        )}

        <div style={{marginTop:10,fontSize:11,color:"#94a3b8"}}>
          총 {items.length}건 · 배포된 일정은 최종달력과 손님 신청 화면에 함께 반영됩니다. 항목을 눌러 수정·삭제할 수 있습니다. 기존 신청자는 신청변경에서 별도로 확인해주세요.
        </div>
      </div>

      {/* 장소 직접 추가 모달 */}
      {placeOpen && (
        <div
          onClick={() => setPlaceOpen(false)}
          style={{position:"fixed",inset:0,background:"rgba(0,0,0,0.45)",display:"flex",alignItems:"center",justifyContent:"center",zIndex:100,padding:20}}
        >
          <div
            onClick={e => e.stopPropagation()}
            style={{background:"#fff",borderRadius:14,width:"100%",maxWidth:420,padding:20,boxShadow:"0 20px 60px rgba(0,0,0,0.18)"}}
          >
            <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",marginBottom:14}}>
              <h3 style={{fontSize:15,fontWeight:800,margin:0}}>📍 장소 직접 추가</h3>
              <button onClick={() => setPlaceOpen(false)} style={{background:"none",border:"none",fontSize:20,cursor:"pointer",color:"#6b7c93"}}>✕</button>
            </div>
            <label style={{display:"block",fontSize:11.5,fontWeight:700,color:"#475569",marginBottom:5}}>날짜 <span style={{color:"#dc2626"}}>*</span></label>
            <input
              type="date"
              value={placeForm.date}
              onChange={e => setPlaceForm(p => ({ ...p, date: e.target.value }))}
              style={{width:"100%",padding:"9px 11px",border:"1px solid #e2e8f0",borderRadius:8,fontSize:13,fontFamily:"inherit",marginBottom:12,outline:"none"}}
            />
            <label style={{display:"block",fontSize:11.5,fontWeight:700,color:"#475569",marginBottom:5}}>장소명 <span style={{color:"#dc2626"}}>*</span></label>
            <input
              value={placeForm.title}
              onChange={e => setPlaceForm(p => ({ ...p, title: e.target.value }))}
              placeholder="예: 세부 사파리"
              style={{width:"100%",padding:"9px 11px",border:"1px solid #e2e8f0",borderRadius:8,fontSize:13,fontFamily:"inherit",marginBottom:12,outline:"none"}}
            />
            <label style={{display:"block",fontSize:11.5,fontWeight:700,color:"#475569",marginBottom:5}}>출발시간 / 설명</label>
            <input
              value={placeForm.desc}
              onChange={e => setPlaceForm(p => ({ ...p, desc: e.target.value }))}
              placeholder="예: 08:30am"
              style={{width:"100%",padding:"9px 11px",border:"1px solid #e2e8f0",borderRadius:8,fontSize:13,fontFamily:"inherit",marginBottom:12,outline:"none"}}
            />
            <label style={{display:"block",fontSize:11.5,fontWeight:700,color:"#475569",marginBottom:5}}>돌아오는 시간 / 복귀</label>
            <input
              value={placeForm.back}
              onChange={e => setPlaceForm(p => ({ ...p, back: e.target.value }))}
              placeholder='예: "15:00" 또는 "2시간 30분 후"'
              style={{width:"100%",padding:"9px 11px",border:"1px solid #e2e8f0",borderRadius:8,fontSize:13,fontFamily:"inherit",marginBottom:16,outline:"none"}}
            />
            <div style={{display:"flex",gap:8,justifyContent:"flex-end"}}>
              <button
                onClick={() => setPlaceOpen(false)}
                disabled={placeSaving}
                style={{padding:"9px 14px",border:"1px solid #e2e8f0",borderRadius:8,fontSize:13,fontWeight:700,cursor:placeSaving?"not-allowed":"pointer",fontFamily:"inherit",background:"#fff",color:"#475569"}}
              >취소</button>
              <button
                onClick={saveAddPlace}
                disabled={placeSaving || !placeForm.date || !placeForm.title.trim()}
                style={{padding:"9px 18px",border:"none",borderRadius:8,fontSize:13,fontWeight:700,cursor:(placeSaving||!placeForm.date||!placeForm.title.trim())?"not-allowed":"pointer",fontFamily:"inherit",background:"#1a6fc4",color:"#fff",opacity:(placeSaving||!placeForm.date||!placeForm.title.trim())?0.6:1}}
              >{placeSaving ? "저장중..." : "💾 저장"}</button>
            </div>
            <div style={{marginTop:12,fontSize:11,color:"#94a3b8",lineHeight:1.5}}>
              추가된 장소는 즉시 <b>배포됨</b> 상태로 셔틀 캘린더에 표시됩니다.
            </div>
          </div>
        </div>
      )}

      {/* 편집 모달 */}
      {editing && (
        <div
          onClick={closeEdit}
          style={{position:"fixed",inset:0,background:"rgba(0,0,0,0.45)",display:"flex",alignItems:"center",justifyContent:"center",zIndex:100,padding:20}}
        >
          <div
            onClick={e => e.stopPropagation()}
            style={{background:"#fff",borderRadius:14,width:"100%",maxWidth:420,padding:20,boxShadow:"0 20px 60px rgba(0,0,0,0.18)"}}
          >
            <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",marginBottom:14}}>
              <h3 style={{fontSize:15,fontWeight:800,margin:0}}>✏️ 항목 편집</h3>
              <button onClick={closeEdit} style={{background:"none",border:"none",fontSize:20,cursor:"pointer",color:"#6b7c93"}}>✕</button>
            </div>
            <div style={{fontSize:11.5,color:"#6b7c93",marginBottom:10}}>
              날짜: <b style={{color:"#1a1a2e"}}>{editing.date}</b>
            </div>
            <label htmlFor="shuttle-edit-title" style={{display:"block",fontSize:11.5,fontWeight:700,color:"#475569",marginBottom:5}}>신청 연결 이름</label>
            <input
              id="shuttle-edit-title"
              value={editTitle}
              readOnly={editing.title === ILCORSO_APPLICATION_NAME}
              onChange={e => setEditTitle(e.target.value)}
              style={{width:"100%",padding:"9px 11px",border:"1px solid #e2e8f0",borderRadius:8,fontSize:13,fontFamily:"inherit",marginBottom:12,outline:"none"}}
            />
            <label htmlFor="shuttle-edit-display" style={{display:"block",fontSize:11.5,fontWeight:700,color:"#475569",marginBottom:5}}>고객에게 보이는 노선명</label>
            <input
              id="shuttle-edit-display"
              value={editDisplayName}
              onChange={e => setEditDisplayName(e.target.value)}
              placeholder="예: SM씨사이드몰·일콜소"
              style={{width:"100%",padding:"9px 11px",border:"1px solid #e2e8f0",borderRadius:8,fontSize:13,fontFamily:"inherit",marginBottom:12,outline:"none"}}
            />
            <label htmlFor="shuttle-edit-timing" style={{display:"block",fontSize:11.5,fontWeight:700,color:"#475569",marginBottom:5}}>출발·복귀 안내</label>
            <textarea id="shuttle-edit-timing" rows={2}
              value={editDesc}
              onChange={e => setEditDesc(e.target.value)}
              placeholder="출발 4:00pm · 복귀 2시간 30분 후"
              style={{width:"100%",padding:"9px 11px",border:"1px solid #e2e8f0",borderRadius:8,fontSize:13,fontFamily:"inherit",marginBottom:12,outline:"none"}}
            />
            <label htmlFor="shuttle-edit-route" style={{display:"block",fontSize:11.5,fontWeight:700,color:"#475569",marginBottom:5}}>경유지와 복귀 동선</label>
            <input
              id="shuttle-edit-route"
              value={editRoute}
              onChange={e => setEditRoute(e.target.value)}
              placeholder="출발지 → 경유지 → 목적지 → 복귀"
              style={{width:"100%",padding:"9px 11px",border:"1px solid #e2e8f0",borderRadius:8,fontSize:13,fontFamily:"inherit",marginBottom:16,outline:"none"}}
            />
            <p style={{fontSize:12,color:'#475569',marginTop:0}}>공개 이름만 바꿀 때는 신청 연결 이름을 유지해 주세요. 배포된 일정은 저장 즉시 반영됩니다.</p>
            <div style={{display:"flex",gap:8,justifyContent:"flex-end"}}>
              <button
                onClick={deleteEdit}
                disabled={editSaving}
                style={{padding:"9px 14px",border:"none",borderRadius:8,fontSize:13,fontWeight:700,cursor:editSaving?"not-allowed":"pointer",fontFamily:"inherit",background:"#fef2f2",color:"#dc2626"}}
              >삭제</button>
              <button
                onClick={closeEdit}
                disabled={editSaving}
                style={{padding:"9px 14px",border:"1px solid #e2e8f0",borderRadius:8,fontSize:13,fontWeight:700,cursor:editSaving?"not-allowed":"pointer",fontFamily:"inherit",background:"#fff",color:"#475569"}}
              >닫기</button>
              <button
                onClick={saveEdit}
                disabled={editSaving || !editTitle.trim()}
                style={{padding:"9px 16px",border:"none",borderRadius:8,fontSize:13,fontWeight:700,cursor:(editSaving||!editTitle.trim())?"not-allowed":"pointer",fontFamily:"inherit",background:"#1a6fc4",color:"#fff",opacity:(editSaving||!editTitle.trim())?0.6:1}}
              >{editSaving ? "저장중..." : "저장"}</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
