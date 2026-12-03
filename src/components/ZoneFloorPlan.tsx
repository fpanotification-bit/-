import React from 'react';
import { CheckCircle2, Users } from 'lucide-react';
import { BookingRecord, ZoneId } from '../types/booking';
import { TICKET_PRICE_THB, ZONE_RULES, formatDateThai } from '../utils/bookingRules';

interface ZoneFloorPlanProps {
  activeZone: ZoneId;
  selectedDate: string;
  bookings: BookingRecord[];
}

const ZONE_ORDER: ZoneId[] = ['Zone 1', 'Zone 2', 'Zone 3'];

export const ZoneFloorPlan: React.FC<ZoneFloorPlanProps> = ({
  activeZone,
  selectedDate,
  bookings,
}) => {
  return (
    <div className="bg-white border border-zinc-200 rounded-xl overflow-hidden">
      <div className="px-6 py-4 border-b border-zinc-200 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-base font-semibold text-zinc-900">
            โซนที่นั่ง (Zone)
          </h2>
          <p className="text-xs text-zinc-500 mt-0.5">
            ระบบเลือก Zone ให้อัตโนมัติตามจำนวนผู้เข้าใช้บริการ · 1 คน = 1 ตั๋ว ({TICKET_PRICE_THB} บาท/คน)
          </p>
        </div>
        <div className="text-xs font-mono tabular-nums text-zinc-500">
          วันที่ {formatDateThai(selectedDate)}
        </div>
      </div>

      <div className="divide-y divide-zinc-200">
        {ZONE_ORDER.map((zoneId) => {
          const rule = ZONE_RULES[zoneId];
          const isActive = activeZone === zoneId;
          const dateZoneBookings = bookings.filter(
            (b) => b.bookingDate === selectedDate && b.zone === zoneId
          );
          const dateZoneGuests = dateZoneBookings.reduce((sum, b) => sum + b.guestCount, 0);

          return (
            <div
              key={zoneId}
              className={`p-6 transition-colors ${
                isActive ? 'bg-emerald-50/50' : 'bg-white'
              }`}
            >
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div className="space-y-1.5">
                  <div className="flex items-center gap-2">
                    <h3 className="text-sm font-semibold text-zinc-900">
                      {rule.label}
                    </h3>
                    {isActive && (
                      <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700">
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        <span>โซนที่ระบบเลือกให้คุณ</span>
                      </span>
                    )}
                  </div>
                  <div className="text-xs text-zinc-600 flex flex-wrap items-center gap-2">
                    <span className="inline-flex items-center gap-1 font-medium text-zinc-800">
                      <Users className="w-3.5 h-3.5 text-zinc-500" />
                      {rule.capacityLabel}
                    </span>
                    <span aria-hidden="true" className="text-zinc-300">
                      ·
                    </span>
                    <span>{rule.description}</span>
                  </div>
                </div>

                <div className="text-right shrink-0">
                  <div className="text-[11px] text-zinc-500">ยอดจองในวันที่เลือก</div>
                  <div className="text-xs font-mono tabular-nums font-semibold text-zinc-900 mt-0.5">
                    {dateZoneBookings.length} รายการ ({dateZoneGuests} คน)
                  </div>
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};
