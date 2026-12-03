import React, { useState } from 'react';
import { Search, X } from 'lucide-react';
import { BookingRecord } from '../types/booking';
import { formatDateThai, formatTHB } from '../utils/bookingRules';

interface BookingLookupModalProps {
  open: boolean;
  onClose: () => void;
  onSelectBooking: (booking: BookingRecord) => void;
}

export const BookingLookupModal: React.FC<BookingLookupModalProps> = ({
  open,
  onClose,
  onSelectBooking,
}) => {
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<BookingRecord[] | null>(null);
  const [isSearching, setIsSearching] = useState(false);
  const [error, setError] = useState('');

  if (!open) return null;

  const handleSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = query.trim();
    if (!trimmed) {
      setError('กรุณากรอกเลขที่การจองหรือเบอร์โทรศัพท์');
      return;
    }
    setIsSearching(true);
    setError('');
    try {
      const res = await fetch(`/api/bookings/lookup?q=${encodeURIComponent(trimmed)}`);
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data?.error || 'ค้นหาข้อมูลไม่สำเร็จ');
      }
      setResults(Array.isArray(data.bookings) ? data.bookings : []);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'ค้นหาข้อมูลไม่สำเร็จ');
    } finally {
      setIsSearching(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-zinc-950/50 backdrop-blur-[2px] p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="lookup-modal-title"
    >
      <div className="w-full max-w-lg bg-white border border-zinc-200 rounded-xl shadow-lg overflow-hidden">
        <div className="px-6 py-4 border-b border-zinc-200 flex items-center justify-between gap-4">
          <div>
            <h2 id="lookup-modal-title" className="text-base font-semibold text-zinc-900">
              ตรวจสอบเลขที่การจอง
            </h2>
            <p className="text-xs text-zinc-500 mt-0.5">
              ค้นหาด้วยเลขที่การจองหรือเบอร์โทรศัพท์ (ไม่ต้องเข้าสู่ระบบ)
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="ปิดหน้าต่าง"
            className="p-1.5 text-zinc-400 hover:text-zinc-700 rounded-md cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSearch} className="p-6 space-y-4">
          <div className="flex items-center gap-2">
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-zinc-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="เช่น BK-Z2-261203-1234 หรือ 0812345678"
                className="w-full pl-9 pr-3 py-2.5 text-sm bg-white border border-zinc-300 rounded-lg focus:outline-none focus:border-emerald-600"
              />
            </div>
            <button
              type="submit"
              disabled={isSearching}
              className="px-4 py-2.5 text-sm font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-60"
            >
              {isSearching ? 'กำลังค้นหา...' : 'ค้นหา'}
            </button>
          </div>

          {error && (
            <div className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg p-3">
              {error}
            </div>
          )}

          {results !== null && (
            <div className="space-y-2.5 max-h-72 overflow-y-auto pt-1">
              {results.length === 0 ? (
                <div className="py-6 text-center text-xs text-zinc-500 border border-zinc-200 rounded-lg bg-zinc-50">
                  ไม่พบรายการจองที่ตรงกับข้อมูลที่ค้นหา
                </div>
              ) : (
                results.map((b) => (
                  <button
                    key={b.id}
                    type="button"
                    onClick={() => {
                      onSelectBooking(b);
                      onClose();
                    }}
                    className="w-full text-left p-4 rounded-lg border border-zinc-200 hover:border-emerald-600 bg-zinc-50/70 hover:bg-emerald-50/30 transition-colors cursor-pointer"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono text-sm font-bold text-emerald-800 tabular-nums">
                        {b.bookingCode}
                      </span>
                      <span
                        className={`text-xs font-semibold ${
                          b.paymentStatus === 'ชำระครบแล้ว'
                            ? 'text-emerald-700'
                            : 'text-amber-700'
                        }`}
                      >
                        {b.paymentStatus}
                      </span>
                    </div>
                    <div className="text-xs text-zinc-700 mt-1.5">
                      {b.customerName} · {b.zone} · {b.guestCount} คน
                    </div>
                    <div className="text-xs text-zinc-500 mt-0.5 font-mono tabular-nums">
                      {formatDateThai(b.bookingDate)} {b.bookingTime} น. · ชำระแล้ว ฿{formatTHB(b.paidAmount)} / ฿{formatTHB(b.totalAmount)}
                    </div>
                  </button>
                ))
              )}
            </div>
          )}
        </form>
      </div>
    </div>
  );
};
