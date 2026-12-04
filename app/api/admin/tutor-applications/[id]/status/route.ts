import {tutorWinterRequestError} from '@/lib/tutorWeekdayPolicy';
import {hasTutorSaturdayDays,hasTutorSaturdayRequest,TUTOR_SATURDAY_MESSAGE} from '@/lib/tutorWeekdayPolicy';
import { createClient } from '@supabase/supabase-js'
import { NextResponse } from 'next/server'

const supabase = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.SUPABASE_SERVICE_ROLE_KEY!
)

export async function PATCH(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  if (!id) return NextResponse.json({ error: 'id required' }, { status: 400 })

  let body: { status?: string } = {}
  try { body = await req.json() } catch {}
  const status = body.status
  if (!status) return NextResponse.json({ error: 'status required' }, { status: 400 })

  if(status==='confirmed') {
    const current=await supabase.from('tutor_requests').select('*').eq('id',id).maybeSingle();
    if(current.error)return NextResponse.json({error:'신청 정보를 확인하지 못했습니다.'},{status:503});
    const winterError=current.data?tutorWinterRequestError(current.data):null;if(winterError)return NextResponse.json({error:winterError},{status:400});
    if(current.data&&hasTutorSaturdayRequest(current.data))return NextResponse.json({error:TUTOR_SATURDAY_MESSAGE},{status:400});
  }
  const { error } = await supabase
    .from('tutor_requests')
    .update({ status })
    .eq('id', id)

  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  return NextResponse.json({ success: true })
}
