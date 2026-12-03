import React, { useEffect, useMemo, useRef, useState } from 'react';
import { User } from 'firebase/auth';
import {
  Check,
  CheckCircle2,
  Clock,
  Copy,
  Download,
  ExternalLink,
  Eye,
  FilePlus2,
  Globe,
  Link2,
  PlusCircle,
  RefreshCw,
  Search,
  Sheet,
  Trash2,
  Upload,
} from 'lucide-react';
import {
  BookingRecord,
  PaymentStatus,
  SheetConnection,
  ZoneId,
} from '../types/booking';
import {
  DEFAULT_SPREADSHEET_URL,
  extractSpreadsheetIdFromInput,
  formatDateThai,
  formatTHB,
} from '../utils/bookingRules';
import { ConfirmDialog } from './ConfirmDialog';
import { GoogleSignInButton } from './GoogleSignInButton';

const APPS_SCRIPT_TEMPLATE = `function doPost(e) {
  var payload = JSON.parse(e.postData.contents);
  var b = payload.booking;
  var ss = SpreadsheetApp.openById('1N3b5zytxQuiRv3jGYiQYgAcjw2cCIQlh7n33Y_oAfJI');
  var sheet = ss.getSheetByName('รายการจอง') || ss.getSheets()[0];
  if (sheet.getLastRow() === 0) {
    sheet.appendRow(['เลขที่การจอง','เวลาทำรายการ','ชื่อผู้จอง','เบอร์โทรศัพท์','จำนวนคน (ตั๋ว)','Zone ที่จอง','วันที่จอง','เวลาจอง','ยอดรวม (บาท)','ชำระแล้ว (บาท)','คงเหลือ (บาท)','สถานะการชำระเงิน','ลิงก์สลิป']);
  }
  if (payload.action === 'create') {
    sheet.appendRow([b.bookingCode, b.createdAt, b.customerName, b.phoneNumber, b.guestCount, b.zone, b.bookingDate, b.bookingTime, b.totalAmount, b.paidAmount, b.remainingAmount, b.paymentStatus, b.primarySlipUrl]);
  }
  return ContentService.createTextOutput(JSON.stringify({ ok: true })).setMimeType(ContentService.MimeType.JSON);
}`;

interface SheetsSummaryDashboardProps {
  bookings: BookingRecord[];
  user: User | null;
  isGoogleConnected: boolean;
  isLoggingIn: boolean;
  sheetConnection: SheetConnection | null;
  appsScriptWebhookUrl: string;
  isSyncing: boolean;
  onCreateNewSheet: (title: string) => Promise<void>;
  onConnectExistingSheet: (spreadsheetId: string) => Promise<void>;
  onSelectSheetTab: (sheetName: string, sheetId: number) => Promise<void>;
  onRefreshFromSheet: () => Promise<void>;
  onSyncAllUnsynced: () => Promise<void>;
  onSetupTabsInSheet: () => Promise<void>;
  onSaveWebhookUrl: (url: string) => Promise<void>;
  onViewBooking: (booking: BookingRecord) => void;
  onAddInstallmentPayment: (
    booking: BookingRecord,
    addedAmount: number,
    slipDataUrl: string,
    slipFileName: string
  ) => Promise<void>;
  onDeleteBooking: (booking: BookingRecord) => Promise<void>;
  onRequestGoogleLogin: () => void;
  onLogout: () => void;
}

export const SheetsSummaryDashboard: React.FC<SheetsSummaryDashboardProps> = ({
  bookings,
  user,
  isGoogleConnected,
  isLoggingIn,
  sheetConnection,
  appsScriptWebhookUrl,
  isSyncing,
  onCreateNewSheet,
  onConnectExistingSheet,
  onSelectSheetTab,
  onRefreshFromSheet,
  onSyncAllUnsynced,
  onSetupTabsInSheet,
  onSaveWebhookUrl,
  onViewBooking,
  onAddInstallmentPayment,
  onDeleteBooking,
  onRequestGoogleLogin,
  onLogout,
}) => {
  const [newSheetTitle, setNewSheetTitle] = useState('สรุปการจองโต๊ะ TableZone');
  const [existingSheetInput, setExistingSheetInput] = useState(DEFAULT_SPREADSHEET_URL);
  const [webhookInput, setWebhookInput] = useState(appsScriptWebhookUrl);
  useEffect(() => {
    setWebhookInput(appsScriptWebhookUrl);
  }, [appsScriptWebhookUrl]);
  const [showWebhookGuide, setShowWebhookGuide] = useState(false);
  const [copiedScript, setCopiedScript] = useState(false);
  const [copiedCustomerLink, setCopiedCustomerLink] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [zoneFilter, setZoneFilter] = useState<'ALL' | ZoneId>('ALL');
  const [statusFilter, setStatusFilter] = useState<'ALL' | PaymentStatus>('ALL');

  // Installment modal state
  const [installmentTarget, setInstallmentTarget] = useState<BookingRecord | null>(null);
  const [installmentAmount, setInstallmentAmount] = useState<string>('');
  const [installmentSlipUrl, setInstallmentSlipUrl] = useState<string>('');
  const [installmentSlipName, setInstallmentSlipName] = useState<string>('');
  const [installmentError, setInstallmentError] = useState<string>('');
  const installmentFileRef = useRef<HTMLInputElement>(null);

  // Explicit confirmation dialog state (mandatory before mutating/deleting Workspace data)
  const [confirmAction, setConfirmAction] = useState<
    | {
        type: 'installment';
        booking: BookingRecord;
        addedAmount: number;
        slipDataUrl: string;
        slipFileName: string;
      }
    | {
        type: 'delete';
        booking: BookingRecord;
      }
    | {
        type: 'setupTabs';
      }
    | null
  >(null);

  const filteredBookings = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return bookings.filter((b) => {
      if (zoneFilter !== 'ALL' && b.zone !== zoneFilter) return false;
      if (statusFilter !== 'ALL' && b.paymentStatus !== statusFilter) return false;
      if (!q) return true;
      return (
        b.bookingCode.toLowerCase().includes(q) ||
        b.customerName.toLowerCase().includes(q) ||
        b.phoneNumber.toLowerCase().includes(q) ||
        b.zone.toLowerCase().includes(q)
      );
    });
  }, [bookings, searchQuery, zoneFilter, statusFilter]);

  const metrics = useMemo(() => {
    const totalBookings = bookings.length;
    const totalGuests = bookings.reduce((sum, b) => sum + b.guestCount, 0);
    const totalCollected = bookings.reduce((sum, b) => sum + b.paidAmount, 0);
    const totalRemaining = bookings.reduce((sum, b) => sum + b.remainingAmount, 0);

    const byZone: Record<ZoneId, { count: number; guests: number; paid: number; remaining: number }> = {
      'Zone 1': { count: 0, guests: 0, paid: 0, remaining: 0 },
      'Zone 2': { count: 0, guests: 0, paid: 0, remaining: 0 },
      'Zone 3': { count: 0, guests: 0, paid: 0, remaining: 0 },
    };

    bookings.forEach((b) => {
      byZone[b.zone].count += 1;
      byZone[b.zone].guests += b.guestCount;
      byZone[b.zone].paid += b.paidAmount;
      byZone[b.zone].remaining += b.remainingAmount;
    });

    const unsyncedCount = bookings.filter((b) => !b.syncedToSheet).length;

    return {
      totalBookings,
      totalGuests,
      totalCollected,
      totalRemaining,
      byZone,
      unsyncedCount,
    };
  }, [bookings]);

  const handleExportCsv = () => {
    const headers = [
      'เลขที่การจอง',
      'ชื่อผู้จอง',
      'เบอร์โทรศัพท์',
      'จำนวนคน',
      'Zone ที่จอง',
      'วันที่จอง',
      'เวลา',
      'ยอดรวม (บาท)',
      'ชำระแล้ว (บาท)',
      'คงเหลือ (บาท)',
      'สถานะการชำระเงิน',
      'ลิงก์สลิป',
    ];
    const rows = filteredBookings.map((b) => [
      b.bookingCode,
      b.customerName,
      b.phoneNumber,
      b.guestCount,
      b.zone,
      b.bookingDate,
      b.bookingTime,
      b.totalAmount,
      b.paidAmount,
      b.remainingAmount,
      b.paymentStatus,
      b.primarySlipUrl || '',
    ]);

    const csvContent =
      '\uFEFF' +
      [headers, ...rows]
        .map((row) =>
          row
            .map((cell) => `"${String(cell ?? '').replaceAll('"', '""')}"`)
            .join(',')
        )
        .join('\n');

    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `tablezone-summary-${new Date().toISOString().slice(0, 10)}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  };

  const openInstallmentModal = (booking: BookingRecord) => {
    setInstallmentTarget(booking);
    setInstallmentAmount(String(booking.remainingAmount));
    setInstallmentSlipUrl('');
    setInstallmentSlipName('');
    setInstallmentError('');
  };

  const handleInstallmentFileChange = (file?: File | null) => {
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      setInstallmentError('กรุณาเลือกไฟล์รูปภาพสลิปเท่านั้น');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      setInstallmentSlipUrl(reader.result as string);
      setInstallmentSlipName(file.name);
      setInstallmentError('');
    };
    reader.readAsDataURL(file);
  };

  const handleInstallmentFormSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!installmentTarget) return;
    const amt = Number(installmentAmount);
    if (!Number.isFinite(amt) || amt <= 0) {
      setInstallmentError('กรุณาระบุยอดชำระเพิ่มเติมที่ถูกต้อง');
      return;
    }
    if (amt > installmentTarget.remainingAmount) {
      setInstallmentError(
        `ยอดชำระเพิ่มเติมต้องไม่เกินยอดคงเหลือ (${formatTHB(installmentTarget.remainingAmount)} บาท)`
      );
      return;
    }
    if (!installmentSlipUrl) {
      setInstallmentError('กรุณาแนบสลิปสำหรับการชำระงวดนี้');
      return;
    }

    setConfirmAction({
      type: 'installment',
      booking: installmentTarget,
      addedAmount: Math.round(amt),
      slipDataUrl: installmentSlipUrl,
      slipFileName: installmentSlipName || `${installmentTarget.bookingCode}-part2.jpg`,
    });
  };

  const handleExecuteConfirmedAction = async () => {
    if (!confirmAction) return;
    const action = confirmAction;
    setConfirmAction(null);

    if (action.type === 'installment') {
      setInstallmentTarget(null);
      await onAddInstallmentPayment(
        action.booking,
        action.addedAmount,
        action.slipDataUrl,
        action.slipFileName
      );
    } else if (action.type === 'delete') {
      await onDeleteBooking(action.booking);
    } else if (action.type === 'setupTabs') {
      await onSetupTabsInSheet();
    }
  };

  const customerBookingLink =
    typeof window !== 'undefined' ? `${window.location.origin}/?view=customer` : '/?view=customer';

  const hasBookingTab = Boolean(
    sheetConnection?.availableTabs.some((t) => t.title === 'รายการจอง') &&
      sheetConnection?.availableTabs.some((t) => t.title === 'สรุปผลตาม Zone')
  );

  return (
    <div className="space-y-6">
      {/* 1. Google Sheets Workspace Connection Panel */}
      <div className="bg-white border border-zinc-200 rounded-xl p-6">
        <div className="flex flex-wrap items-start justify-between gap-4 pb-5 border-b border-zinc-200">
          <div>
            <h1 className="text-lg font-semibold text-zinc-900 flex items-center gap-2">
              <Sheet className="w-5 h-5 text-emerald-700" />
              <span>สรุปผลการจองสำหรับร้านค้า & Google Sheets</span>
            </h1>
            <p className="text-xs text-zinc-500 mt-1">
              ลูกค้าจองและแนบสลิปได้โดยไม่ต้องเข้าสู่ระบบ ข้อมูลจะถูกบันทึกเข้าส่วนกลางของร้าน และซิงค์ไปยัง Google Sheets ของเจ้าของร้าน
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {sheetConnection && (
              <a
                href={sheetConnection.spreadsheetUrl}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-emerald-800 bg-emerald-50 border border-emerald-200 hover:bg-emerald-100/70 rounded-lg transition-colors whitespace-nowrap shrink-0"
              >
                <span>เปิด Google Sheets</span>
                <ExternalLink className="w-3.5 h-3.5" />
              </a>
            )}
            {sheetConnection && isGoogleConnected && (
              <>
                {!hasBookingTab && (
                  <button
                    type="button"
                    disabled={isSyncing}
                    onClick={() => setConfirmAction({ type: 'setupTabs' })}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-zinc-900 bg-amber-50 border border-amber-300 hover:bg-amber-100 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-60"
                  >
                    <FilePlus2 className="w-3.5 h-3.5" />
                    <span>สร้างแท็บ &quot;รายการจอง&quot; ในไฟล์นี้</span>
                  </button>
                )}
                {metrics.unsyncedCount > 0 && (
                  <button
                    type="button"
                    disabled={isSyncing}
                    onClick={onSyncAllUnsynced}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-60"
                  >
                    <Upload className="w-3.5 h-3.5" />
                    <span>ซิงค์รายการที่ค้าง ({metrics.unsyncedCount})</span>
                  </button>
                )}
                <button
                  type="button"
                  disabled={isSyncing}
                  onClick={onRefreshFromSheet}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-zinc-800 bg-white border border-zinc-300 hover:bg-zinc-50 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-60"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${isSyncing ? 'animate-spin' : ''}`} />
                  <span>ดึงข้อมูลล่าสุดจาก Sheet</span>
                </button>
              </>
            )}
            <GoogleSignInButton
              user={user}
              hasToken={isGoogleConnected}
              isLoggingIn={isLoggingIn}
              onLogin={onRequestGoogleLogin}
              onLogout={onLogout}
            />
          </div>
        </div>

        {!isGoogleConnected ? (
          <div className="pt-5 flex flex-wrap items-center justify-between gap-4">
            <div className="text-xs text-zinc-600 leading-relaxed">
              <strong>สำหรับเจ้าของร้าน:</strong> กด &quot;Sign in with Google&quot; ด้านบนเพื่อสร้างหรือเชื่อมต่อ Google Sheets โดยตรง หรือตั้งค่า{' '}
              <button
                type="button"
                onClick={() => setShowWebhookGuide((v) => !v)}
                className="text-emerald-700 font-semibold hover:underline cursor-pointer"
              >
                Apps Script Webhook ด้านล่าง
              </button>{' '}
              เพื่อให้ส่งเข้า Google Sheets อัตโนมัติ 24 ชม. โดยไม่ต้อง Login
            </div>
          </div>
        ) : !sheetConnection ? (
          <div className="pt-5 grid grid-cols-1 md:grid-cols-2 gap-6">
            {/* Create new spreadsheet */}
            <div className="p-4 rounded-lg border border-zinc-200 bg-zinc-50/70 space-y-3">
              <div className="text-sm font-semibold text-zinc-900 flex items-center gap-1.5">
                <FilePlus2 className="w-4 h-4 text-emerald-700" />
                <span>สร้าง Google Sheet สรุปผลใหม่</span>
              </div>
              <p className="text-xs text-zinc-500">
                สร้างไฟล์พร้อมหัวตาราง &quot;รายการจอง&quot; และแท็บสูตรคำนวณ &quot;สรุปผลตาม Zone&quot; ให้อัตโนมัติ
              </p>
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  value={newSheetTitle}
                  onChange={(e) => setNewSheetTitle(e.target.value)}
                  placeholder="ชื่อไฟล์ Google Sheet"
                  className="flex-1 px-3 py-2 text-xs bg-white border border-zinc-300 rounded-lg focus:outline-none focus:border-emerald-600"
                />
                <button
                  type="button"
                  disabled={isSyncing}
                  onClick={() => onCreateNewSheet(newSheetTitle)}
                  className="px-3.5 py-2 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-60"
                >
                  {isSyncing ? 'กำลังสร้าง...' : 'สร้าง Sheet ใหม่'}
                </button>
              </div>
            </div>

            {/* Connect existing spreadsheet */}
            <div className="p-4 rounded-lg border border-zinc-200 bg-zinc-50/70 space-y-3">
              <div className="text-sm font-semibold text-zinc-900 flex items-center gap-1.5">
                <Link2 className="w-4 h-4 text-zinc-700" />
                <span>เชื่อมต่อ Google Sheet ที่มีอยู่แล้ว</span>
              </div>
              <p className="text-xs text-zinc-500">
                วางลิงก์ URL ของ Google Sheet หรือ Spreadsheet ID เพื่อดึงและบันทึกข้อมูลร่วมกัน
              </p>
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  value={existingSheetInput}
                  onChange={(e) => setExistingSheetInput(e.target.value)}
                  placeholder="https://docs.google.com/spreadsheets/d/..."
                  className="flex-1 px-3 py-2 text-xs font-mono bg-white border border-zinc-300 rounded-lg focus:outline-none focus:border-emerald-600"
                />
                <button
                  type="button"
                  disabled={isSyncing || !existingSheetInput.trim()}
                  onClick={() =>
                    onConnectExistingSheet(extractSpreadsheetIdFromInput(existingSheetInput))
                  }
                  className="px-3.5 py-2 text-xs font-semibold text-zinc-900 bg-white border border-zinc-300 hover:bg-zinc-100 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-60"
                >
                  เชื่อมต่อ
                </button>
              </div>
            </div>
          </div>
        ) : (
          <div className="pt-4 flex flex-wrap items-center justify-between gap-4 text-xs">
            <div className="flex flex-wrap items-center gap-3 text-zinc-700">
              <span>
                ไฟล์ที่เชื่อมต่อ:{' '}
                <strong className="text-zinc-900">{sheetConnection.spreadsheetTitle}</strong>
              </span>
              <span aria-hidden="true" className="text-zinc-300">
                ·
              </span>
              <label className="inline-flex items-center gap-2">
                <span className="text-zinc-500">แผ่นงาน (Tab):</span>
                {sheetConnection.availableTabs.length > 0 ? (
                  <select
                    value={sheetConnection.bookingsSheetName}
                    onChange={(e) => {
                      const tab = sheetConnection.availableTabs.find(
                        (t) => t.title === e.target.value
                      );
                      if (tab) {
                        onSelectSheetTab(tab.title, tab.sheetId);
                      }
                    }}
                    className="px-2.5 py-1 bg-white border border-zinc-300 rounded-md text-xs font-medium text-zinc-900 focus:outline-none focus:border-emerald-600"
                  >
                    {sheetConnection.availableTabs.map((t) => (
                      <option key={t.sheetId} value={t.title}>
                        {t.title}
                      </option>
                    ))}
                  </select>
                ) : (
                  <span className="text-zinc-600 font-medium">
                    พร้อมโหลดเมื่อเข้าสู่ระบบ Google
                  </span>
                )}
              </label>
            </div>
            <div className="font-mono text-zinc-500 truncate max-w-xs">
              ID: {sheetConnection.spreadsheetId}
            </div>
          </div>
        )}

        {/* Zero-Login 24/7 Apps Script Webhook Configuration */}
        <div className="mt-5 pt-4 border-t border-zinc-100">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2 text-xs font-medium text-zinc-700">
              <Globe className="w-4 h-4 text-zinc-500" />
              <span>ซิงค์อัตโนมัติ 24 ชม. แบบไม่ต้อง Login (Google Apps Script Webhook)</span>
              {appsScriptWebhookUrl && (
                <span className="text-emerald-700 font-semibold">· เปิดใช้งานอยู่</span>
              )}
            </div>
            <button
              type="button"
              onClick={() => setShowWebhookGuide((v) => !v)}
              className="text-xs font-medium text-emerald-700 hover:underline cursor-pointer"
            >
              {showWebhookGuide ? 'ซ่อนการตั้งค่า Webhook' : 'ตั้งค่า Webhook / ดูโค้ด Apps Script'}
            </button>
          </div>

          {showWebhookGuide && (
            <div className="mt-3 p-4 rounded-lg bg-zinc-50 border border-zinc-200 space-y-3">
              <div className="flex flex-wrap items-center gap-2">
                <input
                  type="url"
                  value={webhookInput}
                  onChange={(e) => setWebhookInput(e.target.value)}
                  placeholder="https://script.google.com/macros/s/.../exec"
                  className="flex-1 min-w-[240px] px-3 py-2 text-xs font-mono bg-white border border-zinc-300 rounded-lg focus:outline-none focus:border-emerald-600"
                />
                <button
                  type="button"
                  onClick={() => onSaveWebhookUrl(webhookInput)}
                  className="px-3.5 py-2 text-xs font-semibold text-white bg-zinc-900 hover:bg-zinc-800 rounded-lg transition-colors cursor-pointer whitespace-nowrap"
                >
                  บันทึก Webhook URL
                </button>
              </div>
              <div className="text-[11px] text-zinc-600 leading-relaxed">
                วิธีตั้งค่า (ทำครั้งเดียว): เปิด Google Sheet ของร้าน → เมนู <strong>Extensions &gt; Apps Script</strong> → วางโค้ดด้านล่าง → กด <strong>Deploy &gt; New deployment &gt; Web app</strong> (ตั้งค่า Who has access เป็น <em>Anyone</em>) แล้วนำ URL มาวางที่นี่
              </div>
              <div className="relative">
                <pre className="p-3 rounded-lg bg-zinc-900 text-zinc-100 text-[11px] font-mono overflow-x-auto leading-relaxed">
                  {APPS_SCRIPT_TEMPLATE}
                </pre>
                <button
                  type="button"
                  onClick={async () => {
                    try {
                      await navigator.clipboard.writeText(APPS_SCRIPT_TEMPLATE);
                      setCopiedScript(true);
                      setTimeout(() => setCopiedScript(false), 2000);
                    } catch {
                      // ignore
                    }
                  }}
                  className="absolute top-2 right-2 inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium bg-zinc-800 hover:bg-zinc-700 text-zinc-100 rounded border border-zinc-700 cursor-pointer"
                >
                  {copiedScript ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                  <span>{copiedScript ? 'คัดลอกแล้ว' : 'คัดลอกโค้ด'}</span>
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Customer Share Link Bar */}
        <div className="mt-4 pt-4 border-t border-zinc-100 flex flex-wrap items-center justify-between gap-3">
          <div className="text-xs text-zinc-700">
            <span className="font-semibold text-zinc-900">ลิงก์สำหรับส่งให้ลูกค้าจองโต๊ะ:</span>{' '}
            <span className="text-zinc-500">
              (เปิดเฉพาะหน้าจองโต๊ะและเช็คเลขที่การจอง ไม่เห็นหน้าจัดการของร้าน)
            </span>
          </div>
          <div className="flex items-center gap-2 w-full sm:w-auto">
            <input
              type="text"
              readOnly
              value={customerBookingLink}
              className="flex-1 sm:w-72 px-3 py-1.5 text-xs font-mono bg-zinc-50 border border-zinc-200 rounded-lg text-zinc-700 focus:outline-none"
            />
            <button
              type="button"
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(customerBookingLink);
                  setCopiedCustomerLink(true);
                  setTimeout(() => setCopiedCustomerLink(false), 2000);
                } catch {
                  // ignore
                }
              }}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              {copiedCustomerLink ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
              <span>{copiedCustomerLink ? 'คัดลอกลิงก์แล้ว' : 'คัดลอกลิงก์ลูกค้า'}</span>
            </button>
          </div>
        </div>
      </div>

      {/* 2. KPI Summary Row */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-zinc-200 rounded-xl p-5">
          <div className="text-xs text-zinc-500">รายการจองทั้งหมด</div>
          <div className="mt-1.5 text-2xl font-mono font-bold tabular-nums text-zinc-900">
            {metrics.totalBookings}
          </div>
          <div className="mt-1 text-xs text-zinc-500">
            ซิงค์ Sheet แล้ว {metrics.totalBookings - metrics.unsyncedCount} รายการ
          </div>
        </div>

        <div className="bg-white border border-zinc-200 rounded-xl p-5">
          <div className="text-xs text-zinc-500">จำนวนผู้เข้าใช้บริการ (ตั๋ว)</div>
          <div className="mt-1.5 text-2xl font-mono font-bold tabular-nums text-zinc-900">
            {metrics.totalGuests}
          </div>
          <div className="mt-1 text-xs text-zinc-500">
            อัตรา 300 บาท / 1 ตั๋ว
          </div>
        </div>

        <div className="bg-white border border-zinc-200 rounded-xl p-5">
          <div className="text-xs text-zinc-500">ยอดที่ชำระแล้ว</div>
          <div className="mt-1.5 text-2xl font-mono font-bold tabular-nums text-emerald-700">
            ฿{formatTHB(metrics.totalCollected)}
          </div>
          <div className="mt-1 text-xs text-zinc-500">
            ยอดรับโอนยืนยันด้วยสลิป
          </div>
        </div>

        <div className="bg-white border border-zinc-200 rounded-xl p-5">
          <div className="text-xs text-zinc-500">ยอดแบ่งชำระคงเหลือ</div>
          <div
            className={`mt-1.5 text-2xl font-mono font-bold tabular-nums ${
              metrics.totalRemaining > 0 ? 'text-amber-700' : 'text-zinc-900'
            }`}
          >
            ฿{formatTHB(metrics.totalRemaining)}
          </div>
          <div className="mt-1 text-xs text-zinc-500">
            รอชำระเพิ่ม / ชำระหน้างาน
          </div>
        </div>
      </div>

      {/* 3. Zone Breakdown Strip */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        {(['Zone 1', 'Zone 2', 'Zone 3'] as ZoneId[]).map((zoneId) => {
          const z = metrics.byZone[zoneId];
          const ruleText =
            zoneId === 'Zone 1'
              ? '1 คน'
              : zoneId === 'Zone 2'
              ? '2–3 คน'
              : '≥ 4 คน';
          return (
            <div
              key={zoneId}
              className="bg-white border border-zinc-200 rounded-xl px-5 py-4 flex items-center justify-between gap-4"
            >
              <div>
                <div className="text-sm font-semibold text-zinc-900">{zoneId}</div>
                <div className="text-xs text-zinc-500 mt-0.5">
                  {ruleText} · {z.count} รายการ · {z.guests} ตั๋ว
                </div>
              </div>
              <div className="text-right">
                <div className="text-sm font-mono font-semibold tabular-nums text-zinc-900">
                  ฿{formatTHB(z.paid)}
                </div>
                {z.remaining > 0 && (
                  <div className="text-[11px] font-mono tabular-nums text-amber-700">
                    ค้าง ฿{formatTHB(z.remaining)}
                  </div>
                )}
              </div>
            </div>
          );
        })}
      </div>

      {/* 4. Filter & Bookings Data Table */}
      <div className="bg-white border border-zinc-200 rounded-xl overflow-hidden">
        <div className="px-6 py-4 border-b border-zinc-200 flex flex-wrap items-center justify-between gap-4">
          <div className="flex flex-wrap items-center gap-3 flex-1 min-w-[260px]">
            <div className="relative flex-1 max-w-xs">
              <Search className="w-4 h-4 text-zinc-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="ค้นหาเลขที่การจอง, ชื่อ, เบอร์โทร..."
                className="w-full pl-9 pr-3 py-2 text-xs bg-zinc-50 border border-zinc-200 rounded-lg focus:outline-none focus:bg-white focus:border-emerald-600"
              />
            </div>

            <div className="inline-flex p-1 bg-zinc-100 rounded-lg border border-zinc-200">
              {(['ALL', 'Zone 1', 'Zone 2', 'Zone 3'] as const).map((z) => (
                <button
                  key={z}
                  type="button"
                  onClick={() => setZoneFilter(z)}
                  className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                    zoneFilter === z
                      ? 'bg-white text-zinc-900 shadow-sm'
                      : 'text-zinc-600 hover:text-zinc-900'
                  }`}
                >
                  {z === 'ALL' ? 'ทุก Zone' : z}
                </button>
              ))}
            </div>

            <div className="inline-flex p-1 bg-zinc-100 rounded-lg border border-zinc-200">
              {(['ALL', 'ชำระครบแล้ว', 'แบ่งชำระ'] as const).map((st) => (
                <button
                  key={st}
                  type="button"
                  onClick={() => setStatusFilter(st)}
                  className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                    statusFilter === st
                      ? 'bg-white text-zinc-900 shadow-sm'
                      : 'text-zinc-600 hover:text-zinc-900'
                  }`}
                >
                  {st === 'ALL' ? 'ทุกสถานะ' : st}
                </button>
              ))}
            </div>
          </div>

          <button
            type="button"
            onClick={handleExportCsv}
            disabled={filteredBookings.length === 0}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-zinc-700 bg-white border border-zinc-300 hover:bg-zinc-50 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
          >
            <Download className="w-3.5 h-3.5" />
            <span>ดาวน์โหลด CSV</span>
          </button>
        </div>

        {filteredBookings.length === 0 ? (
          <div className="px-6 py-16 text-center space-y-2">
            <div className="text-sm font-medium text-zinc-800">
              ยังไม่มีรายการจองที่ตรงกับเงื่อนไข
            </div>
            <p className="text-xs text-zinc-500">
              เริ่มสร้างรายการจองใหม่ที่แท็บ &quot;จองโต๊ะ&quot; หรือดึงข้อมูลจาก Google Sheet ที่เชื่อมต่อไว้
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-zinc-200 bg-zinc-50/80 text-[11px] font-semibold text-zinc-600">
                  <th className="py-3 px-4 whitespace-nowrap">เลขที่การจอง</th>
                  <th className="py-3 px-4 whitespace-nowrap">ผู้จอง / เบอร์โทร</th>
                  <th className="py-3 px-4 whitespace-nowrap">วันที่จอง</th>
                  <th className="py-3 px-4 whitespace-nowrap text-right">คน (ตั๋ว)</th>
                  <th className="py-3 px-4 whitespace-nowrap">Zone ที่จอง</th>
                  <th className="py-3 px-4 whitespace-nowrap text-right">ยอดรวม</th>
                  <th className="py-3 px-4 whitespace-nowrap text-right">ชำระแล้ว / ค้าง</th>
                  <th className="py-3 px-4 whitespace-nowrap">สถานะ</th>
                  <th className="py-3 px-4 whitespace-nowrap text-right">จัดการ</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-200 text-xs">
                {filteredBookings.map((b) => (
                  <tr key={b.id} className="hover:bg-zinc-50/80 transition-colors">
                    <td className="py-3 px-4 whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => onViewBooking(b)}
                        className="font-mono font-semibold tabular-nums text-emerald-800 hover:underline cursor-pointer"
                      >
                        {b.bookingCode}
                      </button>
                      <div className="text-[11px] text-zinc-400 mt-0.5">
                        {b.syncedToSheet ? 'ซิงค์ Sheet แล้ว' : 'บันทึกในระบบ'}
                      </div>
                    </td>
                    <td className="py-3 px-4">
                      <div className="font-medium text-zinc-900">{b.customerName}</div>
                      <div className="font-mono tabular-nums text-zinc-500 mt-0.5">
                        {b.phoneNumber}
                      </div>
                    </td>
                    <td className="py-3 px-4 whitespace-nowrap">
                      <div className="text-zinc-900">{formatDateThai(b.bookingDate)}</div>
                      <div className="font-mono tabular-nums text-zinc-500 mt-0.5">
                        {b.bookingTime} น.
                      </div>
                    </td>
                    <td className="py-3 px-4 whitespace-nowrap text-right font-mono tabular-nums font-medium text-zinc-900">
                      {b.guestCount} คน
                    </td>
                    <td className="py-3 px-4 whitespace-nowrap">
                      <div className="font-semibold text-zinc-900">{b.zone}</div>
                    </td>
                    <td className="py-3 px-4 whitespace-nowrap text-right font-mono tabular-nums text-zinc-900">
                      ฿{formatTHB(b.totalAmount)}
                    </td>
                    <td className="py-3 px-4 whitespace-nowrap text-right font-mono tabular-nums">
                      <div className="font-semibold text-emerald-700">
                        ฿{formatTHB(b.paidAmount)}
                      </div>
                      {b.remainingAmount > 0 && (
                        <div className="text-[11px] text-amber-700">
                          ค้าง ฿{formatTHB(b.remainingAmount)}
                        </div>
                      )}
                    </td>
                    <td className="py-3 px-4 whitespace-nowrap">
                      {b.paymentStatus === 'ชำระครบแล้ว' ? (
                        <span className="inline-flex items-center gap-1.5 font-medium text-emerald-700">
                          <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                          <span>ชำระครบแล้ว</span>
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1.5 font-medium text-amber-700">
                          <Clock className="w-3.5 h-3.5 shrink-0" />
                          <span>แบ่งชำระ</span>
                        </span>
                      )}
                    </td>
                    <td className="py-3 px-4 whitespace-nowrap text-right">
                      <div className="inline-flex items-center justify-end gap-1.5">
                        <button
                          type="button"
                          onClick={() => onViewBooking(b)}
                          title="ดูเลขที่การจองและสลิป"
                          className="p-1.5 text-zinc-600 hover:text-zinc-900 hover:bg-zinc-100 rounded-md transition-colors cursor-pointer"
                        >
                          <Eye className="w-4 h-4" />
                        </button>
                        {b.remainingAmount > 0 && (
                          <button
                            type="button"
                            onClick={() => openInstallmentModal(b)}
                            title="เพิ่มยอดแบ่งชำระงวดถัดไป"
                            className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-amber-900 bg-amber-50 border border-amber-200 hover:bg-amber-100 rounded-md transition-colors cursor-pointer"
                          >
                            <PlusCircle className="w-3 h-3" />
                            <span>ชำระเพิ่ม</span>
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => setConfirmAction({ type: 'delete', booking: b })}
                          title="ยกเลิก / ลบการจอง"
                          className="p-1.5 text-zinc-400 hover:text-red-600 hover:bg-red-50 rounded-md transition-colors cursor-pointer"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Installment Payment Modal */}
      {installmentTarget && (
        <div
          className="fixed inset-0 z-40 flex items-center justify-center bg-zinc-950/50 backdrop-blur-[2px] p-4"
          role="dialog"
          aria-modal="true"
        >
          <form
            onSubmit={handleInstallmentFormSubmit}
            className="w-full max-w-md bg-white border border-zinc-200 rounded-xl shadow-lg overflow-hidden"
          >
            <div className="px-6 py-4 border-b border-zinc-200">
              <h3 className="text-base font-semibold text-zinc-900">
                บันทึกการแบ่งชำระงวดถัดไป
              </h3>
              <p className="text-xs text-zinc-500 mt-0.5">
                {installmentTarget.bookingCode} · {installmentTarget.customerName}
              </p>
            </div>
            <div className="p-6 space-y-4 text-sm">
              <div className="p-3.5 rounded-lg bg-zinc-50 border border-zinc-200 space-y-1 text-xs">
                <div className="flex justify-between">
                  <span className="text-zinc-500">ยอดรวมทั้งหมด</span>
                  <span className="font-mono tabular-nums font-medium">
                    {formatTHB(installmentTarget.totalAmount)} บาท
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-zinc-500">ชำระแล้ว</span>
                  <span className="font-mono tabular-nums text-emerald-700 font-medium">
                    {formatTHB(installmentTarget.paidAmount)} บาท
                  </span>
                </div>
                <div className="flex justify-between pt-1 border-t border-zinc-200 font-semibold">
                  <span className="text-zinc-700">ยอดคงเหลือ</span>
                  <span className="font-mono tabular-nums text-amber-700">
                    {formatTHB(installmentTarget.remainingAmount)} บาท
                  </span>
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-zinc-700 mb-1.5">
                  ยอดเงินที่โอนชำระงวดนี้ (บาท)
                </label>
                <input
                  type="number"
                  min={1}
                  max={installmentTarget.remainingAmount}
                  value={installmentAmount}
                  onChange={(e) => setInstallmentAmount(e.target.value)}
                  className="w-full px-3.5 py-2 text-sm font-mono tabular-nums border border-zinc-300 rounded-lg focus:outline-none focus:border-emerald-600"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-zinc-700 mb-1.5">
                  แนบสลิปการโอนเงินงวดนี้ <span className="text-red-600">*</span>
                </label>
                <input
                  ref={installmentFileRef}
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={(e) => handleInstallmentFileChange(e.target.files?.[0])}
                />
                {!installmentSlipUrl ? (
                  <button
                    type="button"
                    onClick={() => installmentFileRef.current?.click()}
                    className="w-full py-4 border border-dashed border-zinc-300 hover:border-emerald-600 rounded-lg text-xs text-zinc-600 hover:text-emerald-700 transition-colors cursor-pointer"
                  >
                    คลิกเพื่อเลือกรูปสลิปงวดถัดไป
                  </button>
                ) : (
                  <div className="flex items-center gap-3 p-2.5 border border-emerald-200 bg-emerald-50/40 rounded-lg">
                    <img
                      src={installmentSlipUrl}
                      alt="สลิปงวดถัดไป"
                      className="w-12 h-14 object-cover rounded border border-zinc-200"
                    />
                    <div className="flex-1 min-w-0 text-xs text-zinc-700 truncate">
                      {installmentSlipName}
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setInstallmentSlipUrl('');
                        setInstallmentSlipName('');
                      }}
                      className="text-xs text-red-600 hover:underline cursor-pointer"
                    >
                      เปลี่ยน
                    </button>
                  </div>
                )}
              </div>

              {installmentError && (
                <div className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg p-2.5">
                  {installmentError}
                </div>
              )}
            </div>
            <div className="px-6 py-4 bg-zinc-50 border-t border-zinc-200 flex justify-end gap-2.5">
              <button
                type="button"
                onClick={() => setInstallmentTarget(null)}
                className="px-4 py-2 text-xs font-medium text-zinc-700 bg-white border border-zinc-300 rounded-lg hover:bg-zinc-100 cursor-pointer"
              >
                ยกเลิก
              </button>
              <button
                type="submit"
                className="px-4 py-2 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg cursor-pointer"
              >
                บันทึกการชำระเงิน
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Mandatory Explicit Confirmation Dialog for Workspace Mutations/Deletions */}
      <ConfirmDialog
        open={Boolean(confirmAction)}
        variant={confirmAction?.type === 'delete' ? 'danger' : 'primary'}
        title={
          confirmAction?.type === 'delete'
            ? 'ยืนยันการลบรายการจอง?'
            : confirmAction?.type === 'setupTabs'
            ? 'ยืนยันการสร้างแท็บใน Google Sheets?'
            : 'ยืนยันการอัปเดตยอดชำระเงิน?'
        }
        description={
          confirmAction?.type === 'delete'
            ? `คุณต้องการลบรายการจอง ${confirmAction.booking.bookingCode} (${confirmAction.booking.customerName}) ใช่หรือไม่? การกระทำนี้ไม่สามารถย้อนกลับได้`
            : confirmAction?.type === 'setupTabs'
            ? `ต้องการเพิ่มแท็บ "รายการจอง" (พร้อมหัวตาราง) และ "สรุปผลตาม Zone" (พร้อมสูตรคำนวณ) ลงในไฟล์ "${sheetConnection?.spreadsheetTitle || ''}" ใช่หรือไม่?`
            : confirmAction?.type === 'installment'
            ? `ยืนยันการบันทึกยอดชำระเพิ่มเติมจำนวน ${formatTHB(confirmAction.addedAmount)} บาท สำหรับเลขที่การจอง ${confirmAction.booking.bookingCode}`
            : ''
        }
        details={
          confirmAction?.type === 'delete'
            ? [
                confirmAction.booking.syncedToSheet && sheetConnection
                  ? `ลบแถวข้อมูลออกจาก Google Sheet "${sheetConnection.spreadsheetTitle}"`
                  : 'ลบข้อมูลออกจากรายการในแอป',
                confirmAction.booking.calendarEventId
                  ? 'ลบนัดหมายออกจาก Google Calendar'
                  : 'ไม่มีนัดหมายที่ต้องลบใน Google Calendar',
              ]
            : confirmAction?.type === 'setupTabs'
            ? [
                'เพิ่มแท็บ "รายการจอง" สำหรับเก็บข้อมูลลูกค้าและลิงก์สลิป',
                'เพิ่มแท็บ "สรุปผลตาม Zone" พร้อมสูตรนับจำนวนและรวมยอดเงินอัตโนมัติ',
                'ไม่ลบหรือแก้ไขข้อมูลเดิมที่มีอยู่ในแท็บอื่นของคุณ',
              ]
            : confirmAction?.type === 'installment'
            ? [
                `ยอดชำระรวมใหม่: ${formatTHB(
                  confirmAction.booking.paidAmount + confirmAction.addedAmount
                )} / ${formatTHB(confirmAction.booking.totalAmount)} บาท`,
                `สถานะใหม่: ${
                  confirmAction.booking.paidAmount + confirmAction.addedAmount >=
                  confirmAction.booking.totalAmount
                    ? 'ชำระครบแล้ว'
                    : 'แบ่งชำระ'
                }`,
                sheetConnection && confirmAction.booking.syncedToSheet
                  ? `อัปเดตข้อมูลใน Google Sheet "${sheetConnection.spreadsheetTitle}"`
                  : 'บันทึกยอดชำระในแอป',
                confirmAction.booking.calendarEventId
                  ? 'อัปเดตรายละเอียดสถานะการชำระใน Google Calendar'
                  : 'อัปเดตสลิปหลักฐานการชำระ',
              ]
            : []
        }
        confirmLabel={
          confirmAction?.type === 'delete'
            ? 'ยืนยันการลบ'
            : confirmAction?.type === 'setupTabs'
            ? 'สร้างแท็บเลย'
            : 'ยืนยันการอัปเดต'
        }
        isLoading={isSyncing}
        onConfirm={handleExecuteConfirmedAction}
        onCancel={() => setConfirmAction(null)}
      />
    </div>
  );
};
