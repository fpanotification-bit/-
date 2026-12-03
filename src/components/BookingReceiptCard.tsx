import React, { useState } from 'react';
import {
  Camera,
  Check,
  Copy,
  Download,
  ExternalLink,
  PlusCircle,
  Sheet,
  Calendar,
} from 'lucide-react';
import { BookingRecord } from '../types/booking';
import { formatDateThai, formatTHB } from '../utils/bookingRules';

interface BookingReceiptCardProps {
  booking: BookingRecord;
  spreadsheetUrl?: string;
  onNewBooking: () => void;
  onGoToSummary: () => void;
}

function downloadTicketPng(booking: BookingRecord) {
  const canvas = document.createElement('canvas');
  canvas.width = 960;
  canvas.height = 680;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  ctx.fillStyle = '#fafafa';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  ctx.fillStyle = '#ffffff';
  ctx.strokeStyle = '#d4d4d8';
  ctx.lineWidth = 2;
  ctx.fillRect(40, 40, 880, 600);
  ctx.strokeRect(40, 40, 880, 600);

  ctx.fillStyle = '#047857';
  ctx.fillRect(40, 40, 880, 120);

  ctx.fillStyle = '#d1fae5';
  ctx.font = '600 18px sans-serif';
  ctx.fillText('TableZone · หลักฐานยืนยันการจองโต๊ะ', 80, 84);

  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 38px monospace';
  ctx.fillText(booking.bookingCode, 80, 134);

  ctx.fillStyle = '#fef3c7';
  ctx.fillRect(80, 185, 800, 56);
  ctx.fillStyle = '#78350f';
  ctx.font = 'bold 20px sans-serif';
  ctx.fillText('กรุณาเก็บภาพหลักฐานนี้ไว้แสดงต่อพนักงานในวันเข้าใช้บริการ', 104, 220);

  const rows: [string, string][] = [
    ['ชื่อผู้จอง', booking.customerName],
    ['เบอร์โทรศัพท์', booking.phoneNumber],
    ['วันที่และเวลาจอง', `${formatDateThai(booking.bookingDate)} · เวลา ${booking.bookingTime} น.`],
    ['Zone ที่จอง', booking.zone],
    ['จำนวนผู้เข้าใช้บริการ', `${booking.guestCount} คน (${booking.ticketCount} ตั๋ว × 300 บาท)`],
    ['ยอดรวมทั้งหมด', `${formatTHB(booking.totalAmount)} บาท`],
    ['ชำระแล้ว / คงเหลือ', `${formatTHB(booking.paidAmount)} บาท / คงเหลือ ${formatTHB(booking.remainingAmount)} บาท`],
    ['สถานะการชำระเงิน', booking.paymentStatus],
  ];

  let y = 290;
  rows.forEach(([label, val]) => {
    ctx.fillStyle = '#71717a';
    ctx.font = '500 18px sans-serif';
    ctx.fillText(label, 80, y);

    ctx.fillStyle = '#18181b';
    ctx.font = 'bold 20px sans-serif';
    ctx.fillText(val, 350, y);

    ctx.strokeStyle = '#f4f4f5';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(80, y + 14);
    ctx.lineTo(880, y + 14);
    ctx.stroke();
    y += 42;
  });

  const link = document.createElement('a');
  link.download = `${booking.bookingCode}.png`;
  link.href = canvas.toDataURL('image/png');
  link.click();
}

export const BookingReceiptCard: React.FC<BookingReceiptCardProps> = ({
  booking,
  spreadsheetUrl,
  onNewBooking,
  onGoToSummary,
}) => {
  const [copied, setCopied] = useState(false);

  const handleCopyCode = async () => {
    try {
      await navigator.clipboard.writeText(booking.bookingCode);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // ignore clipboard errors
    }
  };

  const latestSlip = booking.slips[booking.slips.length - 1];
  const slipPreviewSrc = latestSlip?.previewDataUrl;

  return (
    <div className="max-w-3xl mx-auto space-y-6">
      <div className="bg-white border border-zinc-200 rounded-xl overflow-hidden shadow-sm">
        <div className="bg-emerald-700 text-white px-6 py-6 sm:px-8">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <div className="text-xs font-medium text-emerald-100">
                ยืนยันการแนบสลิปและบันทึกการจองสำเร็จ
              </div>
              <div className="mt-1.5 text-xs text-emerald-100">เลขที่การจอง (Booking No.)</div>
              <div className="mt-1 font-mono text-2xl sm:text-3xl font-bold tracking-tight tabular-nums text-white">
                {booking.bookingCode}
              </div>
            </div>
            <button
              type="button"
              onClick={handleCopyCode}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium bg-white/15 hover:bg-white/25 text-white rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
              <span>{copied ? 'คัดลอกแล้ว' : 'คัดลอกเลขที่การจอง'}</span>
            </button>
          </div>
        </div>

        <div className="px-6 py-4 sm:px-8 bg-amber-50 border-b border-amber-200 flex items-start gap-3">
          <div className="p-2 rounded-lg bg-amber-100 text-amber-800 shrink-0">
            <Camera className="w-5 h-5" />
          </div>
          <div>
            <h2 className="text-sm font-semibold text-amber-950">
              แจ้งลูกค้า: กรุณาแคปหน้าจอ (Screenshot) เลขที่การจองนี้เก็บไว้
            </h2>
            <p className="text-xs text-amber-900 mt-0.5 leading-relaxed">
              โปรดบันทึกภาพหน้าจอที่มีเลขที่การจอง <span className="font-mono font-bold">{booking.bookingCode}</span> เพื่อใช้ยืนยันสิทธิ์เข้าใช้บริการ {booking.zone} ในวันที่ {formatDateThai(booking.bookingDate)} เวลา {booking.bookingTime} น.
            </p>
          </div>
        </div>

        <div className="p-6 sm:p-8 grid grid-cols-1 md:grid-cols-12 gap-6">
          <div className="md:col-span-8 space-y-3 text-sm">
            <div className="grid grid-cols-2 py-2 border-b border-zinc-100">
              <span className="text-zinc-500">ชื่อผู้จอง</span>
              <span className="font-semibold text-zinc-900 text-right">{booking.customerName}</span>
            </div>
            <div className="grid grid-cols-2 py-2 border-b border-zinc-100">
              <span className="text-zinc-500">เบอร์โทรศัพท์</span>
              <span className="font-mono tabular-nums font-medium text-zinc-900 text-right">
                {booking.phoneNumber}
              </span>
            </div>
            <div className="grid grid-cols-2 py-2 border-b border-zinc-100">
              <span className="text-zinc-500">วันที่จอง / เวลา</span>
              <span className="font-medium text-zinc-900 text-right">
                {formatDateThai(booking.bookingDate)} · {booking.bookingTime} น.
              </span>
            </div>
            <div className="grid grid-cols-2 py-2 border-b border-zinc-100">
              <span className="text-zinc-500">Zone ที่จอง</span>
              <span className="font-semibold text-emerald-700 text-right">
                {booking.zone}
              </span>
            </div>
            <div className="grid grid-cols-2 py-2 border-b border-zinc-100">
              <span className="text-zinc-500">จำนวนผู้เข้าใช้บริการ</span>
              <span className="font-mono tabular-nums text-zinc-900 text-right">
                {booking.guestCount} คน ({booking.ticketCount} ตั๋ว × 300 บาท)
              </span>
            </div>
            <div className="grid grid-cols-2 py-2 border-b border-zinc-100">
              <span className="text-zinc-500">ยอดรวมค่าตั๋ว</span>
              <span className="font-mono font-semibold tabular-nums text-zinc-900 text-right">
                {formatTHB(booking.totalAmount)} บาท
              </span>
            </div>
            <div className="grid grid-cols-2 py-2 border-b border-zinc-100">
              <span className="text-zinc-500">ชำระแล้ว</span>
              <span className="font-mono font-semibold tabular-nums text-emerald-700 text-right">
                {formatTHB(booking.paidAmount)} บาท
              </span>
            </div>
            <div className="grid grid-cols-2 py-2 border-b border-zinc-100">
              <span className="text-zinc-500">ยอดคงเหลือ</span>
              <span
                className={`font-mono font-semibold tabular-nums text-right ${
                  booking.remainingAmount > 0 ? 'text-amber-700' : 'text-zinc-900'
                }`}
              >
                {formatTHB(booking.remainingAmount)} บาท
              </span>
            </div>
            <div className="grid grid-cols-2 py-2">
              <span className="text-zinc-500">สถานะการชำระเงิน</span>
              <span
                className={`font-semibold text-right ${
                  booking.paymentStatus === 'ชำระครบแล้ว'
                    ? 'text-emerald-700'
                    : 'text-amber-700'
                }`}
              >
                {booking.paymentStatus}
              </span>
            </div>
          </div>

          <div className="md:col-span-4 flex flex-col justify-between gap-4">
            <div className="border border-zinc-200 rounded-lg p-3 bg-zinc-50">
              <div className="text-xs font-medium text-zinc-700 mb-2">
                สลิปการโอนเงินที่แนบ
              </div>
              {slipPreviewSrc ? (
                <img
                  src={slipPreviewSrc}
                  alt={`สลิปการจอง ${booking.bookingCode}`}
                  className="w-full max-h-56 object-contain rounded border border-zinc-200 bg-white"
                />
              ) : latestSlip?.driveUrl ? (
                <a
                  href={latestSlip.driveUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-700 hover:underline"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                  <span>เปิดดูสลิปใน Google Drive</span>
                </a>
              ) : (
                <div className="py-8 text-center text-xs text-zinc-500">
                  แนบสลิปเรียบร้อยแล้ว
                </div>
              )}
            </div>

            <div className="border border-zinc-200 rounded-lg p-3 space-y-2 text-xs">
              <div className="flex items-center justify-between text-zinc-700">
                <span className="inline-flex items-center gap-1.5">
                  <Sheet className="w-3.5 h-3.5 text-zinc-500" />
                  <span>สถานะบันทึกข้อมูล</span>
                </span>
                <span className="text-emerald-700 font-medium">
                  {booking.syncedToSheet ? 'ซิงค์ Google Sheets แล้ว' : 'บันทึกในระบบร้านแล้ว'}
                </span>
              </div>
              {booking.syncedToCalendar && (
                <div className="flex items-center justify-between text-zinc-700">
                  <span className="inline-flex items-center gap-1.5">
                    <Calendar className="w-3.5 h-3.5 text-zinc-500" />
                    <span>Google Calendar</span>
                  </span>
                  <span className="text-emerald-700 font-medium">ลงปฏิทินแล้ว</span>
                </div>
              )}
              {spreadsheetUrl && booking.syncedToSheet && (
                <a
                  href={spreadsheetUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 text-emerald-700 hover:underline pt-1"
                >
                  <span>เปิดดูใน Google Sheets</span>
                  <ExternalLink className="w-3 h-3" />
                </a>
              )}
            </div>
          </div>
        </div>

        <div className="px-6 py-4 sm:px-8 bg-zinc-50 border-t border-zinc-200 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={() => downloadTicketPng(booking)}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-zinc-800 bg-white border border-zinc-300 rounded-lg hover:bg-zinc-100 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              <span>บันทึกภาพบัตรจอง (PNG)</span>
            </button>
            <button
              type="button"
              onClick={onGoToSummary}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-zinc-800 bg-white border border-zinc-300 rounded-lg hover:bg-zinc-100 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Sheet className="w-3.5 h-3.5" />
              <span>ดูตารางสรุปผล & Google Sheets</span>
            </button>
          </div>
          <button
            type="button"
            onClick={onNewBooking}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <PlusCircle className="w-3.5 h-3.5" />
            <span>จองโต๊ะรายการใหม่</span>
          </button>
        </div>
      </div>
    </div>
  );
};
