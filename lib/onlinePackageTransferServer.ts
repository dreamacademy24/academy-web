import type { portalDb } from './portalAuth';
import type { OnlinePackageTransfer } from './onlinePackagePlan';

export async function loadOnlinePackageTransfers(db: ReturnType<typeof portalDb>, bookingIds: string[]): Promise<OnlinePackageTransfer[]> {
  if (!bookingIds.length) return [];
  const { data, error } = await db.from('online_package_transfers')
    .select('booking_id,from_student_key,to_student_key,sessions')
    .in('booking_id', bookingIds)
    .order('booking_id');
  if (error) throw new Error('연수별 회차 양도 내역을 확인하지 못했습니다.');
  return data || [];
}
