export type ScheduleChange = {
  source: 'staff' | 'parent' | 'unknown';
  fromDate: string | null; toDate: string;
  fromTime: string | null; toTime: string | null;
  changedAt: string; requestId?: string; kind?: 'added' | 'changed';
};

type Slot = { scheduled_date: string; scheduled_time_kr: string | null; schedule_change?: ScheduleChange | null };
export function scheduleChangeForEdit(old: Slot | undefined, date: string, time: string | null, source: ScheduleChange['source'], requestId?: string): ScheduleChange | null {
  if (!old) return null; // Initial scheduling is not a reschedule.
  if (old.scheduled_date === date && (old.scheduled_time_kr || '').slice(0, 5) === (time || '').slice(0, 5)) return old.schedule_change || null;
  return { source, fromDate: old.scheduled_date, toDate: date, fromTime: old.scheduled_time_kr?.slice(0, 5) || null, toTime: time?.slice(0, 5) || null, changedAt: new Date().toISOString(), ...(requestId ? { requestId } : {}), kind: 'changed' };
}

export function visibleScheduleChange(session: Slot & { status: string }, now = new Date()): ScheduleChange | null {
  const change = session.schedule_change;
  const koreaNow = new Date(now.getTime() + 9 * 3600000).toISOString();
  if (session.status !== 'scheduled' || session.scheduled_date < koreaNow.slice(0, 10)) return null;
  if (session.scheduled_date === koreaNow.slice(0, 10) && /^\d{2}:\d{2}/.test(session.scheduled_time_kr || '') && session.scheduled_time_kr!.slice(0, 5) < koreaNow.slice(11, 16)) return null;
  if (!change || change.toDate !== session.scheduled_date || (change.toTime || '').slice(0, 5) !== (session.scheduled_time_kr || '').slice(0, 5)) return null;
  return change;
}

export function scheduleChangeLabel(change: ScheduleChange, language: 'ko' | 'en' = 'ko'): string {
  if (change.kind === 'added') return language === 'ko' ? '추가 수업' : 'Added class';
  const crossYear = change.fromDate?.slice(0, 4) !== change.toDate.slice(0, 4);
  const day = (d: string) => crossYear ? d.replaceAll('-', '/') : `${Number(d.slice(5, 7))}/${Number(d.slice(8, 10))}`;
  const dates = change.fromDate && change.fromDate !== change.toDate ? `${day(change.fromDate)} → ${day(change.toDate)}` : '';
  const times = change.fromTime && change.toTime && change.fromTime !== change.toTime ? `${change.fromTime} → ${change.toTime}` : '';
  return [dates, times].filter(Boolean).join(' · ') || (language === 'ko' ? '일정 변경' : 'Rescheduled');
}
