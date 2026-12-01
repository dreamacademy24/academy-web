export type IntakeStudent = { key: string; academyStart: string; korName: string; engName: string };
export function intakeRows(students: IntakeStudent[], date: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return [];
  const seen = new Set<string>();
  return students.filter(s => s.academyStart.slice(0,10) === date && !seen.has(s.key) && !!seen.add(s.key))
    .sort((a,b) => a.korName.localeCompare(b.korName,'ko') || a.engName.localeCompare(b.engName))
    .map(s => ({ 입학일:date, 한글이름:s.korName || '', 영어이름:s.engName || '' }));
}
export function upcomingMonday(now = new Date()) {
  const today = new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Manila'}).format(now);
  const d = new Date(today + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() + (8 - d.getUTCDay()) % 7);
  return d.toISOString().slice(0,10);
}
