import React from 'react';
import { Calendar, ExternalLink, RefreshCw, Users } from 'lucide-react';
import { BookingRecord, CalendarEventItem } from '../types/booking';
import { formatDateThai, formatTHB } from '../utils/bookingRules';

interface CalendarScheduleViewProps {
  bookings: BookingRecord[];
  calendarEvents: CalendarEventItem[];
  isGoogleConnected: boolean;
  isLoadingEvents: boolean;
  onRefreshCalendar: () => void;
  onSyncBookingToCalendar: (booking: BookingRecord) => Promise<void>;
  onRequestGoogleLogin: () => void;
  onViewBooking: (booking: BookingRecord) => void;
}

export const CalendarScheduleView: React.FC<CalendarScheduleViewProps> = ({
  bookings,
  calendarEvents,
  isGoogleConnected,
  isLoadingEvents,
  onRefreshCalendar,
  onSyncBookingToCalendar,
  onRequestGoogleLogin,
  onViewBooking,
}) => {
  // Group bookings by date
  const groupedByDate = bookings.reduce<Record<string, BookingRecord[]>>((acc, b) => {
    const key = b.bookingDate || 'ไม่ระบุวันที่';
    if (!acc[key]) acc[key] = [];
    acc[key].push(b);
    return acc;
  }, {});

  const sortedDates = Object.keys(groupedByDate).sort();

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
      {/* Left 7 columns: Bookings grouped by Reservation Date */}
      <div className="lg:col-span-7 bg-white border border-zinc-200 rounded-xl overflow-hidden">
        <div className="px-6 py-4 border-b border-zinc-200 flex items-center justify-between gap-4">
          <div>
            <h2 className="text-base font-semibold text-zinc-900">
              ตารางการจองแยกตามวันที่
            </h2>
            <p className="text-xs text-zinc-500 mt-0.5">
              ตรวจสอบคิวโต๊ะแต่ละ Zone และซิงค์นัดหมายลง Google Calendar
            </p>
          </div>
          <div className="text-xs font-mono tabular-nums text-zinc-500">
            {bookings.length} รายการ
          </div>
        </div>

        {sortedDates.length === 0 ? (
          <div className="px-6 py-16 text-center text-xs text-zinc-500">
            ยังไม่มีกำหนดการจองโต๊ะในระบบ
          </div>
        ) : (
          <div className="divide-y divide-zinc-200">
            {sortedDates.map((dateKey) => (
              <div key={dateKey} className="p-6 space-y-3">
                <div className="flex items-center justify-between">
                  <div className="text-sm font-semibold text-zinc-900 flex items-center gap-2">
                    <Calendar className="w-4 h-4 text-emerald-700" />
                    <span>{formatDateThai(dateKey)}</span>
                  </div>
                  <span className="text-xs text-zinc-500 font-mono tabular-nums">
                    {groupedByDate[dateKey].length} โต๊ะ
                  </span>
                </div>

                <div className="space-y-2.5">
                  {groupedByDate[dateKey]
                    .slice()
                    .sort((a, b) => a.bookingTime.localeCompare(b.bookingTime))
                    .map((b) => (
                      <div
                        key={b.id}
                        className="p-3.5 rounded-lg border border-zinc-200 bg-zinc-50/50 flex flex-wrap items-center justify-between gap-3"
                      >
                        <div>
                          <div className="flex items-center gap-2 text-xs">
                            <span className="font-mono font-semibold text-zinc-900">
                              {b.bookingTime} น.
                            </span>
                            <span aria-hidden="true" className="text-zinc-300">
                              ·
                            </span>
                            <span className="font-semibold text-emerald-700">
                              {b.zone}
                            </span>
                            <span aria-hidden="true" className="text-zinc-300">
                              ·
                            </span>
                            <button
                              type="button"
                              onClick={() => onViewBooking(b)}
                              className="font-mono text-zinc-600 hover:text-zinc-900 hover:underline cursor-pointer"
                            >
                              {b.bookingCode}
                            </button>
                          </div>
                          <div className="text-sm font-medium text-zinc-900 mt-1 flex items-center gap-2">
                            <span>{b.customerName}</span>
                            <span className="text-xs font-normal text-zinc-500 inline-flex items-center gap-1">
                              <Users className="w-3 h-3" />
                              {b.guestCount} คน · ฿{formatTHB(b.paidAmount)}/{formatTHB(b.totalAmount)} ({b.paymentStatus})
                            </span>
                          </div>
                        </div>

                        <div className="shrink-0">
                          {b.syncedToCalendar ? (
                            b.calendarEventLink ? (
                              <a
                                href={b.calendarEventLink}
                                target="_blank"
                                rel="noreferrer"
                                className="inline-flex items-center gap-1 text-xs font-medium text-emerald-700 hover:underline"
                              >
                                <span>อยู่ในปฏิทินแล้ว</span>
                                <ExternalLink className="w-3 h-3" />
                              </a>
                            ) : (
                              <span className="text-xs font-medium text-emerald-700">
                                ลงปฏิทินแล้ว
                              </span>
                            )
                          ) : isGoogleConnected ? (
                            <button
                              type="button"
                              onClick={() => onSyncBookingToCalendar(b)}
                              className="px-3 py-1.5 text-xs font-medium text-zinc-800 bg-white border border-zinc-300 hover:bg-zinc-100 rounded-lg transition-colors cursor-pointer"
                            >
                              เพิ่มลง Google Calendar
                            </button>
                          ) : (
                            <span className="text-xs text-zinc-400">รอเชื่อมต่อ Google</span>
                          )}
                        </div>
                      </div>
                    ))}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Right 5 columns: Live Google Calendar Events */}
      <div className="lg:col-span-5 bg-white border border-zinc-200 rounded-xl overflow-hidden">
        <div className="px-6 py-4 border-b border-zinc-200 flex items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-zinc-900">
              Google Calendar ของคุณ
            </h2>
            <p className="text-xs text-zinc-500 mt-0.5">
              นัดหมายที่กำลังจะมาถึงในปฏิทินหลัก
            </p>
          </div>
          {isGoogleConnected && (
            <button
              type="button"
              onClick={onRefreshCalendar}
              disabled={isLoadingEvents}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-zinc-700 bg-white border border-zinc-300 hover:bg-zinc-50 rounded-lg transition-colors cursor-pointer disabled:opacity-60"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isLoadingEvents ? 'animate-spin' : ''}`} />
              <span>รีเฟรช</span>
            </button>
          )}
        </div>

        {!isGoogleConnected ? (
          <div className="p-6 text-center space-y-3">
            <p className="text-xs text-zinc-600 leading-relaxed">
              เข้าสู่ระบบด้วย Google เพื่อดึงกำหนดการและซิงค์วันจองโต๊ะเข้าสู่ Google Calendar โดยอัตโนมัติ
            </p>
            <button
              type="button"
              onClick={onRequestGoogleLogin}
              className="px-4 py-2 text-xs font-semibold text-white bg-zinc-900 hover:bg-zinc-800 rounded-lg transition-colors cursor-pointer"
            >
              เข้าสู่ระบบ Google
            </button>
          </div>
        ) : calendarEvents.length === 0 ? (
          <div className="p-6 text-center text-xs text-zinc-500">
            {isLoadingEvents ? 'กำลังโหลดปฏิทิน...' : 'ยังไม่มีนัดหมายที่จะถึงใน Google Calendar'}
          </div>
        ) : (
          <div className="divide-y divide-zinc-200 max-h-[540px] overflow-y-auto">
            {calendarEvents.map((ev) => {
              const startDate = ev.start ? new Date(ev.start) : null;
              const dateLabel =
                startDate && !Number.isNaN(startDate.getTime())
                  ? new Intl.DateTimeFormat('th-TH', {
                      day: 'numeric',
                      month: 'short',
                      hour: '2-digit',
                      minute: '2-digit',
                    }).format(startDate)
                  : ev.start;

              return (
                <div key={ev.id} className="p-4 hover:bg-zinc-50/70 transition-colors">
                  <div className="flex items-start justify-between gap-2">
                    <div className="text-xs font-semibold text-zinc-900">{ev.summary}</div>
                    {ev.htmlLink && (
                      <a
                        href={ev.htmlLink}
                        target="_blank"
                        rel="noreferrer"
                        title="เปิดใน Google Calendar"
                        className="text-zinc-400 hover:text-emerald-700 shrink-0"
                      >
                        <ExternalLink className="w-3.5 h-3.5" />
                      </a>
                    )}
                  </div>
                  <div className="text-[11px] font-mono tabular-nums text-emerald-700 mt-1">
                    {dateLabel}
                  </div>
                  {ev.description && (
                    <p className="text-[11px] text-zinc-500 mt-1.5 whitespace-pre-line line-clamp-3">
                      {ev.description}
                    </p>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};
