export type ZoneId = 'Zone 1' | 'Zone 2' | 'Zone 3';

export type PaymentMode = 'full' | 'split';

export type PaymentStatus = 'ชำระครบแล้ว' | 'แบ่งชำระ';

export interface ZoneRule {
  id: ZoneId;
  label: string;
  subtitle: string;
  capacityLabel: string;
  description: string;
  accentColor: string;
}

export interface SlipItem {
  id: string;
  amount: number;
  uploadedAt: string;
  fileName: string;
  previewDataUrl?: string;
  driveUrl?: string;
  note?: string;
}

export interface BookingRecord {
  id: string;
  bookingCode: string;
  createdAt: string;
  customerName: string;
  phoneNumber: string;
  guestCount: number;
  ticketCount: number;
  pricePerTicket: number;
  zone: ZoneId;
  bookingDate: string; // YYYY-MM-DD
  bookingTime: string; // HH:mm
  totalAmount: number;
  paidAmount: number;
  remainingAmount: number;
  paymentMode: PaymentMode;
  paymentStatus: PaymentStatus;
  slips: SlipItem[];
  primarySlipUrl: string;
  sheetRowIndex?: number; // 1-indexed row number in Google Sheet
  calendarEventId?: string;
  calendarEventLink?: string;
  syncedToSheet: boolean;
  syncedToCalendar: boolean;
}

export interface SheetConnection {
  spreadsheetId: string;
  spreadsheetTitle: string;
  spreadsheetUrl: string;
  bookingsSheetName: string;
  bookingsSheetId: number;
  availableTabs: { sheetId: number; title: string }[];
}

export interface CalendarEventItem {
  id: string;
  summary: string;
  description?: string;
  start: string;
  end: string;
  htmlLink?: string;
}
