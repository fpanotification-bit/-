import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Calendar,
  CheckCircle2,
  Clock,
  CreditCard,
  ImagePlus,
  Minus,
  Plus,
  Receipt,
  Trash2,
  Users,
} from 'lucide-react';
import { BookingRecord, PaymentMode, ZoneId } from '../types/booking';
import {
  TICKET_PRICE_THB,
  TIME_SLOTS,
  ZONE_RULES,
  calculateBookingPricing,
  formatTHB,
  generateBookingCode,
  getTodayIsoDate,
  getZoneForGuests,
} from '../utils/bookingRules';
import { ZoneFloorPlan } from './ZoneFloorPlan';

interface BookingFormProps {
  bookings: BookingRecord[];
  isSubmitting: boolean;
  isGoogleConnected: boolean;
  hasSheetConnected: boolean;
  onSubmitBooking: (payload: {
    bookingCode: string;
    customerName: string;
    phoneNumber: string;
    guestCount: number;
    zone: ZoneId;
    bookingDate: string;
    bookingTime: string;
    paymentMode: PaymentMode;
    paidAmount: number;
    slipDataUrl: string;
    slipFileName: string;
  }) => Promise<void>;
}

async function compressImageToDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('ไม่สามารถอ่านไฟล์สลิปได้'));
    reader.onload = () => {
      const result = reader.result as string;
      const img = new Image();
      img.onload = () => {
        const maxDim = 1200;
        let { width, height } = img;
        if (width > maxDim || height > maxDim) {
          const ratio = Math.min(maxDim / width, maxDim / height);
          width = Math.round(width * ratio);
          height = Math.round(height * ratio);
        }
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(result);
          return;
        }
        ctx.drawImage(img, 0, 0, width, height);
        resolve(canvas.toDataURL('image/jpeg', 0.82));
      };
      img.onerror = () => resolve(result);
      img.src = result;
    };
    reader.readAsDataURL(file);
  });
}

export const BookingForm: React.FC<BookingFormProps> = ({
  bookings,
  isSubmitting,
  isGoogleConnected,
  hasSheetConnected,
  onSubmitBooking,
}) => {
  const [customerName, setCustomerName] = useState('');
  const [phoneNumber, setPhoneNumber] = useState('');
  const [guestCount, setGuestCount] = useState<number>(2);
  const [bookingDate, setBookingDate] = useState<string>(getTodayIsoDate());
  const [bookingTime, setBookingTime] = useState<string>('19:00');
  const [paymentMode, setPaymentMode] = useState<PaymentMode>('full');
  const [customSplitAmount, setCustomSplitAmount] = useState<string>('300');
  const [slipDataUrl, setSlipDataUrl] = useState<string>('');
  const [slipFileName, setSlipFileName] = useState<string>('');
  const [previewBookingCode, setPreviewBookingCode] = useState<string>('');
  const [formError, setFormError] = useState<string>('');
  const fileInputRef = useRef<HTMLInputElement>(null);

  const activeZone = useMemo(() => getZoneForGuests(guestCount), [guestCount]);
  const zoneRule = ZONE_RULES[activeZone];

  useEffect(() => {
    const total = Math.max(1, guestCount) * TICKET_PRICE_THB;
    const half = Math.max(100, Math.round((total * 0.5) / 50) * 50);
    setCustomSplitAmount(String(Math.min(total - 1 > 0 ? total - 1 : total, half)));
  }, [guestCount]);

  useEffect(() => {
    if (slipDataUrl) {
      setPreviewBookingCode((prev) =>
        prev ? generateBookingCode(activeZone, bookingDate) : prev
      );
    }
  }, [activeZone, bookingDate, slipDataUrl]);

  const pricing = useMemo(() => {
    const parsedSplit = Number(customSplitAmount);
    return calculateBookingPricing(
      guestCount,
      paymentMode,
      Number.isFinite(parsedSplit) ? parsedSplit : undefined
    );
  }, [guestCount, paymentMode, customSplitAmount]);

  const handleFileChange = async (file?: File | null) => {
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      setFormError('กรุณาอัปโหลดไฟล์รูปภาพสลิป (.jpg, .png) เท่านั้น');
      return;
    }
    setFormError('');
    try {
      const compressed = await compressImageToDataUrl(file);
      setSlipDataUrl(compressed);
      setSlipFileName(file.name);
      if (!previewBookingCode) {
        setPreviewBookingCode(generateBookingCode(activeZone, bookingDate));
      }
    } catch {
      setFormError('ไม่สามารถประมวลผลรูปสลิปได้ กรุณาลองเลือกไฟล์ใหม่อีกครั้ง');
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError('');

    const cleanName = customerName.trim();
    const cleanPhone = phoneNumber.trim();
    if (!cleanName) {
      setFormError('กรุณากรอกชื่อผู้จอง');
      return;
    }
    if (!cleanPhone || cleanPhone.replace(/\D/g, '').length < 9) {
      setFormError('กรุณากรอกเบอร์โทรศัพท์ที่ติดต่อได้ (อย่างน้อย 9 หลัก)');
      return;
    }
    if (!bookingDate) {
      setFormError('กรุณาเลือกวันที่จอง');
      return;
    }
    if (paymentMode === 'split' && (pricing.paidAmount <= 0 || pricing.paidAmount >= pricing.totalAmount)) {
      if (pricing.totalAmount > 1) {
        setFormError('สำหรับการแบ่งชำระ กรุณาระบุยอดชำระงวดแรกน้อยกว่ายอดรวมทั้งหมด');
        return;
      }
    }
    if (!slipDataUrl) {
      setFormError('กรุณาแนบสลิปการโอนเงินเพื่อออกเลขที่การจอง');
      return;
    }

    const finalCode = previewBookingCode || generateBookingCode(activeZone, bookingDate);
    await onSubmitBooking({
      bookingCode: finalCode,
      customerName: cleanName,
      phoneNumber: cleanPhone,
      guestCount: Math.max(1, guestCount),
      zone: activeZone,
      bookingDate,
      bookingTime,
      paymentMode,
      paidAmount: pricing.paidAmount,
      slipDataUrl,
      slipFileName: slipFileName || `${finalCode}-slip.jpg`,
    });

    setCustomerName('');
    setPhoneNumber('');
    setSlipDataUrl('');
    setSlipFileName('');
    setPreviewBookingCode('');
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
      {/* Left 7 columns: Booking Form */}
      <form
        onSubmit={handleSubmit}
        className="lg:col-span-7 bg-white border border-zinc-200 rounded-xl overflow-hidden"
      >
        <div className="px-6 py-5 border-b border-zinc-200 flex items-center justify-between gap-4">
          <div>
            <h1 className="text-xl font-semibold text-zinc-900">
              จองโต๊ะและคำนวณค่าบริการ
            </h1>
            <p className="text-sm text-zinc-500 mt-0.5">
              จัดสรร Zone อัตโนมัติตามจำนวนผู้เข้าใช้บริการ · 1 คน = 1 ตั๋ว ({TICKET_PRICE_THB} บาท)
            </p>
          </div>
          <div className="text-right hidden sm:block">
            <div className="text-xs text-zinc-500">อัตราค่าตั๋ว</div>
            <div className="text-sm font-mono font-semibold tabular-nums text-zinc-900">
              {TICKET_PRICE_THB} บาท / คน
            </div>
          </div>
        </div>

        <div className="p-6 space-y-6">
          {/* 1. Customer Details */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label
                htmlFor="customerName"
                className="block text-sm font-medium text-zinc-800 mb-1.5"
              >
                ชื่อผู้จอง <span className="text-red-600">*</span>
              </label>
              <input
                id="customerName"
                type="text"
                required
                value={customerName}
                onChange={(e) => setCustomerName(e.target.value)}
                placeholder="เช่น คุณสมชาย ใจดี"
                className="w-full px-3.5 py-2.5 text-sm bg-white border border-zinc-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-600/20 focus:border-emerald-600 transition-colors"
              />
            </div>

            <div>
              <label
                htmlFor="phoneNumber"
                className="block text-sm font-medium text-zinc-800 mb-1.5"
              >
                เบอร์โทรศัพท์ <span className="text-red-600">*</span>
              </label>
              <input
                id="phoneNumber"
                type="tel"
                required
                value={phoneNumber}
                onChange={(e) => setPhoneNumber(e.target.value)}
                placeholder="081-234-5678"
                className="w-full px-3.5 py-2.5 text-sm font-mono tabular-nums bg-white border border-zinc-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-600/20 focus:border-emerald-600 transition-colors"
              />
            </div>
          </div>

          {/* 2. Guest Count + Auto Zone */}
          <div className="pt-4 border-t border-zinc-100">
            <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
              <label
                htmlFor="guestCount"
                className="text-sm font-medium text-zinc-800 flex items-center gap-2"
              >
                <Users className="w-4 h-4 text-zinc-500" />
                <span>จำนวนผู้เข้าใช้บริการ (คน)</span>
              </label>
              <div className="text-xs text-zinc-500">
                1 คน = Zone 1 · 2–3 คน = Zone 2 · ≥ 4 คน = Zone 3
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <div className="inline-flex items-center border border-zinc-300 rounded-lg overflow-hidden bg-white">
                <button
                  type="button"
                  aria-label="ลดจำนวนคน"
                  onClick={() => setGuestCount((g) => Math.max(1, g - 1))}
                  className="px-3 py-2.5 text-zinc-700 hover:bg-zinc-100 transition-colors cursor-pointer"
                >
                  <Minus className="w-4 h-4" />
                </button>
                <input
                  id="guestCount"
                  type="number"
                  min={1}
                  max={50}
                  value={guestCount}
                  onChange={(e) =>
                    setGuestCount(Math.max(1, Math.min(50, Number(e.target.value) || 1)))
                  }
                  className="w-16 text-center font-mono text-sm font-semibold tabular-nums py-2 border-x border-zinc-200 focus:outline-none"
                />
                <button
                  type="button"
                  aria-label="เพิ่มจำนวนคน"
                  onClick={() => setGuestCount((g) => Math.min(50, g + 1))}
                  className="px-3 py-2.5 text-zinc-700 hover:bg-zinc-100 transition-colors cursor-pointer"
                >
                  <Plus className="w-4 h-4" />
                </button>
              </div>

              <div className="flex items-center gap-1.5 flex-wrap">
                {[1, 2, 3, 4, 6, 8].map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => setGuestCount(preset)}
                    className={`px-3 py-2 text-xs font-mono font-medium rounded-lg border transition-colors cursor-pointer whitespace-nowrap ${
                      guestCount === preset
                        ? 'bg-zinc-900 border-zinc-900 text-white'
                        : 'bg-white border-zinc-200 text-zinc-700 hover:border-zinc-400'
                    }`}
                  >
                    {preset} คน
                  </button>
                ))}
              </div>
            </div>

            {/* Auto-Assigned Zone Readout */}
            <div className="mt-4 p-4 rounded-lg bg-zinc-50 border border-zinc-200 flex flex-wrap items-center justify-between gap-4">
              <div>
                <div className="text-xs text-zinc-500">Zone ที่ระบบจัดให้อัตโนมัติ</div>
                <div className="text-base font-semibold text-zinc-900 mt-0.5">
                  {zoneRule.label}
                </div>
                <div className="text-xs text-zinc-600 mt-0.5">{zoneRule.subtitle}</div>
              </div>
              <div className="text-right">
                <div className="text-xs text-zinc-500">จำนวนตั๋ว</div>
                <div className="text-base font-mono font-bold tabular-nums text-emerald-700 mt-0.5">
                  {pricing.ticketCount} ตั๋ว
                </div>
              </div>
            </div>
          </div>

          {/* 3. Date & Time */}
          <div className="pt-4 border-t border-zinc-100 grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label
                htmlFor="bookingDate"
                className="block text-sm font-medium text-zinc-800 mb-1.5"
              >
                <span className="inline-flex items-center gap-1.5">
                  <Calendar className="w-4 h-4 text-zinc-500" />
                  วันที่จอง
                </span>
              </label>
              <input
                id="bookingDate"
                type="date"
                required
                value={bookingDate}
                onChange={(e) => setBookingDate(e.target.value)}
                className="w-full px-3.5 py-2.5 text-sm font-mono tabular-nums bg-white border border-zinc-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-600/20 focus:border-emerald-600"
              />
            </div>

            <div>
              <label
                htmlFor="bookingTime"
                className="block text-sm font-medium text-zinc-800 mb-1.5"
              >
                <span className="inline-flex items-center gap-1.5">
                  <Clock className="w-4 h-4 text-zinc-500" />
                  เวลาเข้าใช้บริการ
                </span>
              </label>
              <select
                id="bookingTime"
                value={bookingTime}
                onChange={(e) => setBookingTime(e.target.value)}
                className="w-full px-3.5 py-2.5 text-sm font-mono tabular-nums bg-white border border-zinc-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-600/20 focus:border-emerald-600"
              >
                {TIME_SLOTS.map((slot) => (
                  <option key={slot} value={slot}>
                    {slot} น.
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* 4. Payment Mode (Full vs Split) */}
          <div className="pt-4 border-t border-zinc-100 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-sm font-medium text-zinc-800 flex items-center gap-1.5">
                <CreditCard className="w-4 h-4 text-zinc-500" />
                <span>รูปแบบการชำระเงิน</span>
              </div>
              <div className="inline-flex p-1 bg-zinc-100 rounded-lg border border-zinc-200">
                <button
                  type="button"
                  onClick={() => setPaymentMode('full')}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                    paymentMode === 'full'
                      ? 'bg-white text-zinc-900 shadow-sm'
                      : 'text-zinc-600 hover:text-zinc-900'
                  }`}
                >
                  ชำระเต็มจำนวน
                </button>
                <button
                  type="button"
                  onClick={() => setPaymentMode('split')}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                    paymentMode === 'split'
                      ? 'bg-white text-zinc-900 shadow-sm'
                      : 'text-zinc-600 hover:text-zinc-900'
                  }`}
                >
                  แบ่งชำระ (มัดจำ)
                </button>
              </div>
            </div>

            {paymentMode === 'split' && (
              <div className="p-4 rounded-lg bg-amber-50/70 border border-amber-200 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label
                    htmlFor="splitAmount"
                    className="text-xs font-medium text-amber-950"
                  >
                    ระบุยอดเงินที่โอนชำระงวดแรก (บาท)
                  </label>
                  <div className="flex items-center gap-1.5">
                    {[
                      { label: 'มัดจำ 50%', pct: 0.5 },
                      { label: 'มัดจำ 30%', pct: 0.3 },
                    ].map((preset) => {
                      const val = Math.max(
                        100,
                        Math.round((pricing.totalAmount * preset.pct) / 50) * 50
                      );
                      return (
                        <button
                          key={preset.label}
                          type="button"
                          onClick={() => setCustomSplitAmount(String(Math.min(pricing.totalAmount - 1, val)))}
                          className="px-2.5 py-1 text-xs font-medium bg-white border border-amber-300 text-amber-900 rounded-md hover:bg-amber-100/60 transition-colors cursor-pointer whitespace-nowrap"
                        >
                          {preset.label}
                        </button>
                      );
                    })}
                  </div>
                </div>
                <input
                  id="splitAmount"
                  type="number"
                  min={1}
                  max={Math.max(1, pricing.totalAmount - 1)}
                  value={customSplitAmount}
                  onChange={(e) => setCustomSplitAmount(e.target.value)}
                  className="w-full px-3.5 py-2 text-sm font-mono tabular-nums bg-white border border-amber-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-amber-500/20 focus:border-amber-600"
                />
                <p className="text-xs text-amber-900">
                  ยอดคงเหลือ <span className="font-mono font-semibold tabular-nums">{formatTHB(pricing.remainingAmount)} บาท</span> สามารถชำระเพิ่มภายหลังหรือหน้างานได้
                </p>
              </div>
            )}

            {/* Automatic Calculation Summary Box */}
            <div className="p-4 rounded-lg border border-zinc-200 bg-zinc-50 space-y-2 text-sm">
              <div className="flex items-center justify-between text-zinc-600">
                <span>
                  ค่าตั๋วเข้าใช้บริการ ({pricing.ticketCount} ตั๋ว × {TICKET_PRICE_THB} บาท)
                </span>
                <span className="font-mono tabular-nums text-zinc-900">
                  {formatTHB(pricing.totalAmount)} บาท
                </span>
              </div>
              <div className="flex items-center justify-between text-zinc-600">
                <span>ยอดโอนชำระครั้งนี้</span>
                <span className="font-mono font-semibold tabular-nums text-emerald-700">
                  {formatTHB(pricing.paidAmount)} บาท
                </span>
              </div>
              <div className="pt-2 border-t border-zinc-200 flex items-center justify-between font-semibold text-zinc-900">
                <span>ยอดคงเหลือ</span>
                <span
                  className={`font-mono tabular-nums ${
                    pricing.remainingAmount > 0 ? 'text-amber-700' : 'text-zinc-900'
                  }`}
                >
                  {formatTHB(pricing.remainingAmount)} บาท
                </span>
              </div>
            </div>
          </div>

          {/* 5. Slip Attachment */}
          <div className="pt-4 border-t border-zinc-100 space-y-3">
            <div className="flex items-center justify-between">
              <label className="text-sm font-medium text-zinc-800 flex items-center gap-1.5">
                <Receipt className="w-4 h-4 text-zinc-500" />
                <span>แนบสลิปการโอนเงิน</span>
                <span className="text-red-600">*</span>
              </label>
              <span className="text-xs text-zinc-500">
                แนบสลิปเพื่อรับเลขที่การจอง
              </span>
            </div>

            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              className="hidden"
              onChange={(e) => handleFileChange(e.target.files?.[0])}
            />

            {!slipDataUrl ? (
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="w-full py-8 px-4 border-2 border-dashed border-zinc-300 hover:border-emerald-600 rounded-xl bg-zinc-50/70 hover:bg-emerald-50/30 transition-colors flex flex-col items-center justify-center gap-2 cursor-pointer"
              >
                <div className="p-2.5 rounded-lg bg-white border border-zinc-200 text-zinc-700">
                  <ImagePlus className="w-5 h-5" />
                </div>
                <div className="text-sm font-medium text-zinc-800">
                  คลิกเพื่อเลือกรูปสลิปการโอนเงิน
                </div>
                <div className="text-xs text-zinc-500">
                  รองรับไฟล์ JPG, PNG · ยอดที่ต้องโอน {formatTHB(pricing.paidAmount)} บาท
                </div>
              </button>
            ) : (
              <div className="p-4 border border-emerald-200 bg-emerald-50/40 rounded-xl space-y-3">
                <div className="flex items-start gap-4">
                  <img
                    src={slipDataUrl}
                    alt="ตัวอย่างสลิปการโอนเงิน"
                    className="w-20 h-24 object-cover rounded-lg border border-zinc-200 bg-white shrink-0"
                  />
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-1.5 text-xs font-semibold text-emerald-800">
                      <CheckCircle2 className="w-4 h-4 shrink-0" />
                      <span>แนบสลิปเรียบร้อยแล้ว</span>
                    </div>
                    <div className="text-xs text-zinc-600 truncate mt-1">
                      {slipFileName}
                    </div>
                    <div className="mt-2.5 p-2.5 rounded-lg bg-white border border-emerald-200">
                      <div className="text-[11px] text-zinc-500">
                        เลขที่การจองของคุณ (เตรียมแคปหน้าจอหลังยืนยัน)
                      </div>
                      <div className="font-mono text-sm font-bold tabular-nums text-zinc-900 mt-0.5">
                        {previewBookingCode}
                      </div>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setSlipDataUrl('');
                      setSlipFileName('');
                      setPreviewBookingCode('');
                      if (fileInputRef.current) fileInputRef.current.value = '';
                    }}
                    title="ลบสลิป"
                    className="p-1.5 text-zinc-400 hover:text-red-600 rounded-md transition-colors cursor-pointer"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>
            )}
          </div>

          {formError && (
            <div
              role="alert"
              className="p-3.5 rounded-lg bg-red-50 border border-red-200 text-xs font-medium text-red-800"
            >
              {formError}
            </div>
          )}

          {/* Zero-login customer notice */}
          <div className="text-xs text-zinc-500 flex flex-wrap items-center justify-between gap-2 pt-1">
            <span>
              ลูกค้าไม่ต้องเข้าสู่ระบบหรือใช้ Gmail · กรอกข้อมูลและแนบสลิปเพื่อรับเลขที่การจองได้ทันที
              {isGoogleConnected && hasSheetConnected
                ? ' (เชื่อมต่อการซิงค์ Google Sheets อัตโนมัติแล้ว)'
                : ''}
            </span>
          </div>

          <button
            type="submit"
            disabled={isSubmitting}
            className="w-full py-3 px-6 text-sm font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg transition-colors cursor-pointer disabled:opacity-60"
          >
            {isSubmitting
              ? 'กำลังบันทึกการจองและส่งข้อมูล...'
              : 'ยืนยันการจองและแสดงเลขที่การจอง'}
          </button>
        </div>
      </form>

      {/* Right 5 columns: Zone Overview */}
      <div className="lg:col-span-5 space-y-6">
        <ZoneFloorPlan
          activeZone={activeZone}
          selectedDate={bookingDate}
          bookings={bookings}
        />

        <div className="bg-white border border-zinc-200 rounded-xl p-5 space-y-3">
          <h3 className="text-sm font-semibold text-zinc-900">
            เงื่อนไขการจัดสรร Zone และการชำระเงิน
          </h3>
          <ul className="space-y-2 text-xs text-zinc-600 leading-relaxed">
            <li className="flex items-start justify-between gap-4 pb-2 border-b border-zinc-100">
              <span>จำนวน 1 คน (1 ตั๋ว)</span>
              <span className="font-semibold text-zinc-900 font-mono">Zone 1 · 300 บาท</span>
            </li>
            <li className="flex items-start justify-between gap-4 pb-2 border-b border-zinc-100">
              <span>จำนวน 2–3 คน (2–3 ตั๋ว)</span>
              <span className="font-semibold text-zinc-900 font-mono">Zone 2 · 600–900 บาท</span>
            </li>
            <li className="flex items-start justify-between gap-4 pb-2 border-b border-zinc-100">
              <span>จำนวน 4 คนขึ้นไป (≥ 4 ตั๋ว)</span>
              <span className="font-semibold text-zinc-900 font-mono">Zone 3 · ≥ 1,200 บาท</span>
            </li>
            <li className="pt-1 text-zinc-500">
              รองรับการแบ่งชำระเงิน (มัดจำบางส่วน) และระบบจะออกเลขที่การจองทันทีหลังแนบสลิปเพื่อให้ลูกค้าแคปหน้าจอเก็บไว้
            </li>
          </ul>
        </div>
      </div>
    </div>
  );
};
