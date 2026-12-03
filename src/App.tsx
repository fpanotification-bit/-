import React, { useCallback, useEffect, useState } from 'react';
import { User } from 'firebase/auth';
import { Search, X } from 'lucide-react';
import {
  BookingRecord,
  CalendarEventItem,
  PaymentMode,
  SheetConnection,
  ZoneId,
} from './types/booking';
import { getTodayIsoDate } from './utils/bookingRules';
import {
  getAccessToken,
  googleSignIn,
  initAuth,
  logout,
} from './services/googleAuth';
import {
  appendBookingToSheet,
  createBookingSpreadsheet,
  createCalendarBookingEvent,
  deleteBookingRowInSheet,
  deleteCalendarBookingEvent,
  ensureBookingTabsInSpreadsheet,
  fetchBookingsFromSheet,
  getSpreadsheetMetadata,
  listUpcomingBookingEvents,
  updateBookingRowInSheet,
  updateCalendarBookingEvent,
  uploadSlipToDrive,
} from './services/googleWorkspace';
import { BookingForm } from './components/BookingForm';
import { BookingReceiptCard } from './components/BookingReceiptCard';
import { ZoneFloorPlan } from './components/ZoneFloorPlan';
import { SheetsSummaryDashboard } from './components/SheetsSummaryDashboard';
import { CalendarScheduleView } from './components/CalendarScheduleView';
import { BookingLookupModal } from './components/BookingLookupModal';

type AppTab = 'book' | 'zones' | 'summary' | 'calendar';

export default function App() {
  const isCustomerOnlyView =
    typeof window !== 'undefined' &&
    new URLSearchParams(window.location.search).get('view') === 'customer';

  const [activeTab, setActiveTab] = useState<AppTab>('book');
  const [user, setUser] = useState<User | null>(null);
  const [hasToken, setHasToken] = useState<boolean>(false);
  const [isLoggingIn, setIsLoggingIn] = useState<boolean>(false);

  const [bookings, setBookings] = useState<BookingRecord[]>([]);
  const [sheetConnection, setSheetConnection] = useState<SheetConnection | null>(null);
  const [appsScriptWebhookUrl, setAppsScriptWebhookUrl] = useState<string>('');

  const [calendarEvents, setCalendarEvents] = useState<CalendarEventItem[]>([]);
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);
  const [isSyncing, setIsSyncing] = useState<boolean>(false);
  const [isLoadingCalendar, setIsLoadingCalendar] = useState<boolean>(false);

  const [activeReceipt, setActiveReceipt] = useState<BookingRecord | null>(null);
  const [lookupOpen, setLookupOpen] = useState<boolean>(false);
  const [bannerMessage, setBannerMessage] = useState<{
    type: 'success' | 'error' | 'info';
    text: string;
  } | null>(null);

  const [zoneViewDate, setZoneViewDate] = useState<string>(getTodayIsoDate());
  const [zoneViewActive, setZoneViewActive] = useState<ZoneId>('Zone 2');

  // Load central server bookings & settings on mount (no login required!)
  const fetchCentralData = useCallback(async () => {
    try {
      const [bookingsRes, settingsRes] = await Promise.all([
        fetch('/api/bookings'),
        fetch('/api/settings'),
      ]);
      if (bookingsRes.ok) {
        const bData = await bookingsRes.json();
        if (Array.isArray(bData.bookings)) {
          setBookings(bData.bookings);
        }
      }
      if (settingsRes.ok) {
        const sData = await settingsRes.json();
        if (typeof sData.appsScriptWebhookUrl === 'string') {
          setAppsScriptWebhookUrl(sData.appsScriptWebhookUrl);
        }
        if (sData.sheetConnection) {
          setSheetConnection(sData.sheetConnection);
        }
      }
    } catch (err) {
      console.error('Failed to load initial booking data:', err);
    }
  }, []);

  useEffect(() => {
    fetchCentralData();
  }, [fetchCentralData]);

  const persistServerSettings = async (patch: {
    appsScriptWebhookUrl?: string;
    sheetConnection?: SheetConnection | null;
  }) => {
    try {
      const res = await fetch('/api/settings', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(patch),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data?.error || 'บันทึกการตั้งค่าไม่สำเร็จ');
      }
      if (typeof data.appsScriptWebhookUrl === 'string') {
        setAppsScriptWebhookUrl(data.appsScriptWebhookUrl);
      }
      if (data.sheetConnection !== undefined) {
        setSheetConnection(data.sheetConnection);
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'บันทึกการตั้งค่าไม่สำเร็จ';
      setBannerMessage({ type: 'error', text: msg });
    }
  };

  const loadCalendarEvents = useCallback(async (token: string) => {
    setIsLoadingCalendar(true);
    try {
      const events = await listUpcomingBookingEvents(token);
      setCalendarEvents(events);
    } catch (err) {
      console.error('Calendar load error:', err);
    } finally {
      setIsLoadingCalendar(false);
    }
  }, []);

  const refreshFromSheetWithToken = useCallback(
    async (token: string, conn: SheetConnection) => {
      setIsSyncing(true);
      try {
        const sheetRows = await fetchBookingsFromSheet(
          token,
          conn.spreadsheetId,
          conn.bookingsSheetName
        );
        setBookings((prev) => {
          const prevByCode = new Map(prev.map((b) => [b.bookingCode, b]));
          const sheetCodes = new Set(sheetRows.map((r) => r.bookingCode));
          const mergedSheetRows = sheetRows.map((row) => {
            const localMatch = prevByCode.get(row.bookingCode);
            if (!localMatch) return row;
            return {
              ...row,
              slips: localMatch.slips.length > 0 ? localMatch.slips : row.slips,
              calendarEventLink: localMatch.calendarEventLink,
            };
          });
          const unsyncedLocal = prev.filter(
            (b) => !b.syncedToSheet && !sheetCodes.has(b.bookingCode)
          );
          return [...unsyncedLocal, ...mergedSheetRows];
        });
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : 'ไม่สามารถดึงข้อมูลจาก Google Sheets ได้';
        setBannerMessage({ type: 'error', text: msg });
      } finally {
        setIsSyncing(false);
      }
    },
    []
  );

  // Initialize Firebase Auth listener (for shop owner admin actions)
  useEffect(() => {
    const unsub = initAuth(
      (loggedUser, token) => {
        setUser(loggedUser);
        setHasToken(Boolean(token));
      },
      (loggedUser) => {
        setUser(loggedUser);
        setHasToken(false);
      }
    );
    return () => unsub();
  }, []);

  const handleLogin = async () => {
    setIsLoggingIn(true);
    setBannerMessage(null);
    try {
      const result = await googleSignIn();
      setUser(result.user);
      setHasToken(true);
      setBannerMessage({
        type: 'success',
        text: `เชื่อมต่อบัญชี Google (${result.user.email}) สำหรับผู้ดูแลร้านเรียบร้อยแล้ว`,
      });
      await loadCalendarEvents(result.accessToken);
      if (sheetConnection) {
        const refreshedMeta = await getSpreadsheetMetadata(
          result.accessToken,
          sheetConnection.spreadsheetId
        ).catch(() => sheetConnection);
        setSheetConnection(refreshedMeta);
        if (refreshedMeta.bookingsSheetName) {
          await persistServerSettings({ sheetConnection: refreshedMeta });
          await refreshFromSheetWithToken(result.accessToken, refreshedMeta);
        }
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'เข้าสู่ระบบ Google ไม่สำเร็จ';
      setBannerMessage({ type: 'error', text: msg });
    } finally {
      setIsLoggingIn(false);
    }
  };

  const handleLogout = async () => {
    await logout();
    setUser(null);
    setHasToken(false);
    setCalendarEvents([]);
    setBannerMessage({
      type: 'info',
      text: 'ออกจากระบบ Google แล้ว (ลูกค้ายังคงจองโต๊ะได้ตามปกติ)',
    });
  };

  const requireToken = (): string | null => {
    const token = getAccessToken();
    if (!token) {
      setHasToken(false);
      setBannerMessage({
        type: 'info',
        text: 'กรุณากด "Sign in with Google" ในหน้าสรุปผลร้านค้าเพื่อเชื่อมต่อ Google Sheets และ Calendar',
      });
      return null;
    }
    return token;
  };

  const handleCreateNewSheet = async (title: string) => {
    const token = requireToken();
    if (!token) return;
    setIsSyncing(true);
    try {
      const conn = await createBookingSpreadsheet(token, title);
      setSheetConnection(conn);
      await persistServerSettings({ sheetConnection: conn });
      setBannerMessage({
        type: 'success',
        text: `สร้าง Google Sheet "${conn.spreadsheetTitle}" สำเร็จแล้ว`,
      });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'ไม่สามารถสร้าง Google Sheet ได้';
      setBannerMessage({ type: 'error', text: msg });
    } finally {
      setIsSyncing(false);
    }
  };

  const handleConnectExistingSheet = async (spreadsheetId: string) => {
    const token = requireToken();
    if (!token) return;
    setIsSyncing(true);
    try {
      const conn = await getSpreadsheetMetadata(token, spreadsheetId);
      setSheetConnection(conn);
      await persistServerSettings({ sheetConnection: conn });
      await refreshFromSheetWithToken(token, conn);
      setBannerMessage({
        type: 'success',
        text: `เชื่อมต่อกับ "${conn.spreadsheetTitle}" สำเร็จแล้ว`,
      });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'ไม่พบ Google Sheet หรือไม่มีสิทธิ์เข้าถึง';
      setBannerMessage({ type: 'error', text: msg });
    } finally {
      setIsSyncing(false);
    }
  };

  const handleSelectSheetTab = async (sheetName: string, sheetId: number) => {
    if (!sheetConnection) return;
    const updated: SheetConnection = {
      ...sheetConnection,
      bookingsSheetName: sheetName,
      bookingsSheetId: sheetId,
    };
    setSheetConnection(updated);
    await persistServerSettings({ sheetConnection: updated });
    const token = getAccessToken();
    if (token) {
      await refreshFromSheetWithToken(token, updated);
    }
  };

  const handleRefreshFromSheet = async () => {
    const token = requireToken();
    if (!token || !sheetConnection) return;
    await refreshFromSheetWithToken(token, sheetConnection);
  };

  const handleSaveWebhookUrl = async (url: string) => {
    await persistServerSettings({ appsScriptWebhookUrl: url });
    setBannerMessage({
      type: 'success',
      text: url.trim()
        ? 'บันทึก Google Apps Script Webhook แล้ว — การจองใหม่จะส่งเข้า Google Sheets อัตโนมัติแม้ลูกค้าไม่ Login'
        : 'ล้างค่า Webhook แล้ว',
    });
  };

  const handleSetupTabsInSheet = async () => {
    const token = requireToken();
    if (!token || !sheetConnection) return;
    setIsSyncing(true);
    try {
      const updatedConn = await ensureBookingTabsInSpreadsheet(
        token,
        sheetConnection.spreadsheetId
      );
      setSheetConnection(updatedConn);
      await persistServerSettings({ sheetConnection: updatedConn });
      await refreshFromSheetWithToken(token, updatedConn);
      setBannerMessage({
        type: 'success',
        text: `เพิ่มแท็บ "รายการจอง" และ "สรุปผลตาม Zone" ในไฟล์ ${updatedConn.spreadsheetTitle} เรียบร้อยแล้ว`,
      });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'ไม่สามารถสร้างแท็บใน Google Sheets ได้';
      setBannerMessage({ type: 'error', text: msg });
    } finally {
      setIsSyncing(false);
    }
  };

  // Customer submits a booking (NO Google login required!)
  const handleSubmitBooking = async (payload: {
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
  }) => {
    setIsSubmitting(true);
    setBannerMessage(null);

    try {
      // 1. Save centrally to server (and trigger Apps Script Webhook if configured)
      const res = await fetch('/api/bookings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok || !data.booking) {
        throw new Error(data?.error || 'ไม่สามารถบันทึกการจองได้');
      }

      let createdBooking: BookingRecord = data.booking;

      // 2. If shop owner also has an active Google OAuth session in this browser, sync directly too
      const token = getAccessToken();
      if (token) {
        let driveSlipUrl = '';
        try {
          const uploaded = await uploadSlipToDrive(
            token,
            payload.slipDataUrl,
            `${createdBooking.bookingCode}-${payload.slipFileName}`
          );
          driveSlipUrl = uploaded.webViewLink;
        } catch {
          // ignore optional Drive upload error
        }

        let calendarEventId = createdBooking.calendarEventId;
        let calendarEventLink = createdBooking.calendarEventLink;
        let syncedToCalendar = createdBooking.syncedToCalendar;

        if (!syncedToCalendar) {
          try {
            const calRes = await createCalendarBookingEvent(token, {
              ...createdBooking,
              primarySlipUrl: driveSlipUrl || createdBooking.primarySlipUrl,
            });
            calendarEventId = calRes.id;
            calendarEventLink = calRes.htmlLink;
            syncedToCalendar = true;
          } catch {
            // ignore
          }
        }

        let sheetRowIndex = createdBooking.sheetRowIndex;
        let syncedToSheet = createdBooking.syncedToSheet;

        const syncCandidate: BookingRecord = {
          ...createdBooking,
          primarySlipUrl:
            driveSlipUrl || `${window.location.origin}${createdBooking.primarySlipUrl}`,
          calendarEventId,
          calendarEventLink,
          syncedToCalendar,
        };

        if (sheetConnection && !syncedToSheet) {
          try {
            let activeConn = sheetConnection;
            if (!activeConn.bookingsSheetName) {
              activeConn = await getSpreadsheetMetadata(token, activeConn.spreadsheetId);
              setSheetConnection(activeConn);
              await persistServerSettings({ sheetConnection: activeConn });
            }
            const sheetRes = await appendBookingToSheet(
              token,
              activeConn.spreadsheetId,
              activeConn.bookingsSheetName,
              syncCandidate
            );
            sheetRowIndex = sheetRes.sheetRowIndex;
            syncedToSheet = true;
          } catch {
            // ignore
          }
        }

        if (syncedToSheet || syncedToCalendar || driveSlipUrl) {
          const patchRes = await fetch(
            `/api/bookings/${encodeURIComponent(createdBooking.id)}`,
            {
              method: 'PATCH',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                syncedToSheet,
                syncedToCalendar,
                sheetRowIndex,
                calendarEventId,
                calendarEventLink,
                primarySlipUrl: driveSlipUrl || createdBooking.primarySlipUrl,
              }),
            }
          );
          if (patchRes.ok) {
            const patchData = await patchRes.json();
            if (patchData.booking) createdBooking = patchData.booking;
          }
          if (syncedToCalendar) {
            loadCalendarEvents(token);
          }
        }
      }

      setBookings((prev) => [createdBooking, ...prev]);
      setActiveReceipt(createdBooking);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'บันทึกการจองไม่สำเร็จ';
      setBannerMessage({ type: 'error', text: msg });
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleSyncAllUnsynced = async () => {
    const token = requireToken();
    if (!token || !sheetConnection) return;
    const unsynced = bookings.filter((b) => !b.syncedToSheet);
    if (unsynced.length === 0) return;

    setIsSyncing(true);
    try {
      const updatedMap = new Map<string, BookingRecord>();
      for (const b of unsynced) {
        let calId = b.calendarEventId;
        let calLink = b.calendarEventLink;
        let syncedCal = b.syncedToCalendar;

        const absoluteSlipUrl = b.primarySlipUrl.startsWith('/')
          ? `${window.location.origin}${b.primarySlipUrl}`
          : b.primarySlipUrl;

        const withSlip: BookingRecord = {
          ...b,
          primarySlipUrl: absoluteSlipUrl,
        };

        if (!syncedCal) {
          try {
            const calRes = await createCalendarBookingEvent(token, withSlip);
            calId = calRes.id;
            calLink = calRes.htmlLink;
            syncedCal = true;
          } catch {
            // ignore
          }
        }

        const withCal: BookingRecord = {
          ...withSlip,
          calendarEventId: calId,
          calendarEventLink: calLink,
          syncedToCalendar: syncedCal,
        };

        let activeConn = sheetConnection;
        if (!activeConn.bookingsSheetName) {
          activeConn = await getSpreadsheetMetadata(token, activeConn.spreadsheetId);
          setSheetConnection(activeConn);
          await persistServerSettings({ sheetConnection: activeConn });
        }

        const res = await appendBookingToSheet(
          token,
          activeConn.spreadsheetId,
          activeConn.bookingsSheetName,
          withCal
        );

        const patchRes = await fetch(`/api/bookings/${encodeURIComponent(b.id)}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            syncedToSheet: true,
            syncedToCalendar: syncedCal,
            sheetRowIndex: res.sheetRowIndex,
            calendarEventId: calId,
            calendarEventLink: calLink,
          }),
        });

        if (patchRes.ok) {
          const patchData = await patchRes.json();
          if (patchData.booking) {
            updatedMap.set(b.id, patchData.booking);
          }
        }
      }

      setBookings((prev) => prev.map((b) => updatedMap.get(b.id) || b));
      await loadCalendarEvents(token);
      setBannerMessage({
        type: 'success',
        text: `ซิงค์รายการจอง ${unsynced.length} รายการเข้า Google Sheets เรียบร้อยแล้ว`,
      });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'ซิงค์ข้อมูลไม่สำเร็จ';
      setBannerMessage({ type: 'error', text: msg });
    } finally {
      setIsSyncing(false);
    }
  };

  const handleSyncSingleCalendar = async (booking: BookingRecord) => {
    const token = requireToken();
    if (!token) return;
    setIsSyncing(true);
    try {
      const calRes = await createCalendarBookingEvent(token, booking);
      const updated: BookingRecord = {
        ...booking,
        calendarEventId: calRes.id,
        calendarEventLink: calRes.htmlLink,
        syncedToCalendar: true,
      };
      if (sheetConnection && booking.syncedToSheet && booking.sheetRowIndex) {
        await updateBookingRowInSheet(
          token,
          sheetConnection.spreadsheetId,
          sheetConnection.bookingsSheetName,
          booking.sheetRowIndex,
          updated
        );
      }
      await fetch(`/api/bookings/${encodeURIComponent(booking.id)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          syncedToCalendar: true,
          calendarEventId: calRes.id,
          calendarEventLink: calRes.htmlLink,
        }),
      });
      setBookings((prev) => prev.map((item) => (item.id === booking.id ? updated : item)));
      await loadCalendarEvents(token);
      setBannerMessage({
        type: 'success',
        text: `เพิ่มนัดหมาย ${booking.bookingCode} ลง Google Calendar แล้ว`,
      });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'เพิ่มลง Google Calendar ไม่สำเร็จ';
      setBannerMessage({ type: 'error', text: msg });
    } finally {
      setIsSyncing(false);
    }
  };

  const handleAddInstallmentPayment = async (
    booking: BookingRecord,
    addedAmount: number,
    slipDataUrl: string,
    slipFileName: string
  ) => {
    setIsSyncing(true);
    try {
      const token = getAccessToken();
      let driveUrl = '';
      if (token) {
        try {
          const uploaded = await uploadSlipToDrive(
            token,
            slipDataUrl,
            `${booking.bookingCode}-part-${booking.slips.length + 1}-${slipFileName}`
          );
          driveUrl = uploaded.webViewLink;
        } catch {
          // ignore
        }
      }

      const patchRes = await fetch(`/api/bookings/${encodeURIComponent(booking.id)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          addedAmount,
          slipDataUrl,
          slipFileName,
          driveUrl: driveUrl || undefined,
        }),
      });
      const patchData = await patchRes.json();
      if (!patchRes.ok || !patchData.booking) {
        throw new Error(patchData?.error || 'อัปเดตยอดชำระไม่สำเร็จ');
      }
      const updated: BookingRecord = patchData.booking;

      if (token && sheetConnection && booking.syncedToSheet && booking.sheetRowIndex) {
        await updateBookingRowInSheet(
          token,
          sheetConnection.spreadsheetId,
          sheetConnection.bookingsSheetName,
          booking.sheetRowIndex,
          updated
        );
      }

      if (token && booking.calendarEventId) {
        await updateCalendarBookingEvent(token, booking.calendarEventId, updated).catch(() => {});
        loadCalendarEvents(token);
      }

      setBookings((prev) => prev.map((item) => (item.id === booking.id ? updated : item)));
      if (activeReceipt?.id === booking.id) {
        setActiveReceipt(updated);
      }
      setBannerMessage({
        type: 'success',
        text: `อัปเดตยอดชำระ ${booking.bookingCode} เรียบร้อยแล้ว (${updated.paymentStatus})`,
      });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'อัปเดตยอดชำระไม่สำเร็จ';
      setBannerMessage({ type: 'error', text: msg });
    } finally {
      setIsSyncing(false);
    }
  };

  const handleDeleteBooking = async (booking: BookingRecord) => {
    setIsSyncing(true);
    try {
      const token = getAccessToken();
      if (token && sheetConnection && booking.syncedToSheet && booking.sheetRowIndex) {
        await deleteBookingRowInSheet(
          token,
          sheetConnection.spreadsheetId,
          sheetConnection.bookingsSheetId,
          booking.sheetRowIndex
        );
      }
      if (token && booking.calendarEventId) {
        await deleteCalendarBookingEvent(token, booking.calendarEventId).catch(() => {});
        loadCalendarEvents(token);
      }

      await fetch(`/api/bookings/${encodeURIComponent(booking.id)}`, {
        method: 'DELETE',
      });

      setBookings((prev) => prev.filter((item) => item.id !== booking.id));
      if (activeReceipt?.id === booking.id) {
        setActiveReceipt(null);
      }
      if (token && sheetConnection && booking.syncedToSheet) {
        await refreshFromSheetWithToken(token, sheetConnection);
      }
      setBannerMessage({
        type: 'info',
        text: `ลบรายการจอง ${booking.bookingCode} เรียบร้อยแล้ว`,
      });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'ลบรายการจองไม่สำเร็จ';
      setBannerMessage({ type: 'error', text: msg });
    } finally {
      setIsSyncing(false);
    }
  };

  return (
    <div className="min-h-screen flex flex-col bg-zinc-50 text-zinc-900">
      {/* Top Bar Contract: 3 zones separated by gap-8 (No login button on customer header!) */}
      <header className="sticky top-0 z-30 bg-white/95 backdrop-blur-sm border-b border-zinc-200">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-8">
          {/* Zone 1: Single-line brand wordmark */}
          <button
            type="button"
            onClick={() => {
              setActiveTab('book');
              setActiveReceipt(null);
            }}
            className="text-lg font-bold tracking-tight text-zinc-900 whitespace-nowrap shrink-0 cursor-pointer"
          >
            TableZone
          </button>

          {/* Zone 2: 4 concise single-line nav links */}
          <nav
            aria-label="หลัก"
            className="flex items-center gap-6 overflow-x-auto text-sm font-medium"
          >
            <button
              type="button"
              onClick={() => {
                setActiveTab('book');
                setActiveReceipt(null);
              }}
              className={`py-1 transition-colors whitespace-nowrap shrink-0 cursor-pointer border-b-2 ${
                activeTab === 'book'
                  ? 'text-emerald-700 border-emerald-700 font-semibold'
                  : 'text-zinc-600 border-transparent hover:text-zinc-900'
              }`}
            >
              จองโต๊ะ
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('zones')}
              className={`py-1 transition-colors whitespace-nowrap shrink-0 cursor-pointer border-b-2 ${
                activeTab === 'zones'
                  ? 'text-emerald-700 border-emerald-700 font-semibold'
                  : 'text-zinc-600 border-transparent hover:text-zinc-900'
              }`}
            >
              ผัง Zone
            </button>
            {!isCustomerOnlyView && (
              <>
                <button
                  type="button"
                  onClick={() => setActiveTab('summary')}
                  className={`py-1 transition-colors whitespace-nowrap shrink-0 cursor-pointer border-b-2 ${
                    activeTab === 'summary'
                      ? 'text-emerald-700 border-emerald-700 font-semibold'
                      : 'text-zinc-600 border-transparent hover:text-zinc-900'
                  }`}
                >
                  สรุปผล & Sheets
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTab('calendar')}
                  className={`py-1 transition-colors whitespace-nowrap shrink-0 cursor-pointer border-b-2 ${
                    activeTab === 'calendar'
                      ? 'text-emerald-700 border-emerald-700 font-semibold'
                      : 'text-zinc-600 border-transparent hover:text-zinc-900'
                  }`}
                >
                  ปฏิทินจอง
                </button>
              </>
            )}
          </nav>

          {/* Zone 3: 1 primary customer-friendly action (no Gmail login required) */}
          <button
            type="button"
            onClick={() => setLookupOpen(true)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-zinc-900 bg-white border border-zinc-300 hover:bg-zinc-100 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Search className="w-3.5 h-3.5" />
            <span>เช็คเลขที่การจอง</span>
          </button>
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 py-8 space-y-6">
        {bannerMessage && (
          <div
            role="status"
            className={`px-4 py-3 rounded-xl border text-xs font-medium flex items-center justify-between gap-4 ${
              bannerMessage.type === 'error'
                ? 'bg-red-50 border-red-200 text-red-800'
                : bannerMessage.type === 'success'
                ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                : 'bg-zinc-100 border-zinc-200 text-zinc-800'
            }`}
          >
            <span>{bannerMessage.text}</span>
            <button
              type="button"
              onClick={() => setBannerMessage(null)}
              aria-label="ปิดการแจ้งเตือน"
              className="text-current opacity-60 hover:opacity-100 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        {activeTab === 'book' && (
          activeReceipt ? (
            <BookingReceiptCard
              booking={activeReceipt}
              spreadsheetUrl={sheetConnection?.spreadsheetUrl}
              onNewBooking={() => setActiveReceipt(null)}
              onGoToSummary={() => {
                setActiveReceipt(null);
                setActiveTab('summary');
              }}
            />
          ) : (
            <BookingForm
              bookings={bookings}
              isSubmitting={isSubmitting}
              isGoogleConnected={hasToken}
              hasSheetConnected={Boolean(sheetConnection) || Boolean(appsScriptWebhookUrl)}
              onSubmitBooking={handleSubmitBooking}
            />
          )
        )}

        {activeTab === 'zones' && (
          <div className="space-y-6">
            <div className="bg-white border border-zinc-200 rounded-xl p-6 flex flex-wrap items-center justify-between gap-4">
              <div>
                <h1 className="text-lg font-semibold text-zinc-900">
                  โครงสร้าง Zone และอัตราค่าตั๋ว
                </h1>
                <p className="text-xs text-zinc-500 mt-0.5">
                  1 คน = 1 ตั๋ว (300 บาท/คน) · ตรวจสอบรายการจองแต่ละ Zone ตามวันที่เลือก
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-3">
                <div className="inline-flex p-1 bg-zinc-100 rounded-lg border border-zinc-200">
                  {(['Zone 1', 'Zone 2', 'Zone 3'] as ZoneId[]).map((z) => (
                    <button
                      key={z}
                      type="button"
                      onClick={() => setZoneViewActive(z)}
                      className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                        zoneViewActive === z
                          ? 'bg-white text-zinc-900 shadow-sm'
                          : 'text-zinc-600 hover:text-zinc-900'
                      }`}
                    >
                      {z}
                    </button>
                  ))}
                </div>
                <input
                  type="date"
                  value={zoneViewDate}
                  onChange={(e) => setZoneViewDate(e.target.value)}
                  className="px-3 py-1.5 text-xs font-mono tabular-nums bg-white border border-zinc-300 rounded-lg"
                />
              </div>
            </div>

            <ZoneFloorPlan
              activeZone={zoneViewActive}
              selectedDate={zoneViewDate}
              bookings={bookings}
            />
          </div>
        )}

        {activeTab === 'summary' && (
          <SheetsSummaryDashboard
            bookings={bookings}
            user={user}
            isGoogleConnected={hasToken}
            isLoggingIn={isLoggingIn}
            sheetConnection={sheetConnection}
            appsScriptWebhookUrl={appsScriptWebhookUrl}
            isSyncing={isSyncing}
            onCreateNewSheet={handleCreateNewSheet}
            onConnectExistingSheet={handleConnectExistingSheet}
            onSelectSheetTab={handleSelectSheetTab}
            onRefreshFromSheet={handleRefreshFromSheet}
            onSyncAllUnsynced={handleSyncAllUnsynced}
            onSetupTabsInSheet={handleSetupTabsInSheet}
            onSaveWebhookUrl={handleSaveWebhookUrl}
            onViewBooking={(b) => {
              setActiveReceipt(b);
              setActiveTab('book');
            }}
            onAddInstallmentPayment={handleAddInstallmentPayment}
            onDeleteBooking={handleDeleteBooking}
            onRequestGoogleLogin={handleLogin}
            onLogout={handleLogout}
          />
        )}

        {activeTab === 'calendar' && (
          <CalendarScheduleView
            bookings={bookings}
            calendarEvents={calendarEvents}
            isGoogleConnected={hasToken}
            isLoadingEvents={isLoadingCalendar}
            onRefreshCalendar={() => {
              const token = requireToken();
              if (token) loadCalendarEvents(token);
            }}
            onSyncBookingToCalendar={handleSyncSingleCalendar}
            onRequestGoogleLogin={handleLogin}
            onViewBooking={(b) => {
              setActiveReceipt(b);
              setActiveTab('book');
            }}
          />
        )}
      </main>

      <BookingLookupModal
        open={lookupOpen}
        onClose={() => setLookupOpen(false)}
        onSelectBooking={(b) => {
          setActiveReceipt(b);
          setActiveTab('book');
        }}
      />
    </div>
  );
}
