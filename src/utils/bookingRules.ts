import { PaymentMode, PaymentStatus, ZoneId, ZoneRule } from '../types/booking';

export const TICKET_PRICE_THB = 300;
export const DEFAULT_SPREADSHEET_ID = '1N3b5zytxQuiRv3jGYiQYgAcjw2cCIQlh7n33Y_oAfJI';
export const DEFAULT_SPREADSHEET_URL = `https://docs.google.com/spreadsheets/d/${DEFAULT_SPREADSHEET_ID}/edit`;

export const ZONE_RULES: Record<ZoneId, ZoneRule> = {
  'Zone 1': {
    id: 'Zone 1',
    label: 'Zone 1 · Solo Lounge',
    subtitle: 'สำหรับผู้เข้าใช้บริการ 1 คน',
    capacityLabel: '1 คน (1 ตั๋ว)',
    description: 'โซนที่นั่งสำหรับ 1 ท่าน รองรับ 1 ท่านต่อ 1 ตั๋ว',
    accentColor: 'text-sky-700',
  },
  'Zone 2': {
    id: 'Zone 2',
    label: 'Zone 2 · Duo & Trio',
    subtitle: 'สำหรับผู้เข้าใช้บริการ 2–3 คน',
    capacityLabel: '2–3 คน (2–3 ตั๋ว)',
    description: 'โซนสำหรับคู่หรือกลุ่มเล็ก 2 ถึง 3 ท่าน (ไม่จำกัดจำนวนโต๊ะ)',
    accentColor: 'text-emerald-700',
  },
  'Zone 3': {
    id: 'Zone 3',
    label: 'Zone 3 · Group & VIP',
    subtitle: 'สำหรับผู้เข้าใช้บริการ 4 คนขึ้นไป',
    capacityLabel: '≥ 4 คน (4 ตั๋วขึ้นไป)',
    description: 'โซนกลุ่มใหญ่สำหรับ 4 ท่านขึ้นไป พื้นที่กว้างขวางรองรับปาร์ตี้',
    accentColor: 'text-amber-700',
  },
};

export const TIME_SLOTS = ['17:00', '18:00', '19:00', '20:00', '21:00', '22:00'];

/**
 * Automatic Zone assignment:
 * - 1 guest => Zone 1
 * - 2–3 guests => Zone 2
 * - >= 4 guests => Zone 3
 */
export function getZoneForGuests(guestCount: number): ZoneId {
  if (guestCount <= 1) return 'Zone 1';
  if (guestCount <= 3) return 'Zone 2';
  return 'Zone 3';
}

export function calculateBookingPricing(
  guestCount: number,
  paymentMode: PaymentMode,
  customSplitAmount?: number
): {
  ticketCount: number;
  totalAmount: number;
  paidAmount: number;
  remainingAmount: number;
  paymentStatus: PaymentStatus;
} {
  const safeGuests = Math.max(1, Math.floor(guestCount || 1));
  const ticketCount = safeGuests; // 1 คน = 1 ตั๋ว
  const totalAmount = ticketCount * TICKET_PRICE_THB;

  if (paymentMode === 'full') {
    return {
      ticketCount,
      totalAmount,
      paidAmount: totalAmount,
      remainingAmount: 0,
      paymentStatus: 'ชำระครบแล้ว',
    };
  }

  // Split payment: default 50% rounded to nearest 50, or user-provided amount clamped [1, totalAmount]
  const defaultDeposit = Math.max(100, Math.round((totalAmount * 0.5) / 50) * 50);
  const rawPaid = customSplitAmount !== undefined ? customSplitAmount : defaultDeposit;
  const paidAmount = Math.min(totalAmount, Math.max(1, Math.round(rawPaid)));
  const remainingAmount = Math.max(0, totalAmount - paidAmount);
  const paymentStatus: PaymentStatus = remainingAmount === 0 ? 'ชำระครบแล้ว' : 'แบ่งชำระ';

  return {
    ticketCount,
    totalAmount,
    paidAmount,
    remainingAmount,
    paymentStatus,
  };
}

export function generateBookingCode(zone: ZoneId, bookingDate: string): string {
  const zoneShort = zone === 'Zone 1' ? 'Z1' : zone === 'Zone 2' ? 'Z2' : 'Z3';
  const compactDate = bookingDate ? bookingDate.replaceAll('-', '').slice(2) : '261203';
  const rand = Math.floor(1000 + Math.random() * 9000);
  return `BK-${zoneShort}-${compactDate}-${rand}`;
}

export function formatTHB(amount: number): string {
  return new Intl.NumberFormat('th-TH', {
    minimumFractionDigits: 0,
    maximumFractionDigits: 0,
  }).format(amount);
}

export function formatDateThai(dateStr: string): string {
  if (!dateStr) return '-';
  const parts = dateStr.split('-');
  if (parts.length !== 3) return dateStr;
  const date = new Date(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2]));
  if (Number.isNaN(date.getTime())) return dateStr;
  return new Intl.DateTimeFormat('th-TH', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  }).format(date);
}

export function getTodayIsoDate(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function extractSpreadsheetIdFromInput(input: string): string {
  const trimmed = input.trim();
  const urlMatch = trimmed.match(/\/spreadsheets\/d\/([a-zA-Z0-9-_]+)/);
  if (urlMatch && urlMatch[1]) {
    return urlMatch[1];
  }
  return trimmed;
}
