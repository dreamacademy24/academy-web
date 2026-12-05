// Route presentation is separate from the stable application destination.
export const ILCORSO_APPLICATION_NAME = '일콜소 (Il Corso)';
export const ILCORSO_PRESENTATION = {
  displayName: 'SM씨사이드몰·일콜소',
  route: '16:00 제이파크 로비 출발 → 16:10 드림하우스 탑승 → SM씨사이드몰 → 일콜소 도착 → 도착 후 2시간 30분 뒤 출발 → 드림센터 복귀',
};

export const ANJO_SATURDAY_PRESENTATION = {
  displayName: 'SM씨사이드몰 & 안조월드',
  route: '13:00 드림센터 출발 → SM씨사이드몰 도착 → 안조월드 도착 → 20:00 안조월드 출발 → 드림센터 도착',
};

export function readFixedShuttleBoarding(tourName: string, displayName?: string, route?: string) {
  if (tourName !== '리조트 드랍 셔틀' && displayName !== ANJO_SATURDAY_PRESENTATION.displayName) return null;
  const firstStop = route?.split('→', 1)[0].trim();
  const departure = firstStop?.match(/^((?:[01]\d|2[0-3]):[0-5]\d)\s+(드림하우스|드림센터)\s+출발$/);
  return departure ? { time: departure[1], place: departure[2] } : null;
}

export function readIlCorsoBoardings(tourName: string, route?: string) {
  if (tourName !== ILCORSO_APPLICATION_NAME || !route) return null;
  const [first, second] = route.split(/\s*→\s*/);
  const jaypark = first.match(/^((?:[01]\d|2[0-3]):[0-5]\d) 제이파크 로비 출발$/)?.[1];
  const dreamhouse = second?.match(/^((?:[01]\d|2[0-3]):[0-5]\d) 드림하우스 탑승$/)?.[1];
  return jaypark && dreamhouse ? {
    jaypark: { place: '제이파크 로비', time: jaypark },
    dreamhouse: { place: '드림하우스', time: dreamhouse },
  } : null;
}

export function defaultHmartRoute(date: string) {
  const dow = new Date(date + 'T00:00:00Z').getUTCDay();
  if (date < '2026-11-30' || ![1, 3, 5].includes(dow)) return null;
  const final = date >= '2026-12-01';
  const firstPattern = Math.ceil(Number(date.slice(8, 10)) / 7) % 2 === 1;
  return { displayName: final ? (dow === 3 ? '뉴타운B' : '뉴타운A') : '뉴타운', time: '09:30am', return: '드림센터',
    route: dow === 3
      ? (final
        ? '09:30 드림센터 출발 → 09:50 뉴타운 버스정류장 도착 → 10:00 H마트 도착 → 11:00 H마트 출발 → 11:10 NUU카페 도착 → 드림센터 복귀'
        : '09:30 드림센터 출발 → 09:50 H마트 도착 → 11:00 H마트 출발 → 11:10 NUU카페 도착 → 드림센터 복귀')
      : '09:30 드림센터 출발 → 09:50 뉴타운 버스정류장 도착 → 10:00 H마트 도착 → 11:00 H마트 출발 → 드림센터 복귀' };
}
export function routeDescription(date: string) {
  const route = defaultHmartRoute(date);
  return route ? `출발 ${route.time} · 복귀 ${route.return}\n노선명: ${route.displayName}\n노선: ${route.route}` : '10:00am';
}
export function readRouteDescription(description: string) {
  const lines = description.split(/\r?\n/);
  const bodyLines = lines.filter(s => !s.startsWith('노선명:') && !s.startsWith('노선:'));
  return { timing: bodyLines[0] || '', body: bodyLines.join('\n'), displayName: lines.find(s => s.startsWith('노선명:'))?.slice(4).trim(),
    route: lines.find(s => s.startsWith('노선:'))?.slice(3).trim() };
}

export function writeRouteDescription(timing: string, displayName?: string, route?: string) {
  return [timing.trim(), displayName?.trim() && `노선명: ${displayName.trim()}`, route?.trim() && `노선: ${route.trim()}`].filter(Boolean).join('\n');
}
