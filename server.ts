import express from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import type { BookingRecord, PaymentMode, PaymentStatus, SheetConnection, ZoneId } from './src/types/booking.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const DATA_DIR = path.resolve(__dirname, 'data');
const SLIPS_DIR = path.join(DATA_DIR, 'slips');
const BOOKINGS_FILE = path.join(DATA_DIR, 'bookings.json');
const SETTINGS_FILE = path.join(DATA_DIR, 'settings.json');
const TICKET_PRICE_THB = 300;

interface ServerSettings {
  appsScriptWebhookUrl: string;
  sheetConnection: SheetConnection | null;
}

function ensureDataDirs(): void {
  if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
  if (!fs.existsSync(SLIPS_DIR)) fs.mkdirSync(SLIPS_DIR, { recursive: true });
}

function readBookings(): BookingRecord[] {
  ensureDataDirs();
  if (!fs.existsSync(BOOKINGS_FILE)) return [];
  try {
    const raw = fs.readFileSync(BOOKINGS_FILE, 'utf-8');
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as BookingRecord[]) : [];
  } catch {
    return [];
  }
}

function writeBookings(bookings: BookingRecord[]): void {
  ensureDataDirs();
  const tmpFile = `${BOOKINGS_FILE}.tmp`;
  fs.writeFileSync(tmpFile, JSON.stringify(bookings, null, 2), 'utf-8');
  fs.renameSync(tmpFile, BOOKINGS_FILE);
}

const DEFAULT_SPREADSHEET_ID = '1N3b5zytxQuiRv3jGYiQYgAcjw2cCIQlh7n33Y_oAfJI';
const DEFAULT_SHEET_CONNECTION: SheetConnection = {
  spreadsheetId: DEFAULT_SPREADSHEET_ID,
  spreadsheetTitle: 'สรุปการจองโต๊ะ TableZone',
  spreadsheetUrl: `https://docs.google.com/spreadsheets/d/${DEFAULT_SPREADSHEET_ID}/edit`,
  bookingsSheetName: '',
  bookingsSheetId: 0,
  availableTabs: [],
};

function readSettings(): ServerSettings {
  ensureDataDirs();
  if (!fs.existsSync(SETTINGS_FILE)) {
    return { appsScriptWebhookUrl: '', sheetConnection: DEFAULT_SHEET_CONNECTION };
  }
  try {
    const raw = fs.readFileSync(SETTINGS_FILE, 'utf-8');
    const parsed = JSON.parse(raw) as Partial<ServerSettings>;
    return {
      appsScriptWebhookUrl: typeof parsed.appsScriptWebhookUrl === 'string' ? parsed.appsScriptWebhookUrl : '',
      sheetConnection: parsed.sheetConnection || DEFAULT_SHEET_CONNECTION,
    };
  } catch {
    return { appsScriptWebhookUrl: '', sheetConnection: DEFAULT_SHEET_CONNECTION };
  }
}

function writeSettings(settings: ServerSettings): void {
  ensureDataDirs();
  const tmpFile = `${SETTINGS_FILE}.tmp`;
  fs.writeFileSync(tmpFile, JSON.stringify(settings, null, 2), 'utf-8');
  fs.renameSync(tmpFile, SETTINGS_FILE);
}

function getZoneForGuests(guestCount: number): ZoneId {
  if (guestCount <= 1) return 'Zone 1';
  if (guestCount <= 3) return 'Zone 2';
  return 'Zone 3';
}

function saveSlipImage(dataUrl: string, baseName: string): string {
  ensureDataDirs();
  const match = dataUrl.match(/^data:image\/(png|jpeg|jpg|webp);base64,(.+)$/i);
  if (!match) {
    throw new Error('รูปแบบรูปภาพสลิปไม่ถูกต้อง');
  }
  const ext = match[1].toLowerCase() === 'jpeg' ? 'jpg' : match[1].toLowerCase();
  const safeBase = baseName.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 60);
  const filename = `${safeBase}-${Date.now()}.${ext}`;
  const buffer = Buffer.from(match[2], 'base64');
  fs.writeFileSync(path.join(SLIPS_DIR, filename), buffer);
  return `/api/slips/${filename}`;
}

function isAllowedWebhookUrl(urlStr: string): boolean {
  if (!urlStr) return true;
  try {
    const u = new URL(urlStr);
    return (
      u.protocol === 'https:' &&
      (u.hostname === 'script.google.com' || u.hostname === 'script.googleusercontent.com')
    );
  } catch {
    return false;
  }
}

async function sendToAppsScriptWebhook(
  webhookUrl: string,
  action: 'create' | 'update' | 'delete',
  booking: BookingRecord
): Promise<boolean> {
  if (!webhookUrl || !isAllowedWebhookUrl(webhookUrl)) return false;
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8000);
    const res = await fetch(webhookUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action,
        booking: {
          bookingCode: booking.bookingCode,
          createdAt: booking.createdAt,
          customerName: booking.customerName,
          phoneNumber: booking.phoneNumber,
          guestCount: booking.guestCount,
          ticketCount: booking.ticketCount,
          zone: booking.zone,
          bookingDate: booking.bookingDate,
          bookingTime: booking.bookingTime,
          totalAmount: booking.totalAmount,
          paidAmount: booking.paidAmount,
          remainingAmount: booking.remainingAmount,
          paymentStatus: booking.paymentStatus,
          primarySlipUrl: booking.primarySlipUrl,
        },
      }),
      signal: controller.signal,
    });
    clearTimeout(timer);
    return res.ok;
  } catch {
    return false;
  }
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '10mb' }));

  // Serve stored slip images safely
  app.get('/api/slips/:filename', (req, res) => {
    const safeName = path.basename(req.params.filename || '');
    if (!/^[a-zA-Z0-9._-]+$/.test(safeName)) {
      res.status(400).json({ error: 'Invalid filename' });
      return;
    }
    const fullPath = path.join(SLIPS_DIR, safeName);
    if (!fs.existsSync(fullPath)) {
      res.status(404).json({ error: 'Slip not found' });
      return;
    }
    res.sendFile(fullPath);
  });

  // Get all bookings (public summary / availability)
  app.get('/api/bookings', (_req, res) => {
    const bookings = readBookings();
    res.json({ bookings });
  });

  // Lookup booking by bookingCode or phoneNumber (for customers without login)
  app.get('/api/bookings/lookup', (req, res) => {
    const query = String(req.query.q || '').trim().toLowerCase();
    if (!query) {
      res.status(400).json({ error: 'กรุณาระบุเลขที่การจองหรือเบอร์โทรศัพท์' });
      return;
    }
    const bookings = readBookings();
    const matches = bookings.filter(
      (b) =>
        b.bookingCode.toLowerCase() === query ||
        b.phoneNumber.replace(/\D/g, '') === query.replace(/\D/g, '')
    );
    res.json({ bookings: matches });
  });

  // Create a new booking (no login required!)
  app.post('/api/bookings', async (req, res) => {
    try {
      const body = req.body || {};
      const customerName = String(body.customerName || '').trim();
      const phoneNumber = String(body.phoneNumber || '').trim();
      const guestCount = Math.max(1, Math.min(50, Math.floor(Number(body.guestCount) || 1)));
      const bookingDate = String(body.bookingDate || '').trim();
      const bookingTime = String(body.bookingTime || '19:00').trim();
      const paymentMode: PaymentMode = body.paymentMode === 'split' ? 'split' : 'full';
      const slipDataUrl = String(body.slipDataUrl || '');
      const slipFileName = String(body.slipFileName || 'slip.jpg');
      const bookingCode = String(body.bookingCode || '').trim() || `BK-${Date.now()}`;

      if (!customerName || !phoneNumber || !bookingDate || !slipDataUrl) {
        res.status(400).json({ error: 'กรุณากรอกข้อมูลการจองและแนบสลิปให้ครบถ้วน' });
        return;
      }

      const zone = getZoneForGuests(guestCount);
      const totalAmount = guestCount * TICKET_PRICE_THB;
      const requestedPaid = Number(body.paidAmount);
      const paidAmount =
        paymentMode === 'full'
          ? totalAmount
          : Math.min(totalAmount, Math.max(1, Math.round(Number.isFinite(requestedPaid) ? requestedPaid : totalAmount * 0.5)));
      const remainingAmount = Math.max(0, totalAmount - paidAmount);
      const paymentStatus: PaymentStatus = remainingAmount === 0 ? 'ชำระครบแล้ว' : 'แบ่งชำระ';

      const storedSlipUrl = saveSlipImage(slipDataUrl, bookingCode);
      const nowStr = new Intl.DateTimeFormat('th-TH', {
        dateStyle: 'short',
        timeStyle: 'short',
      }).format(new Date());

      const newBooking: BookingRecord = {
        id: bookingCode,
        bookingCode,
        createdAt: nowStr,
        customerName,
        phoneNumber,
        guestCount,
        ticketCount: guestCount,
        pricePerTicket: TICKET_PRICE_THB,
        zone,
        bookingDate,
        bookingTime,
        totalAmount,
        paidAmount,
        remainingAmount,
        paymentMode,
        paymentStatus,
        slips: [
          {
            id: `slip-${Date.now()}`,
            amount: paidAmount,
            uploadedAt: nowStr,
            fileName: slipFileName,
            previewDataUrl: storedSlipUrl,
          },
        ],
        primarySlipUrl: storedSlipUrl,
        syncedToSheet: false,
        syncedToCalendar: false,
      };

      const settings = readSettings();
      if (settings.appsScriptWebhookUrl) {
        const hostBase = `${req.protocol}://${req.get('host')}`;
        const webhookBooking: BookingRecord = {
          ...newBooking,
          primarySlipUrl: `${hostBase}${storedSlipUrl}`,
        };
        const webhookOk = await sendToAppsScriptWebhook(
          settings.appsScriptWebhookUrl,
          'create',
          webhookBooking
        );
        if (webhookOk) {
          newBooking.syncedToSheet = true;
          newBooking.syncedToCalendar = true;
        }
      }

      const existing = readBookings();
      writeBookings([newBooking, ...existing]);

      res.status(201).json({ booking: newBooking });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'ไม่สามารถบันทึกการจองได้';
      res.status(500).json({ error: msg });
    }
  });

  // Update booking (split installment or workspace sync metadata)
  app.patch('/api/bookings/:id', async (req, res) => {
    try {
      const targetId = String(req.params.id || '');
      const bookings = readBookings();
      const idx = bookings.findIndex((b) => b.id === targetId || b.bookingCode === targetId);
      if (idx === -1) {
        res.status(404).json({ error: 'ไม่พบรายการจองที่ต้องการอัปเดต' });
        return;
      }

      const current = bookings[idx];
      const body = req.body || {};

      let updated: BookingRecord = { ...current };

      // Case 1: Adding a split payment installment
      if (typeof body.addedAmount === 'number' && body.addedAmount > 0 && body.slipDataUrl) {
        const addedAmount = Math.round(body.addedAmount);
        const storedSlipUrl = saveSlipImage(
          String(body.slipDataUrl),
          `${current.bookingCode}-part${current.slips.length + 1}`
        );
        const newPaid = Math.min(current.totalAmount, current.paidAmount + addedAmount);
        const newRemaining = Math.max(0, current.totalAmount - newPaid);
        const newStatus: PaymentStatus = newRemaining === 0 ? 'ชำระครบแล้ว' : 'แบ่งชำระ';
        const nowStr = new Intl.DateTimeFormat('th-TH', {
          dateStyle: 'short',
          timeStyle: 'short',
        }).format(new Date());

        updated = {
          ...updated,
          paidAmount: newPaid,
          remainingAmount: newRemaining,
          paymentStatus: newStatus,
          primarySlipUrl: body.driveUrl ? String(body.driveUrl) : storedSlipUrl,
          slips: [
            ...current.slips,
            {
              id: `slip-${Date.now()}`,
              amount: addedAmount,
              uploadedAt: nowStr,
              fileName: String(body.slipFileName || 'slip-part.jpg'),
              previewDataUrl: storedSlipUrl,
              driveUrl: body.driveUrl ? String(body.driveUrl) : undefined,
            },
          ],
        };

        const settings = readSettings();
        if (settings.appsScriptWebhookUrl) {
          await sendToAppsScriptWebhook(settings.appsScriptWebhookUrl, 'update', updated);
        }
      } else {
        // Case 2: Updating sync metadata from client-side Google Workspace sync
        updated = {
          ...updated,
          syncedToSheet: typeof body.syncedToSheet === 'boolean' ? body.syncedToSheet : updated.syncedToSheet,
          syncedToCalendar:
            typeof body.syncedToCalendar === 'boolean' ? body.syncedToCalendar : updated.syncedToCalendar,
          sheetRowIndex:
            typeof body.sheetRowIndex === 'number' ? body.sheetRowIndex : updated.sheetRowIndex,
          calendarEventId:
            typeof body.calendarEventId === 'string' ? body.calendarEventId : updated.calendarEventId,
          calendarEventLink:
            typeof body.calendarEventLink === 'string' ? body.calendarEventLink : updated.calendarEventLink,
          primarySlipUrl:
            typeof body.primarySlipUrl === 'string' ? body.primarySlipUrl : updated.primarySlipUrl,
        };
      }

      bookings[idx] = updated;
      writeBookings(bookings);
      res.json({ booking: updated });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'อัปเดตข้อมูลไม่สำเร็จ';
      res.status(500).json({ error: msg });
    }
  });

  // Delete booking
  app.delete('/api/bookings/:id', async (req, res) => {
    const targetId = String(req.params.id || '');
    const bookings = readBookings();
    const target = bookings.find((b) => b.id === targetId || b.bookingCode === targetId);
    if (!target) {
      res.status(404).json({ error: 'ไม่พบรายการจอง' });
      return;
    }

    const settings = readSettings();
    if (settings.appsScriptWebhookUrl) {
      await sendToAppsScriptWebhook(settings.appsScriptWebhookUrl, 'delete', target);
    }

    const remaining = bookings.filter((b) => b.id !== target.id);
    writeBookings(remaining);
    res.json({ deleted: true });
  });

  // Store settings (Apps Script Webhook URL + Sheet Connection metadata, no OAuth secrets)
  app.get('/api/settings', (_req, res) => {
    res.json(readSettings());
  });

  app.put('/api/settings', (req, res) => {
    const current = readSettings();
    const body = req.body || {};

    let nextWebhook = current.appsScriptWebhookUrl;
    if (typeof body.appsScriptWebhookUrl === 'string') {
      const trimmed = body.appsScriptWebhookUrl.trim();
      if (trimmed && !isAllowedWebhookUrl(trimmed)) {
        res.status(400).json({
          error: 'URL ของ Google Apps Script ต้องเริ่มต้นด้วย https://script.google.com/',
        });
        return;
      }
      nextWebhook = trimmed;
    }

    const nextSettings: ServerSettings = {
      appsScriptWebhookUrl: nextWebhook,
      sheetConnection:
        body.sheetConnection !== undefined ? body.sheetConnection : current.sheetConnection,
    };
    writeSettings(nextSettings);
    res.json(nextSettings);
  });

  // Mount Vite in dev or serve built dist in production
  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`TableZone server running on http://0.0.0.0:${PORT}`);
  });
}

startServer();
