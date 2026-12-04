import { createClient } from '@supabase/supabase-js'
import { NextResponse } from 'next/server'
import { isPortalAdmin, portalUser } from '@/lib/portalAuth'
import { onlineStartWarning } from '@/lib/onlineClassSchedule'

const supabase = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.SUPABASE_SERVICE_ROLE_KEY!
)

// 엄마 포털: 변경 요청 생성 + 본인 요청 조회
export async function GET(req: Request) {
  const { searchParams } = new URL(req.url)
  const customerUserId = searchParams.get('customer_user_id')
  const enrollmentId = searchParams.get('enrollment_id')
  const admin = await isPortalAdmin(req)
  const user = admin ? null : await portalUser(req)
  if (!admin && !user) return NextResponse.json({ error: '앱 로그인이 필요합니다.' }, { status: 401 })
  if (!admin && customerUserId && customerUserId !== user!.id) return NextResponse.json({ error: '본인 요청만 확인할 수 있습니다.' }, { status: 403 })
  if (!customerUserId && !enrollmentId) return NextResponse.json({ requests: [] })

  let q = supabase.from('online_change_requests').select('*').order('created_at', { ascending: false })
  if (!admin) q = q.eq('customer_user_id', user!.id)
  if (customerUserId) q = q.eq('customer_user_id', customerUserId)
  if (enrollmentId) q = q.eq('enrollment_id', enrollmentId)
  const { data, error } = await q
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  return NextResponse.json({ requests: data ?? [] })
}

export async function POST(req: Request) {
  try {
    const body = await req.json()
    const { enrollment_id, customer_user_id, req_days_of_week, req_time_kr, effective_from, memo, req_type, session_id, req_date } = body
    const user = await portalUser(req)
    if (!user) return NextResponse.json({ error: '앱 로그인이 필요합니다.' }, { status: 401 })
    if (customer_user_id !== user.id) return NextResponse.json({ error: '본인 수업만 변경할 수 있습니다.' }, { status: 403 })
    const kind = req_type === 'single' ? 'single' : 'full'
    const requestedDate = kind === 'single' ? req_date : effective_from
    if (requestedDate) {
      const {data,error}=await supabase.from('holidays').select('date').eq('is_deployed',true).eq('date',requestedDate).limit(1)
      if(error)return NextResponse.json({error:'휴일 일정을 확인할 수 없습니다.'},{status:503})
      const warning=onlineStartWarning(requestedDate,new Set((data||[]).map(h=>h.date)))
      if(warning)return NextResponse.json({error:warning},{status:400})
    }
    if (!enrollment_id) return NextResponse.json({ error: 'enrollment_id required' }, { status: 400 })
    if (!customer_user_id) return NextResponse.json({ error: 'customer_user_id required' }, { status: 400 })
    if (kind === 'single') {
      if (!session_id) return NextResponse.json({ error: '변경할 수업을 선택해주세요.' }, { status: 400 })
      if (!req_date && !req_time_kr) return NextResponse.json({ error: '새 날짜 또는 시간을 입력해주세요.' }, { status: 400 })
    } else {
      if (!effective_from) return NextResponse.json({ error: '적용 시작일을 선택해주세요.' }, { status: 400 })
      if (!(req_days_of_week?.length) && !req_time_kr) return NextResponse.json({ error: '변경할 요일 또는 시간을 입력해주세요.' }, { status: 400 })
    }

    // 본인 확인
    const { data: enroll } = await supabase
      .from('online_enrollments')
      .select('id, customer_user_id, student_name, tutor_id, package_plan')
      .eq('id', enrollment_id)
      .single()
    if (!enroll) return NextResponse.json({ error: 'enrollment not found' }, { status: 404 })
    if (enroll.customer_user_id !== customer_user_id) {
      return NextResponse.json({ error: '본인 수강 정보만 변경 요청할 수 있습니다.' }, { status: 403 })
    }
    if(enroll.package_plan&&kind==='full')return NextResponse.json({error:'전·후에 나눈 전체 일정 변경은 담당자에게 요청해주세요. 1회 수업 변경은 출석부에서 신청할 수 있습니다.'},{status:409})

    // 4일 전 규칙 — 변경 대상일(1회차는 그 수업의 원래 날짜) 기준
    const today = new Date(); today.setHours(0, 0, 0, 0)
    let refDateStr = effective_from
    if (kind === 'single') {
      const { data: ses } = await supabase.from('online_sessions').select('scheduled_date').eq('id', session_id).eq('enrollment_id', enrollment_id).single()
      if (!ses) return NextResponse.json({ error: '해당 수강권의 수업을 선택해주세요.' }, { status: 400 })
      refDateStr = ses?.scheduled_date || req_date || effective_from
    }
    const eff = new Date((refDateStr || '') + 'T00:00:00')
    const daysBefore = Math.round((eff.getTime() - today.getTime()) / 86400000)
    if (daysBefore < 4) {
      return NextResponse.json({ error: '변경은 수업 4일 전까지만 신청 가능합니다. 급한 변경은 카카오톡으로 문의해주세요.' }, { status: 400 })
    }

    // 중복 pending 방지
    const { data: dup } = await supabase
      .from('online_change_requests')
      .select('id')
      .eq('enrollment_id', enrollment_id)
      .eq('status', 'pending')
      .limit(1)
    if (dup && dup.length > 0) {
      return NextResponse.json({ error: '이미 검토 중인 변경 요청이 있습니다. 처리 후 다시 신청해주세요.' }, { status: 400 })
    }

    const { data, error } = await supabase
      .from('online_change_requests')
      .insert({
        enrollment_id, customer_user_id,
        request_source: 'parent',
        req_type: kind,
        session_id: kind === 'single' ? session_id : null,
        req_date: kind === 'single' ? (req_date || null) : null,
        req_days_of_week: kind === 'full' && req_days_of_week?.length ? req_days_of_week : null,
        req_time_kr: req_time_kr || null,
        effective_from: kind === 'full' ? effective_from : (req_date || refDateStr || null),
        memo: memo || null,
        tutor_id: enroll.tutor_id || null,
        status: 'pending', teacher_status: 'pending', admin_status: 'pending',
      })
      .select()
      .single()
    if (error) return NextResponse.json({ error: error.message }, { status: 500 })
    return NextResponse.json({ ok: true, request: data })
  } catch (e: unknown) {
    return NextResponse.json({ error: e instanceof Error ? e.message : 'unknown' }, { status: 500 })
  }
}
