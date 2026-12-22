export const states = {
  NEW: 'جديدة',
  REVIEW: 'قيد المراجعة',
  ASSIGNED: 'تم التعيين',
  WORKING: 'قيد المعالجة',
  VISIT: 'زيارة مجدولة',
  CUSTOMER: 'بانتظار العميل',
  PARTS: 'بانتظار قطع الغيار',
  RESOLVED: 'تم الحل',
  CLOSED: 'مغلقة',
  CANCELLED: 'ملغاة',
  REOPENED: 'إعادة فتح',
};
export const priorities = { LOW: 'منخفضة', MEDIUM: 'متوسطة', HIGH: 'عالية', CRITICAL: 'حرجة' };
export const types = {
  CAMERA: 'كاميرا مراقبة',
  SWITCH: 'سويج',
  ROUTER: 'راوتر',
  ACCESS_POINT: 'نقطة وصول',
  NVR: 'مسجل NVR',
  IP_PHONE: 'هاتف IP',
  IP_PBX: 'بدالة',
  SERVER: 'سيرفر',
  PRINTER: 'طابعة',
  FIREWALL: 'جدار ناري',
  FINGERPRINT: 'جهاز بصمة',
  FIRE_ALARM: 'لوحة إنذار حريق',
  UPS: 'منفذ',
  OTHER: 'أخرى',
};
export const finished = ['CLOSED', 'CANCELLED', 'RESOLVED'];
export function isLate(ticket, now = Date.now()) {
  return !finished.includes(ticket.status) && new Date(ticket.dueAt).getTime() <= now;
}
