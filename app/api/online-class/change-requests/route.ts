import { createClient } from '@supabase/supabase-js'
import { NextResponse } from 'next/server'
import { sendTelegramTeachers, escapeHtml } from '@/lib/telegram'
import { buildOnlineSessionDates } from '@/lib/onlineClassSchedule'
import { isPortalAdmin } from '@/lib/portalAuth'
import { resolveChangeTime } from '@/lib/onlineChangeTime'
import { scheduleChangeForEdit } from '@/lib/onlineScheduleChange'

const supabase = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.SUPABASE_SERVICE_ROLE_KEY!
)

const DAY_MAP: Record<string, number> = { '월': 1, '화': 2, '수': 3, '목': 4, '금': 5, '토': 6 }
const DAY_KR_BY_JS = ['일', '월', '화', '수', '목', '금', '토']

function genDates(startDate: string, daysOfWeek: string[], count: number): string[] {
  const dates: string[] = []
  const targetDays = daysOfWeek.map(d => DAY_MAP[d]).filter(Boolean)
  const cursor = new Date(startDate + 'T00:00:00')
  let guard = 0
  while (dates.length < count && guard < 1000) {
    const jsDay = cursor.getDay()
    const mapped = jsDay === 0 ? 7 : jsDay
    if (targetDays.includes(mapped)) {
      dates.push(`${cursor.getFullYear()}-${String(cursor.getMonth() + 1).padStart(2, '0')}-${String(cursor.getDate()).padStart(2, '0')}`)
    }
    cursor.setDate(cursor.getDate() + 1)
    guard++
  }
  return dates
}

function phOf(kr: string | null): string | null {
  if (!kr || !/^\d{1,2}:\d{2}/.test(kr)) return null
  const [h, m] = kr.split(':').map(Number)
  return `${String((h + 23) % 24).padStart(2, '0')}:${String(m).padStart(2, '0')}`
}

// 어드민: 변경요청 목록
export async function GET(req: Request) {
  const { searchParams } = new URL(req.url)
  const status = searchParams.get('status')
  const tutorId = searchParams.get('tutor_id')          // 티쳐 수신함
  const teacherStatus = searchParams.get('teacher_status')
  let q = supabase
    .from('online_change_requests')
    .select('*, enrollment:online_enrollments(id, student_name, student_name_en, days_of_week, class_time_kr, day_times, start_date, end_date, tutor_id, tutor:online_tutors(id, name_display))')
    .order('created_at', { ascending: false })
  if (status) q = q.eq('status', status)
  if (teacherStatus) q = q.eq('teacher_status', teacherStatus)
  const { data, error } = await q
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  let rows = data ?? []
  // 티쳐 수신함: change_request.tutor_id는 생성 시점 스냅샷(미배정 후 배정 시 stale)이므로
  // enrollment의 현재 배정 tutor_id 기준으로 필터한다.
  if (tutorId) rows = rows.filter((r: any) => (r.enrollment?.tutor_id || r.tutor_id) === tutorId)
  return NextResponse.json({ requests: rows })
}

// 어드민: 승인/거절
export async function PATCH(req: Request) {
  try {
    const body = await req.json()
    const { id, action, admin_note, teacher_note, processed_by } = body
    if (['approve','reject'].includes(action) && !await isPortalAdmin(req)) return NextResponse.json({error:'직원 로그인이 필요합니다.'},{status:401})
    if (!id || !['approve', 'reject', 'teacher_approve', 'teacher_reject'].includes(action)) {
      return NextResponse.json({ error: 'id, action required' }, { status: 400 })
    }

    const { data: cr } = await supabase.from('online_change_requests').select('*').eq('id', id).single()
    if (!cr) return NextResponse.json({ error: 'request not found' }, { status: 404 })
    if (cr.status !== 'pending') return NextResponse.json({ error: '이미 처리된 요청입니다.' }, { status: 400 })

    // ── 1단계: 현지 티쳐 승인/거절 ──
    if (action === 'teacher_approve') {
      await supabase.from('online_change_requests').update({ teacher_status: 'approved', teacher_note: teacher_note || null }).eq('id', id)
      return NextResponse.json({ ok: true, teacher_status: 'approved' })
    }
    if (action === 'teacher_reject') {
      await supabase.from('online_change_requests').update({ teacher_status: 'rejected', teacher_note: teacher_note || null, status: 'rejected', admin_note: '현지 선생님 거절', processed_at: new Date().toISOString() }).eq('id', id)
      return NextResponse.json({ ok: true, teacher_status: 'rejected' })
    }
    // ── 2단계(한국인): 담당 티쳐가 배정된 경우에만 현지T 승인 후 최종 승인 가능 ──
    // 미배정(담당 티쳐 없음)이면 현지 승인 단계를 건너뛰고 한국인이 바로 최종 승인 → 이후 티쳐가 take.
    const { data: _enrAssign } = await supabase.from('online_enrollments').select('tutor_id').eq('id', cr.enrollment_id).single()
    const _isAssigned = !!(_enrAssign?.tutor_id)
    if (action === 'approve' && _isAssigned && cr.teacher_status !== 'approved') {
      return NextResponse.json({ error: '현지 선생님 승인 후 최종 승인할 수 있습니다.' }, { status: 400 })
    }

    if (action === 'reject') {
      const { error } = await supabase.from('online_change_requests')
        .update({ status: 'rejected', admin_status: 'rejected', admin_note: admin_note || null, processed_by: processed_by || '관리자', processed_at: new Date().toISOString() })
        .eq('id', id)
      if (error) return NextResponse.json({ error: error.message }, { status: 500 })
      return NextResponse.json({ ok: true, status: 'rejected' })
    }

    // ───── 승인: enrollment 갱신 + 적용일 이후 예정 세션 재생성 ─────
    const { data: enroll } = await supabase
      .from('online_enrollments')
      .select('*, tutor:online_tutors(id, name_display, name_en)')
      .eq('id', cr.enrollment_id)
      .single()
    if (!enroll) return NextResponse.json({ error: 'enrollment not found' }, { status: 404 })
    if(enroll.package_plan&&cr.req_type!=='single')return NextResponse.json({error:'전·후 일정이 연결되어 있습니다. 이 요청을 반려한 뒤 학생 상세 화면에서 각 일정을 수정해주세요.'},{status:409})

    // ── 1회차만 변경: 해당 세션의 날짜/시간만 이동 (재생성 없음) ──
    if (cr.req_type === 'single') {
      if (!cr.session_id) return NextResponse.json({ error: 'session_id 없음' }, { status: 400 })
      let confirmedTime: string | null
      try { confirmedTime = resolveChangeTime(cr.req_time_kr, body.confirmed_time_kr) }
      catch (error) { return NextResponse.json({error: error instanceof Error ? error.message : '확정 시간을 선택해주세요.'},{status:400}) }
      const { error: sErr } = await supabase.rpc('approve_online_single_change',{p_request:id,p_note:admin_note||null,p_by:processed_by||'관리자',p_confirmed_time:confirmedTime})
      if (sErr?.message.includes('PACKAGE_DESTINATION_REQUIRED')) return NextResponse.json({error:'이동할 연수 전·후 일정이 없습니다. 학생 상세에서 해당 기간의 요일·시간을 먼저 설정해주세요.'},{status:409})
      if (sErr?.message.includes('PACKAGE_STAY_DATE')) return NextResponse.json({error:'연수 체류기간에는 화상영어를 배정할 수 없습니다. 연수 전 또는 후 날짜로 요청해주세요.'},{status:409})
      if (sErr) return NextResponse.json({ error: sErr.message.includes('SESSION_MISSING_OR_PROCESSED') ? '대상 수업이 변경되거나 없어 승인하지 않았습니다. 출석부를 확인해주세요.' : sErr.message.includes('TUTOR_CONFLICT') ? '선생님의 다른 수업과 시간이 겹칩니다.' : '변경 일정 저장에 실패하여 승인하지 않았습니다. 새로고침 후 확인해주세요.' }, { status: 409 })
      try {
        const stuName = enroll.student_name_en || enroll.student_name
        const msg = `Class moved — ${stuName}: → ${cr.req_date || '(same date)'}${confirmedTime ? ` ${confirmedTime} KST` : ''}`
        await supabase.from('online_notifications').insert({ tutor_id: enroll.tutor_id || null, type: 'schedule_change', message: msg })
        await sendTelegramTeachers(`📢 <b>Online Class — single session moved</b>\n${escapeHtml(msg)}`)
      } catch { /* best-effort */ }
      return NextResponse.json({ ok: true, status: 'approved', type: 'single' })
    }

    const newDays: string[] = cr.req_days_of_week?.length ? cr.req_days_of_week : enroll.days_of_week
    const newTimeKr: string | null = cr.req_time_kr || enroll.class_time_kr
    const newTimePh = cr.req_time_kr ? phOf(cr.req_time_kr) : enroll.class_time_ph
    const effective: string = cr.effective_from

    // 1) 적용일 이후 '예정' 세션 조회
    const { data: futureSes, error: fsErr } = await supabase
      .from('online_sessions')
      .select('id, session_number, scheduled_date, scheduled_time_kr, schedule_change')
      .eq('enrollment_id', enroll.id)
      .eq('status', 'scheduled')
      .eq('schedule_locked', false)
      .gte('scheduled_date', effective)
      .order('scheduled_date')
    if (fsErr) return NextResponse.json({ error: fsErr.message }, { status: 500 })

    let regenerated = 0
    let newEndDate: string | null = null
    if (futureSes && futureSes.length > 0) {
      const numbers = futureSes.map(s => s.session_number).sort((a, b) => a - b)
      // 휴일·방학·체류기간 제외 반영 (재방문 대응)
      const { data: _hol } = await supabase.from('holidays').select('date').eq('is_deployed', true)
      const _hs = new Set<string>((_hol || []).map((h: { date: string }) => h.date))
      const {data: locked,error: lockedError}=await supabase.from('online_sessions').select('scheduled_date').eq('enrollment_id',enroll.id).eq('schedule_locked',true)
      if(lockedError)return NextResponse.json({error:'승인된 변경 일정을 확인하지 못했습니다.'},{status:503})
      for(const session of locked||[])_hs.add(session.scheduled_date)
      const _today = new Date(Date.now() + 8 * 3600 * 1000).toISOString().slice(0, 10)
      const { data: _bks } = await supabase.from('bookings').select('checkin_date, checkout_date, students, portal_user_id, status').gte('checkout_date', _today).neq('status', '취소')
      const _stays: { from: string; to: string }[] = []
      for (const b of (_bks || [])) {
        if (!b.checkin_date || !b.checkout_date) continue
        let arr: unknown = b.students
        if (typeof arr === 'string') { try { arr = JSON.parse(arr) } catch { arr = [] } }
        const nameMatch = Array.isArray(arr) && arr.some((st: any) => ((st.korName || st.name_kr || st.name || '').trim() === (enroll.student_name || '').trim()))
        if (nameMatch || (enroll.customer_user_id && b.portal_user_id === enroll.customer_user_id)) _stays.push({ from: b.checkin_date, to: b.checkout_date })
      }
      const newDates = buildOnlineSessionDates(effective, newDays, futureSes.length, _hs, _stays).dates
      newEndDate = [...newDates, ...(locked || []).map(s => s.scheduled_date)].sort().at(-1) || null
      if (newDates.length < futureSes.length) {
        return NextResponse.json({ error: '새 요일로 날짜 생성에 실패했습니다. 요일을 확인해주세요.' }, { status: 400 })
      }
      // 기존 예정 세션 삭제 후 재생성 (출석/취소 이력은 그대로 보존)
      const { error: delErr } = await supabase.from('online_sessions').delete()
        .in('id', futureSes.map(s => s.id))
      if (delErr) return NextResponse.json({ error: delErr.message }, { status: 500 })

      const dayTimes = (enroll.day_times || null) as Record<string, string> | null
      const rows = newDates.map((date, i) => {
        const dayKr = DAY_KR_BY_JS[new Date(date + 'T00:00:00').getDay()]
        const ovr = cr.req_time_kr ? null : (dayTimes ? dayTimes[dayKr] : null) // 새 단일 시간 요청이면 요일별 시간은 무시
        const tKr = ovr || newTimeKr
        return {
          enrollment_id: enroll.id,
          tutor_id: enroll.tutor_id || null,
          session_number: numbers[i],
          schedule_change: scheduleChangeForEdit(futureSes.find(s => s.session_number === numbers[i]), date, tKr, cr.request_source || 'unknown', cr.id),
          scheduled_date: date,
          scheduled_time_kr: tKr,
          scheduled_time_ph: ovr ? phOf(ovr) : newTimePh,
          status: 'scheduled',
        }
      })
      const { error: insErr } = await supabase.from('online_sessions').insert(rows)
      if (insErr) return NextResponse.json({ error: insErr.message }, { status: 500 })
      regenerated = rows.length
    }

    // 2) enrollment 갱신
    const enrollPatch: Record<string, unknown> = {}
    if (cr.req_days_of_week?.length) enrollPatch.days_of_week = newDays
    if (cr.req_time_kr) { enrollPatch.class_time_kr = cr.req_time_kr; enrollPatch.class_time_ph = phOf(cr.req_time_kr); enrollPatch.day_times = null }
    if (newEndDate) enrollPatch.end_date = newEndDate
    if (Object.keys(enrollPatch).length > 0) {
      const { error: upErr } = await supabase.from('online_enrollments').update(enrollPatch).eq('id', enroll.id)
      if (upErr) return NextResponse.json({ error: upErr.message }, { status: 500 })
    }

    // 3) 요청 상태 갱신
    await supabase.from('online_change_requests')
      .update({ status: 'approved', admin_status: 'approved', admin_note: admin_note || null, processed_by: processed_by || '관리자', processed_at: new Date().toISOString() })
      .eq('id', id)

    // 4) 튜터 알림 적재 + 티쳐 텔레그램 (영문) — 실패해도 승인은 유지
    try {
      const dayEn: Record<string, string> = { '월': 'Mon', '화': 'Tue', '수': 'Wed', '목': 'Thu', '금': 'Fri', '토': 'Sat' }
      const stuName = enroll.student_name_en || enroll.student_name
      const tutorName = enroll.tutor?.name_display || 'Unassigned'
      const msg = `Schedule update — ${stuName}: ${newDays.map((d: string) => dayEn[d] || d).join('/')}${newTimeKr ? ` ${newTimeKr} KST` : ''}, from ${effective}. (${regenerated} sessions updated)`
      await supabase.from('online_notifications').insert({ tutor_id: enroll.tutor_id || null, type: 'schedule_change', message: msg })
      await sendTelegramTeachers(`📢 <b>Online Class Schedule Update</b>\n👩‍🏫 ${escapeHtml(tutorName)}\n${escapeHtml(msg)}`)
    } catch { /* best-effort */ }

    return NextResponse.json({ ok: true, status: 'approved', regenerated })
  } catch (e: unknown) {
    return NextResponse.json({ error: e instanceof Error ? e.message : 'unknown' }, { status: 500 })
  }
}

export async function POST(req: Request) {
  if (!await isPortalAdmin(req)) return NextResponse.json({error:'직원 로그인이 필요합니다.'},{status:401})
  const body = await req.json().catch(()=>null)
  const date = body?.req_date, time = body?.req_time_kr
  if (!body?.session_id || !/^\d{4}-\d{2}-\d{2}$/.test(date || '') || !/^([01]\d|2[0-3]):[0-5]\d$/.test(time || ''))
    return NextResponse.json({error:'변경할 날짜와 한국 시간을 확인해주세요.'},{status:400})
  const {data:s,error}=await supabase.from('online_sessions').select('enrollment_id,scheduled_date,scheduled_time_kr,status,tutor_id,enrollment:online_enrollments(customer_user_id,class_time_kr,tutor_id)').eq('id',body.session_id).maybeSingle()
  if(error||!s||s.status!=='scheduled') return NextResponse.json({error:'예정된 회차만 변경 요청할 수 있어요.'},{status:409})
  const enrollment=Array.isArray(s.enrollment)?s.enrollment[0]:s.enrollment
  const originalTime=(s.scheduled_time_kr||enrollment?.class_time_kr||'').slice(0,5)
  if(date===s.scheduled_date && time===originalTime) return NextResponse.json({error:'기존 일정과 같습니다.'},{status:400})
  const {data:pending,error:lookupError}=await supabase.from('online_change_requests').select('id').eq('enrollment_id',s.enrollment_id).eq('status','pending').or('req_type.eq.full,session_id.eq.'+body.session_id).limit(1)
  if(lookupError||pending?.length) return NextResponse.json({error:lookupError?'요청 상태를 확인하지 못했어요.':'이미 검토 중인 요청이 있어요. 변경요청 목록을 확인해 주세요.'},{status:409})
  const {error:saveError}=await supabase.from('online_change_requests').insert({request_source:'staff',req_type:'single',session_id:body.session_id,enrollment_id:s.enrollment_id,customer_user_id:enrollment?.customer_user_id||null,tutor_id:s.tutor_id||enrollment?.tutor_id||null,original_date:s.scheduled_date,original_time_kr:originalTime||null,req_date:date,req_time_kr:time,effective_from:date,status:'pending',teacher_status:'pending',admin_status:'pending',memo:'직원 출석부에서 요청'})
  if(saveError)return NextResponse.json({error:'변경 요청을 저장하지 못했어요.'},{status:409})
  return NextResponse.json({ok:true})
}
