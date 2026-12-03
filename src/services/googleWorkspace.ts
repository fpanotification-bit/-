import {
  BookingRecord,
  CalendarEventItem,
  PaymentMode,
  PaymentStatus,
  SheetConnection,
  ZoneId,
} from '../types/booking';
import { TICKET_PRICE_THB } from '../utils/bookingRules';

const BOOKINGS_HEADERS = [
  'เลขที่การจอง',
  'เวลาทำรายการ',
  'ชื่อผู้จอง',
  'เบอร์โทรศัพท์',
  'จำนวนคน (ตั๋ว)',
  'Zone ที่จอง',
  'วันที่จอง',
  'เวลาจอง',
  'ยอดรวม (บาท)',
  'ชำระแล้ว (บาท)',
  'คงเหลือ (บาท)',
  'สถานะการชำระเงิน',
  'ลิงก์สลิป',
  'Calendar Event ID',
];

function escapeSheetName(name: string): string {
  return `'${name.replace(/'/g, "''")}'`;
}

async function googleFetch<T>(url: string, accessToken: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    ...init,
    headers: {
      Authorization: `Bearer ${accessToken}`,
      ...(init?.headers || {}),
    },
  });

  if (!res.ok) {
    let errorDetail = `HTTP ${res.status}`;
    try {
      const errBody = await res.json();
      errorDetail = errBody?.error?.message || errorDetail;
    } catch {
      // ignore json parse failure
    }
    if (res.status === 401) {
      throw new Error('เซสชันการเชื่อมต่อ Google หมดอายุ กรุณาเข้าสู่ระบบใหม่อีกครั้ง');
    }
    throw new Error(errorDetail);
  }

  if (res.status === 204) {
    return {} as T;
  }
  return (await res.json()) as T;
}

export async function uploadSlipToDrive(
  accessToken: string,
  dataUrl: string,
  fileName: string
): Promise<{ id: string; webViewLink: string }> {
  const matches = dataUrl.match(/^data:([^;]+);base64,(.+)$/);
  if (!matches) {
    throw new Error('รูปแบบไฟล์สลิปไม่ถูกต้อง');
  }
  const mimeType = matches[1];
  const base64Data = matches[2];
  const binaryString = atob(base64Data);
  const bytes = new Uint8Array(binaryString.length);
  for (let i = 0; i < binaryString.length; i++) {
    bytes[i] = binaryString.charCodeAt(i);
  }
  const fileBlob = new Blob([bytes], { type: mimeType });

  const metadata = {
    name: fileName,
    mimeType,
  };

  const form = new FormData();
  form.append('metadata', new Blob([JSON.stringify(metadata)], { type: 'application/json' }));
  form.append('file', fileBlob);

  const res = await fetch(
    'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,webViewLink,name',
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
      },
      body: form,
    }
  );

  if (!res.ok) {
    const errJson = await res.json().catch(() => ({}));
    throw new Error(errJson?.error?.message || 'อัปโหลดสลิปไปยัง Google Drive ไม่สำเร็จ');
  }

  const data = await res.json();
  return {
    id: data.id,
    webViewLink: data.webViewLink || `https://drive.google.com/file/d/${data.id}/view`,
  };
}

export async function getSpreadsheetMetadata(
  accessToken: string,
  spreadsheetId: string
): Promise<SheetConnection> {
  const data = await googleFetch<{
    spreadsheetId: string;
    spreadsheetUrl: string;
    properties: { title: string };
    sheets: Array<{ properties: { sheetId: number; title: string } }>;
  }>(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
      spreadsheetId
    )}?fields=spreadsheetId,spreadsheetUrl,properties.title,sheets.properties(sheetId,title)`,
    accessToken
  );

  const availableTabs = (data.sheets || []).map((s) => ({
    sheetId: s.properties.sheetId,
    title: s.properties.title,
  }));

  if (availableTabs.length === 0) {
    throw new Error('ไม่พบแผ่นงาน (Tab) ใน Google Sheet นี้');
  }

  const preferredTab =
    availableTabs.find((t) => t.title === 'รายการจอง') || availableTabs[0];

  return {
    spreadsheetId: data.spreadsheetId,
    spreadsheetTitle: data.properties.title,
    spreadsheetUrl: data.spreadsheetUrl,
    bookingsSheetName: preferredTab.title,
    bookingsSheetId: preferredTab.sheetId,
    availableTabs,
  };
}

export async function createBookingSpreadsheet(
  accessToken: string,
  title: string
): Promise<SheetConnection> {
  const created = await googleFetch<{
    spreadsheetId: string;
    spreadsheetUrl: string;
    properties: { title: string };
    sheets: Array<{ properties: { sheetId: number; title: string } }>;
  }>('https://sheets.googleapis.com/v4/spreadsheets', accessToken, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      properties: {
        title: title.trim() || 'สรุปการจองโต๊ะ TableZone',
        locale: 'th_TH',
        timeZone: 'Asia/Bangkok',
      },
      sheets: [
        {
          properties: {
            title: 'รายการจอง',
            gridProperties: { frozenRowCount: 1 },
          },
        },
        {
          properties: {
            title: 'สรุปผลตาม Zone',
            gridProperties: { frozenRowCount: 1 },
          },
        },
      ],
    }),
  });

  const bookingsTab = created.sheets[0].properties;
  const summaryTab = created.sheets[1].properties;

  await googleFetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${created.spreadsheetId}/values:batchUpdate`,
    accessToken,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        valueInputOption: 'USER_ENTERED',
        data: [
          {
            range: `${escapeSheetName(bookingsTab.title)}!A1:N1`,
            values: [BOOKINGS_HEADERS],
          },
          {
            range: `${escapeSheetName(summaryTab.title)}!A1:F5`,
            values: [
              ['Zone ที่จอง', 'จำนวนรายการจอง', 'จำนวนผู้เข้าใช้บริการ (ตั๋ว)', 'ยอดรวม (บาท)', 'ชำระแล้ว (บาท)', 'คงเหลือ (บาท)'],
              [
                'Zone 1',
                "=COUNTIF('รายการจอง'!F2:F,\"Zone 1\")",
                "=SUMIF('รายการจอง'!F2:F,\"Zone 1\",'รายการจอง'!E2:E)",
                "=SUMIF('รายการจอง'!F2:F,\"Zone 1\",'รายการจอง'!I2:I)",
                "=SUMIF('รายการจอง'!F2:F,\"Zone 1\",'รายการจอง'!J2:J)",
                "=SUMIF('รายการจอง'!F2:F,\"Zone 1\",'รายการจอง'!K2:K)",
              ],
              [
                'Zone 2',
                "=COUNTIF('รายการจอง'!F2:F,\"Zone 2\")",
                "=SUMIF('รายการจอง'!F2:F,\"Zone 2\",'รายการจอง'!E2:E)",
                "=SUMIF('รายการจอง'!F2:F,\"Zone 2\",'รายการจอง'!I2:I)",
                "=SUMIF('รายการจอง'!F2:F,\"Zone 2\",'รายการจอง'!J2:J)",
                "=SUMIF('รายการจอง'!F2:F,\"Zone 2\",'รายการจอง'!K2:K)",
              ],
              [
                'Zone 3',
                "=COUNTIF('รายการจอง'!F2:F,\"Zone 3\")",
                "=SUMIF('รายการจอง'!F2:F,\"Zone 3\",'รายการจอง'!E2:E)",
                "=SUMIF('รายการจอง'!F2:F,\"Zone 3\",'รายการจอง'!I2:I)",
                "=SUMIF('รายการจอง'!F2:F,\"Zone 3\",'รายการจอง'!J2:J)",
                "=SUMIF('รายการจอง'!F2:F,\"Zone 3\",'รายการจอง'!K2:K)",
              ],
              ['รวมทั้งหมด', '=SUM(B2:B4)', '=SUM(C2:C4)', '=SUM(D2:D4)', '=SUM(E2:E4)', '=SUM(F2:F4)'],
            ],
          },
        ],
      }),
    }
  );

  await googleFetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${created.spreadsheetId}:batchUpdate`,
    accessToken,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        requests: [
          {
            repeatCell: {
              range: { sheetId: bookingsTab.sheetId, startRowIndex: 0, endRowIndex: 1 },
              cell: {
                userEnteredFormat: {
                  backgroundColor: { red: 0.09, green: 0.09, blue: 0.11 },
                  textFormat: { bold: true, foregroundColor: { red: 1, green: 1, blue: 1 } },
                },
              },
              fields: 'userEnteredFormat(backgroundColor,textFormat)',
            },
          },
          {
            repeatCell: {
              range: { sheetId: summaryTab.sheetId, startRowIndex: 0, endRowIndex: 1 },
              cell: {
                userEnteredFormat: {
                  backgroundColor: { red: 0.02, green: 0.47, blue: 0.34 },
                  textFormat: { bold: true, foregroundColor: { red: 1, green: 1, blue: 1 } },
                },
              },
              fields: 'userEnteredFormat(backgroundColor,textFormat)',
            },
          },
        ],
      }),
    }
  );

  return {
    spreadsheetId: created.spreadsheetId,
    spreadsheetTitle: created.properties.title,
    spreadsheetUrl: created.spreadsheetUrl,
    bookingsSheetName: bookingsTab.title,
    bookingsSheetId: bookingsTab.sheetId,
    availableTabs: created.sheets.map((s) => ({
      sheetId: s.properties.sheetId,
      title: s.properties.title,
    })),
  };
}

export async function ensureBookingTabsInSpreadsheet(
  accessToken: string,
  spreadsheetId: string
): Promise<SheetConnection> {
  let meta = await getSpreadsheetMetadata(accessToken, spreadsheetId);
  const existingTitles = new Set(meta.availableTabs.map((t) => t.title));

  const addRequests: Array<{ addSheet: { properties: { title: string; gridProperties: { frozenRowCount: number } } } }> = [];
  if (!existingTitles.has('รายการจอง')) {
    addRequests.push({
      addSheet: {
        properties: { title: 'รายการจอง', gridProperties: { frozenRowCount: 1 } },
      },
    });
  }
  if (!existingTitles.has('สรุปผลตาม Zone')) {
    addRequests.push({
      addSheet: {
        properties: { title: 'สรุปผลตาม Zone', gridProperties: { frozenRowCount: 1 } },
      },
    });
  }

  if (addRequests.length > 0) {
    await googleFetch(
      `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}:batchUpdate`,
      accessToken,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ requests: addRequests }),
      }
    );
    meta = await getSpreadsheetMetadata(accessToken, spreadsheetId);
  }

  await ensureSheetHeaders(accessToken, spreadsheetId, 'รายการจอง');

  await googleFetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}/values:batchUpdate`,
    accessToken,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        valueInputOption: 'USER_ENTERED',
        data: [
          {
            range: `${escapeSheetName('สรุปผลตาม Zone')}!A1:F5`,
            values: [
              ['Zone ที่จอง', 'จำนวนรายการจอง', 'จำนวนผู้เข้าใช้บริการ (ตั๋ว)', 'ยอดรวม (บาท)', 'ชำระแล้ว (บาท)', 'คงเหลือ (บาท)'],
              [
                'Zone 1',
                "=COUNTIF('รายการจอง'!F2:F,\"Zone 1\")",
                "=SUMIF('รายการจอง'!F2:F,\"Zone 1\",'รายการจอง'!E2:E)",
                "=SUMIF('รายการจอง'!F2:F,\"Zone 1\",'รายการจอง'!I2:I)",
                "=SUMIF('รายการจอง'!F2:F,\"Zone 1\",'รายการจอง'!J2:J)",
                "=SUMIF('รายการจอง'!F2:F,\"Zone 1\",'รายการจอง'!K2:K)",
              ],
              [
                'Zone 2',
                "=COUNTIF('รายการจอง'!F2:F,\"Zone 2\")",
                "=SUMIF('รายการจอง'!F2:F,\"Zone 2\",'รายการจอง'!E2:E)",
                "=SUMIF('รายการจอง'!F2:F,\"Zone 2\",'รายการจอง'!I2:I)",
                "=SUMIF('รายการจอง'!F2:F,\"Zone 2\",'รายการจอง'!J2:J)",
                "=SUMIF('รายการจอง'!F2:F,\"Zone 2\",'รายการจอง'!K2:K)",
              ],
              [
                'Zone 3',
                "=COUNTIF('รายการจอง'!F2:F,\"Zone 3\")",
                "=SUMIF('รายการจอง'!F2:F,\"Zone 3\",'รายการจอง'!E2:E)",
                "=SUMIF('รายการจอง'!F2:F,\"Zone 3\",'รายการจอง'!I2:I)",
                "=SUMIF('รายการจอง'!F2:F,\"Zone 3\",'รายการจอง'!J2:J)",
                "=SUMIF('รายการจอง'!F2:F,\"Zone 3\",'รายการจอง'!K2:K)",
              ],
              ['รวมทั้งหมด', '=SUM(B2:B4)', '=SUM(C2:C4)', '=SUM(D2:D4)', '=SUM(E2:E4)', '=SUM(F2:F4)'],
            ],
          },
        ],
      }),
    }
  );

  const bookingsTab = meta.availableTabs.find((t) => t.title === 'รายการจอง') || meta.availableTabs[0];
  return {
    ...meta,
    bookingsSheetName: bookingsTab.title,
    bookingsSheetId: bookingsTab.sheetId,
  };
}

export async function ensureSheetHeaders(
  accessToken: string,
  spreadsheetId: string,
  sheetName: string
): Promise<void> {
  const range = encodeURIComponent(`${escapeSheetName(sheetName)}!A1:N1`);
  const existing = await googleFetch<{ values?: string[][] }>(
    `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values/${range}`,
    accessToken
  );

  if (!existing.values || existing.values.length === 0 || existing.values[0].length === 0) {
    await googleFetch(
      `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values/${range}?valueInputOption=USER_ENTERED`,
      accessToken,
      {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          values: [BOOKINGS_HEADERS],
        }),
      }
    );
  }
}

function bookingToRow(booking: BookingRecord): (string | number)[] {
  return [
    booking.bookingCode,
    booking.createdAt,
    booking.customerName,
    booking.phoneNumber,
    booking.guestCount,
    booking.zone,
    booking.bookingDate,
    booking.bookingTime,
    booking.totalAmount,
    booking.paidAmount,
    booking.remainingAmount,
    booking.paymentStatus,
    booking.primarySlipUrl || 'แนบสลิปแล้ว (ในแอป)',
    booking.calendarEventId || '',
  ];
}

function parseZone(val: string): ZoneId {
  if (val === 'Zone 1' || val === 'Zone 2' || val === 'Zone 3') return val;
  return 'Zone 2';
}

export async function fetchBookingsFromSheet(
  accessToken: string,
  spreadsheetId: string,
  sheetName: string
): Promise<BookingRecord[]> {
  const range = encodeURIComponent(`${escapeSheetName(sheetName)}!A2:N500`);
  const res = await googleFetch<{ values?: string[][] }>(
    `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values/${range}`,
    accessToken
  );

  const rows = res.values || [];
  const bookings: BookingRecord[] = [];

  rows.forEach((row, index) => {
    const bookingCode = row[0]?.trim();
    const customerName = row[2]?.trim();
    if (!bookingCode && !customerName) return;

    const guestCount = Math.max(1, Number(row[4]) || 1);
    const totalAmount = Number(row[8]) || guestCount * TICKET_PRICE_THB;
    const paidAmount = Number(row[9]) || 0;
    const remainingAmount =
      row[10] !== undefined && row[10] !== ''
        ? Math.max(0, Number(row[10]) || 0)
        : Math.max(0, totalAmount - paidAmount);
    const paymentStatus: PaymentStatus =
      row[11] === 'ชำระครบแล้ว' || remainingAmount === 0 ? 'ชำระครบแล้ว' : 'แบ่งชำระ';
    const paymentMode: PaymentMode = paymentStatus === 'ชำระครบแล้ว' ? 'full' : 'split';
    const slipUrl = row[12] || '';
    const calendarEventId = row[13] || '';

    bookings.push({
      id: bookingCode || `row-${index + 2}`,
      bookingCode: bookingCode || `ROW-${index + 2}`,
      createdAt: row[1] || '',
      customerName: customerName || '-',
      phoneNumber: row[3] || '-',
      guestCount,
      ticketCount: guestCount,
      pricePerTicket: TICKET_PRICE_THB,
      zone: parseZone(row[5] || ''),
      bookingDate: row[6] || '',
      bookingTime: row[7] || '19:00',
      totalAmount,
      paidAmount,
      remainingAmount,
      paymentMode,
      paymentStatus,
      slips: slipUrl
        ? [
            {
              id: `slip-sheet-${index + 2}`,
              amount: paidAmount,
              uploadedAt: row[1] || '',
              fileName: 'สลิปจาก Google Sheets',
              driveUrl: slipUrl.startsWith('http') ? slipUrl : undefined,
            },
          ]
        : [],
      primarySlipUrl: slipUrl,
      sheetRowIndex: index + 2,
      calendarEventId: calendarEventId || undefined,
      syncedToSheet: true,
      syncedToCalendar: Boolean(calendarEventId),
    });
  });

  return bookings.reverse();
}

export async function appendBookingToSheet(
  accessToken: string,
  spreadsheetId: string,
  sheetName: string,
  booking: BookingRecord
): Promise<{ sheetRowIndex?: number }> {
  await ensureSheetHeaders(accessToken, spreadsheetId, sheetName);
  const range = encodeURIComponent(`${escapeSheetName(sheetName)}!A:N`);
  const res = await googleFetch<{
    updates?: { updatedRange?: string };
  }>(
    `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values/${range}:append?valueInputOption=USER_ENTERED&insertDataOption=INSERT_ROWS`,
    accessToken,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        values: [bookingToRow(booking)],
      }),
    }
  );

  const match = res.updates?.updatedRange?.match(/![A-Z]+(\d+):/);
  return {
    sheetRowIndex: match ? Number(match[1]) : undefined,
  };
}

export async function updateBookingRowInSheet(
  accessToken: string,
  spreadsheetId: string,
  sheetName: string,
  rowIndex: number,
  booking: BookingRecord
): Promise<void> {
  const range = encodeURIComponent(`${escapeSheetName(sheetName)}!A${rowIndex}:N${rowIndex}`);
  await googleFetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values/${range}?valueInputOption=USER_ENTERED`,
    accessToken,
    {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        values: [bookingToRow(booking)],
      }),
    }
  );
}

export async function deleteBookingRowInSheet(
  accessToken: string,
  spreadsheetId: string,
  sheetId: number,
  rowIndex: number
): Promise<void> {
  await googleFetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}:batchUpdate`,
    accessToken,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        requests: [
          {
            deleteDimension: {
              range: {
                sheetId,
                dimension: 'ROWS',
                startIndex: rowIndex - 1,
                endIndex: rowIndex,
              },
            },
          },
        ],
      }),
    }
  );
}

function buildCalendarEventPayload(booking: BookingRecord) {
  const [hourStr, minStr] = (booking.bookingTime || '19:00').split(':');
  const startHour = Number(hourStr) || 19;
  const endHour = (startHour + 2) % 24;
  const startDateTime = `${booking.bookingDate}T${String(startHour).padStart(2, '0')}:${
    minStr || '00'
  }:00+07:00`;

  let endDate = booking.bookingDate;
  if (startHour + 2 >= 24) {
    const dt = new Date(`${booking.bookingDate}T00:00:00`);
    dt.setDate(dt.getDate() + 1);
    const y = dt.getFullYear();
    const m = String(dt.getMonth() + 1).padStart(2, '0');
    const d = String(dt.getDate()).padStart(2, '0');
    endDate = `${y}-${m}-${d}`;
  }
  const endDateTime = `${endDate}T${String(endHour).padStart(2, '0')}:${minStr || '00'}:00+07:00`;

  return {
    summary: `[${booking.zone}] ${booking.customerName} (${booking.guestCount} คน)`,
    location: booking.zone,
    description: [
      `เลขที่การจอง: ${booking.bookingCode}`,
      `ชื่อผู้จอง: ${booking.customerName}`,
      `เบอร์โทรศัพท์: ${booking.phoneNumber}`,
      `จำนวนผู้เข้าใช้บริการ: ${booking.guestCount} คน (${booking.ticketCount} ตั๋ว x ${TICKET_PRICE_THB} บาท)`,
      `Zone ที่จอง: ${booking.zone}`,
      `ยอดรวม: ${booking.totalAmount.toLocaleString()} บาท`,
      `ชำระแล้ว: ${booking.paidAmount.toLocaleString()} บาท | คงเหลือ: ${booking.remainingAmount.toLocaleString()} บาท`,
      `สถานะการชำระเงิน: ${booking.paymentStatus}`,
      booking.primarySlipUrl ? `หลักฐานสลิป: ${booking.primarySlipUrl}` : '',
    ]
      .filter(Boolean)
      .join('\n'),
    start: {
      dateTime: startDateTime,
      timeZone: 'Asia/Bangkok',
    },
    end: {
      dateTime: endDateTime,
      timeZone: 'Asia/Bangkok',
    },
  };
}

export async function createCalendarBookingEvent(
  accessToken: string,
  booking: BookingRecord
): Promise<{ id: string; htmlLink: string }> {
  const payload = buildCalendarEventPayload(booking);
  const res = await googleFetch<{ id: string; htmlLink: string }>(
    'https://www.googleapis.com/calendar/v3/calendars/primary/events',
    accessToken,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    }
  );
  return { id: res.id, htmlLink: res.htmlLink };
}

export async function updateCalendarBookingEvent(
  accessToken: string,
  eventId: string,
  booking: BookingRecord
): Promise<void> {
  const payload = buildCalendarEventPayload(booking);
  await googleFetch(
    `https://www.googleapis.com/calendar/v3/calendars/primary/events/${encodeURIComponent(eventId)}`,
    accessToken,
    {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    }
  );
}

export async function deleteCalendarBookingEvent(
  accessToken: string,
  eventId: string
): Promise<void> {
  await googleFetch(
    `https://www.googleapis.com/calendar/v3/calendars/primary/events/${encodeURIComponent(eventId)}`,
    accessToken,
    {
      method: 'DELETE',
    }
  );
}

export async function listUpcomingBookingEvents(
  accessToken: string
): Promise<CalendarEventItem[]> {
  const startOfDay = new Date();
  startOfDay.setHours(0, 0, 0, 0);
  const params = new URLSearchParams({
    timeMin: startOfDay.toISOString(),
    singleEvents: 'true',
    orderBy: 'startTime',
    maxResults: '30',
  });

  const res = await googleFetch<{
    items?: Array<{
      id: string;
      summary?: string;
      description?: string;
      htmlLink?: string;
      start?: { dateTime?: string; date?: string };
      end?: { dateTime?: string; date?: string };
    }>;
  }>(`https://www.googleapis.com/calendar/v3/calendars/primary/events?${params.toString()}`, accessToken);

  return (res.items || []).map((item) => ({
    id: item.id,
    summary: item.summary || 'ไม่มีชื่อรายการ',
    description: item.description,
    start: item.start?.dateTime || item.start?.date || '',
    end: item.end?.dateTime || item.end?.date || '',
    htmlLink: item.htmlLink,
  }));
}
