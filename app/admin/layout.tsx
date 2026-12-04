"use client";
import { Suspense, useState, useEffect } from "react";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { supabase } from "@/lib/supabase";
import { getAdminUserId } from "@/lib/adminAuth";
import StaffSessionBoundary from "@/components/StaffSessionBoundary";
import StaffAppManifest from "@/components/StaffAppManifest";
import {maySeeExpenseMenu,type ExpenseMenuAccess,type ExpenseMenuScope} from "@/lib/expenses/menu";

type Item = { label: string; href: string; ext?: boolean; badge?: number; expenseScope?: ExpenseMenuScope };
const NAV: { title: string; items: Item[] }[] = [
  { title: "직원업무", items: [
    { label: "직원업무 홈", href: "/staff?page=home", ext: true },
    { label: "학습 앱 데모", href: "https://dream-island-demo.vercel.app/?course=dr-f1&demo=staff" },
    { label: "직원 채팅", href: "/staff?page=chat", ext: true },
    { label: "공지사항", href: "/staff?page=announcements", ext: true },
    { label: "내 업무", href: "/staff?page=mywork", ext: true },
    { label: "전체 업무", href: "/staff?page=board", ext: true },
    { label: "달력", href: "/staff?page=calendar", ext: true },
    { label: "업무자료", href: "/staff?page=manual", ext: true },
    { label: "안내문구", href: "/staff?page=guide", ext: true },
  ]},
  { title: "학생관리", items: [
    { label: "학생관리", href: "/admin/students" },
    { label: "튜터", href: "/admin/tutor-class" },
    { label: "화상영어", href: "/admin/online-class" },
    { label: "상비약 관리", href: "/admin/med-forms" },
  ]},
  { title: "예약 · 아카데미", items: [
    { label: "예약 관리", href: "/admin/bookings" },
    { label: "올인원 상담 신청", href: "/admin/all-inclusive-applications" },
    { label: "할인코드 관리", href: "/admin/discount-codes" },
    { label: "정산 관리", href: "/admin/settlement" },
    { label: "SSP 관리", href: "/admin/ssp" },
    { label: "상담 예약", href: "/admin/consultations" },
    { label: "애프터스쿨/필드트립", href: "/admin/afterschool-fieldtrip" },
    { label: "유학원 관리", href: "/admin/agencies" },
    { label: "동의서함", href: "/admin/consents" },
    { label: "공지 배포", href: "/admin/notices" },
    { label: "엄마 화면 미리보기", href: "/admin/portal-preview" },
  ]},
  { title: "드림하우스", items: [
    { label: "드림하우스 룸", href: "/dreamhouse-rooms", ext: true },
    { label: "하우스 보고", href: "/admin/house-reports" },
    { label: "투어셔틀 관리", href: "/admin/tour-shuttle" },
    { label: "차량 스케줄", href: "/admin/vehicle-schedule" },
    { label: "체크인 준비", href: "/admin/checkin-details" },
    { label: "시재 관리", href: "/admin/cash-ledger" },
  ]},
  { title: "리조트", items: [
    { label: "큐브나인 예약현황", href: "/admin/cube9-rooms" },
    { label: "인보이스 생성", href: "/admin/resort-invoice" },
    { label: "결제내역", href: "/admin/resort-payments" },
    { label: "제이파크 계약서", href: "/admin/resort-contract" },
  ]},
  { title: "식단 관련 업무", items: [
    { label: "식단 관련 업무", href: "/admin/meal-plan" },
    { label: "식단생성", href: "/admin/mori" },
  ]},
  { title: "현지직원", items: [
    { label: "Student Name Print", href: "/admineng/student-name-print" },
    { label: "Local Staff Hub", href: "/admineng/hub", ext: true },
    { label: "Expenses", href: "/admineng/expenses", expenseScope: "submit" },
    { label: "Shuttle Schedule", href: "/ashuttle", ext: true },
  ]},
  { title: "기타 업무", items: [
    { label: "Certificate 공문서", href: "/admin/certificates" },
    { label: "직원 가이드", href: "/staff-guide.html", ext: true },
    { label: "자료모음", href: "/admin/resources" },
    { label: "지난 내역 보관함", href: "/admin/archive" },
    { label: "사이트 관리", href: "/admin/site" },
    { label: "민에듀 공구", href: "/admin/minedu" },
    { label: "다온맘 예약현황", href: "/admin/daonmam" },
    { label: "다온맘 (현황·정산)", href: "/daonmam-status", ext: true },
    { label: "다온맘 신청폼 (비밀주소)", href: "/daonmam-m8x3k1q/index.html?preview=dream", ext: true },
    { label: "이메일", href: "https://privateemail.com/appsuite/", ext: true },
  ]},
];

// CEO 전용 메뉴 — admin-ceo / admin-may 계정에서만 노출 (메이 요청)
const CEO_USERS = ["admin-ceo", "admin-may"];
const CEO_NAV: { title: string; items: Item[] }[] = [
  { title: "CEO 전용", items: [
    { label: "Expenses", href: "/admin/may/expenses", expenseScope: "review" },
    { label: "손익장부", href: "/admin/may/ledger" },
    { label: "HR 인사·급여", href: "/admin/HR" },
  ]},
];

function AdminViewSource({ onChange }: { onChange: (src: string) => void }) {
  const searchParams = useSearchParams();
  const src = searchParams.get("src") || "";
  useEffect(() => { onChange(src); }, [src, onChange]);
  return null;
}

export default function AdminLayout({ children }: { children: React.ReactNode }) {
  const pathname = usePathname() || "";
  const [open, setOpen] = useState<Record<string, boolean>>({});
  const [hidden, setHidden] = useState(false);
  const [viewSrc, setViewSrc] = useState("");
  const [framed, setFramed] = useState(false);
  const [tutorAlerts, setTutorAlerts] = useState(0);
  const [onlineAlerts, setOnlineAlerts] = useState(0);
  const [roomAlerts, setRoomAlerts] = useState(0);
  const [isCeo, setIsCeo] = useState(false);
  const [expenseMenu,setExpenseMenu]=useState<ExpenseMenuAccess>({canSubmit:false,canReview:false});

  useEffect(() => {
    let live=true,request=0;
    const refresh=async()=>{
      const current=++request;
      setExpenseMenu({canSubmit:false,canReview:false});
      try{
        const response=await fetch("/api/expenses/access",{credentials:"same-origin",cache:"no-store"});
        const data=response.ok?await response.json():null;
        if(live&&current===request)setExpenseMenu({canSubmit:data?.canSubmit===true,canReview:data?.canReview===true});
      }catch{}
    };
    void refresh();
    window.addEventListener("focus",refresh);window.addEventListener("storage",refresh);
    return()=>{live=false;window.removeEventListener("focus",refresh);window.removeEventListener("storage",refresh);};
  },[pathname]);

  useEffect(() => {
    try { setFramed(window.self !== window.top); } catch { setFramed(true); }
  }, []);

  useEffect(() => {
    try { setIsCeo(CEO_USERS.includes(getAdminUserId() || "")); } catch {}
  }, [pathname]);

  const navGroups = (isCeo || expenseMenu.canReview ? [...NAV, ...CEO_NAV] : NAV).map(group=>({...group,items:group.items.filter(item=>maySeeExpenseMenu(item.expenseScope,expenseMenu))}));

  useEffect(() => {
    (async () => {
      try {
        const { data } = await supabase.from("bookings").select("accom_type,house_no,accom_room,status,checkout_date");
        const d = new Date();
        const today = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
        const n = (data || []).filter((b: { accom_type?: string; house_no?: string; accom_room?: string; status?: string; checkout_date?: string }) => (b.accom_type || "").includes("드림하우스") && !String(b.house_no || b.accom_room || "").trim() && !(b.status || "").includes("취소") && (!b.checkout_date || String(b.checkout_date).slice(0, 10) >= today)).length;
        setRoomAlerts(n);
      } catch {}
    })();
  }, []);

  useEffect(() => {
    const init: Record<string, boolean> = {};
    navGroups.forEach(g => { init[g.title] = g.items.some(it => it.ext ? (pathname === "/admin/view" && viewSrc === it.href) : (pathname === it.href || pathname.startsWith(it.href + "/"))); });
    setOpen(init);
    if (typeof window !== "undefined" && window.innerWidth < 900) setHidden(true);
  }, [pathname, viewSrc, isCeo]);

  useEffect(() => {
    if(expenseMenu.canReview && (pathname === "/admin/may/expenses" || pathname.startsWith("/admin/may/expenses/"))) {
      setOpen(previous=>({...previous,"CEO 전용":true}));
    }
  },[pathname,expenseMenu.canReview]);

  useEffect(() => {
    let live=true,busy=false;
    const refresh=async()=>{if(busy||document.hidden)return;busy=true;try{
      const r=await fetch('/api/staff/class-applications',{cache:'no-store'});
      if(r.ok){const d=await r.json();if(live){setTutorAlerts(d.counts.tutor);setOnlineAlerts(d.counts.online);}}
    }catch{}finally{busy=false;}};
    const message=(e:MessageEvent)=>{if(e.origin===window.location.origin&&e.data?.type==='class-applications-changed')void refresh();};
    void refresh();const timer=setInterval(refresh,30000);
    window.addEventListener('focus',refresh);window.addEventListener('message',message);document.addEventListener('visibilitychange',refresh);
    return()=>{live=false;clearInterval(timer);window.removeEventListener('focus',refresh);window.removeEventListener('message',message);document.removeEventListener('visibilitychange',refresh);};
  }, [pathname]);

  // Online attendance has its own tutor sign-in, separate from the staff workspace.
  const content = pathname === "/admin" || pathname === "/admin/online-class-attendance" ? children : (
    <StaffSessionBoundary requiredRole="korean_admin">{children}</StaffSessionBoundary>
  );

  if (framed || pathname === "/admin/checkin-print") return <>{content}</>;

  const isView = pathname === "/admin/view";
  const chatParams = new URLSearchParams(viewSrc.split('?')[1] || '');
  const chatPopout = isView && viewSrc.startsWith('/staff?') && chatParams.get('page') === 'chat' && chatParams.get('popout') === '1';
  const badgeFor = (it: Item) => it.href === "/admin/bookings" ? roomAlerts : it.href === "/admin/tutor-class" ? tutorAlerts : it.href === "/admin/online-class" ? onlineAlerts : 0;
  const active = (it: Item) => it.ext
    ? (isView && viewSrc === it.href)
    : (!isView && (pathname === it.href || pathname.startsWith(it.href + "/")));
  const todayOn = !isView && pathname === "/admin/today";

  // HR ERP(/admin/HR)는 사이드바 미노출 · 별도 로그인 게이트 (완전 별개 접속)
  if (pathname === "/admin/HR" || pathname.startsWith("/admin/HR/")) {
    return <>{children}</>;
  }

  return (
    <div className={isView && (viewSrc === "/staff" || viewSrc.startsWith("/staff?")) ? "staff-mobile-host"+(chatPopout?' staff-chat-popout-host':'') : undefined} style={{ display: "flex", minHeight: "100vh", fontFamily: "'Apple SD Gothic Neo','Noto Sans KR',sans-serif" }}>
      {isView && (viewSrc === "/staff" || viewSrc.startsWith("/staff?")) && <StaffAppManifest />}
      <Suspense fallback={null}><AdminViewSource onChange={setViewSrc} /></Suspense>
      <style>{`@media(max-width:760px){.staff-mobile-host{min-height:0!important}.staff-mobile-host>aside,.staff-mobile-host>.admin-main>button.admin-noprint{display:none!important}.staff-mobile-host>.admin-main{height:var(--staff-viewport,100dvh)!important;overflow:hidden!important}.staff-mobile-host>.admin-main iframe{height:var(--staff-viewport,100dvh)!important}}@media print{.admin-noprint{display:none!important}.admin-main{height:auto!important;overflow:visible!important}}`}</style>
      {chatPopout && <style>{`.staff-chat-popout-host>aside,.staff-chat-popout-host>.admin-main>button.admin-noprint{display:none!important}.staff-chat-popout-host>.admin-main{height:100dvh!important;overflow:hidden!important}.staff-chat-popout-host iframe{height:100dvh!important}`}</style>}
      {!hidden && !chatPopout && (
        <aside className="admin-noprint" style={{ width: 224, flexShrink: 0, background: "#3a47a8", color: "#eef0fc", height: "100vh", position: "sticky", top: 0, overflowY: "auto" }}>
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", padding: "14px 16px", borderBottom: "1px solid rgba(255,255,255,0.16)" }}>
            <Link href="/admin/today" style={{ fontSize: 15, fontWeight: 800, color: "#fff", textDecoration: "none" }}>DREAM <span style={{ color: "#FFD54A" }}>WORKSPACE</span></Link>
            <button onClick={() => setHidden(true)} title="사이드바 숨기기" style={{ background: "none", border: "none", color: "#c5cbf2", cursor: "pointer", fontSize: 18 }}>‹</button>
          </div>
          <Link href="/admin/today" style={{ display: "flex", alignItems: "center", gap: 8, padding: "13px 18px", fontSize: 15, fontWeight: 700, color: todayOn ? "#fff" : "#eef0fc", textDecoration: "none", background: todayOn ? "rgba(255,255,255,0.20)" : "transparent", borderBottom: "1px solid rgba(255,255,255,0.12)" }}>오늘 한눈에</Link>
          {navGroups.map(g => (
            <div key={g.title}>
              <button type="button" aria-expanded={Boolean(open[g.title])} onClick={() => setOpen(o => ({ ...o, [g.title]: !o[g.title] }))}
                style={{ display: "flex", alignItems: "center", justifyContent: "space-between", width: "100%", border: 0, textAlign: "left", fontFamily: "inherit", padding: "13px 18px", fontSize: 15, fontWeight: 800, color: "#fff", cursor: "pointer", borderBottom: "1px solid rgba(255,255,255,0.12)", background: open[g.title] ? "rgba(0,0,0,0.14)" : "transparent" }}>
                {g.title} <span style={{ color: open[g.title] ? "#FFD54A" : "#c5cbf2", fontSize: 12 }}>{open[g.title] ? "▲" : "▼"}</span>
              </button>
              {open[g.title] && g.items.map(it => {
                const on = active(it);
                const bdg = badgeFor(it);
                const style: React.CSSProperties = { display: "flex", alignItems: "center", justifyContent: "space-between", padding: "11px 18px 11px 30px", fontSize: 14.5, fontWeight: on ? 700 : 500, textDecoration: "none", color: on ? "#fff" : "#dfe2fa", background: on ? "rgba(255,255,255,0.22)" : "rgba(0,0,0,0.07)", borderBottom: "1px solid rgba(255,255,255,0.06)" };
                // 외부 도메인(https)은 iframe 불가 — 새 탭으로 연다
                if (it.href.startsWith("http")) {
                  return (
                    <a key={it.href} href={it.href} target="_blank" rel="noreferrer" style={style}>
                      <span>{it.label} ↗</span>
                    </a>
                  );
                }
                const to = it.ext ? `/admin/view?src=${encodeURIComponent(it.href)}` : it.href;
                return (
                  <Link key={it.href} href={to} aria-current={on ? "page" : undefined} style={style}>
                    <span>{it.label}</span>
                    {bdg > 0 && <span style={{ minWidth: 19, height: 19, padding: "0 5px", fontSize: 11, fontWeight: 800, color: "#c62828", background: "#fff", borderRadius: 10, display: "flex", alignItems: "center", justifyContent: "center", boxShadow: "0 1px 4px rgba(0,0,0,0.25)" }} aria-label={`확인할 신청 ${bdg}건`}>{bdg}</span>}
                  </Link>
                );
              })}
            </div>
          ))}
          <div style={{ height: 24 }} />
        </aside>
      )}
      <main className="admin-main" style={{ flex: 1, minWidth: 0, overflow: "auto", height: "100vh", position: "relative" }}>
        {hidden && !chatPopout && (
          <button className="admin-noprint" onClick={() => setHidden(false)} title="메뉴 열기" style={{ position: "sticky", top: 8, left: 8, zIndex: 50, background: "#3a47a8", color: "#fff", border: "none", borderRadius: 8, padding: "6px 12px", cursor: "pointer", fontSize: 14, margin: 8 }}>☰ 메뉴</button>
        )}
        {content}
      </main>
    </div>
  );
}

