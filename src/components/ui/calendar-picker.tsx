import { Calendar as CalendarIcon, ChevronLeft, ChevronRight, X } from 'lucide-react';
import { useMemo, useState } from 'react';

const SHORT_MONTHS_EN = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
];

const MONTHS_TH = [
  'มกราคม',
  'กุมภาพันธ์',
  'มีนาคม',
  'เมษายน',
  'พฤษภาคม',
  'มิถุนายน',
  'กรกฎาคม',
  'สิงหาคม',
  'กันยายน',
  'ตุลาคม',
  'พฤศจิกายน',
  'ธันวาคม',
];

const WEEKDAYS = ['อา', 'จ', 'อ', 'พ', 'พฤ', 'ศ', 'ส'];

export function formatStandardDateObj(date: Date): string {
  const day = date.getDate();
  const month = SHORT_MONTHS_EN[date.getMonth()];
  const year = date.getFullYear();
  return `${day} ${month} ${year}`;
}

export function parseStandardDateToObj(value: string): Date | null {
  const trimmed = value.trim();
  if (!trimmed) return null;

  const isoMatch = trimmed.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (isoMatch) {
    const d = new Date(Number(isoMatch[1]), Number(isoMatch[2]) - 1, Number(isoMatch[3]));
    return Number.isNaN(d.getTime()) ? null : d;
  }

  const enMatch = trimmed.match(/^(\d{1,2})\s+([A-Za-z]{3})[,.]?\s+(\d{4})$/);
  if (enMatch) {
    const day = Number(enMatch[1]);
    const monIdx = SHORT_MONTHS_EN.findIndex(
      (m) => m.toLowerCase() === enMatch[2].toLowerCase(),
    );
    const year = Number(enMatch[3]);
    if (monIdx >= 0 && day >= 1 && day <= 31) {
      return new Date(year, monIdx, day);
    }
  }
  return null;
}

interface CalendarDatePickerProps {
  id?: string;
  value: string;
  disabled?: boolean;
  onChange: (formattedDate: string) => void;
}

export function CalendarDatePicker({
  id,
  value,
  disabled = false,
  onChange,
}: CalendarDatePickerProps) {
  const selectedDate = useMemo(() => parseStandardDateToObj(value), [value]);
  const today = useMemo(() => new Date(), []);

  const [open, setOpen] = useState(false);
  const [viewYear, setViewYear] = useState<number>(
    () => selectedDate?.getFullYear() ?? today.getFullYear(),
  );
  const [viewMonth, setViewMonth] = useState<number>(
    () => selectedDate?.getMonth() ?? today.getMonth(),
  );

  // รายการปี (ย้อนหลัง 50 ปี ถึง +2 ปีข้างหน้า เพื่อเลือกวันเกิดได้ไวใน 1 วินาที)
  const yearOptions = useMemo(() => {
    const currentY = today.getFullYear();
    const list: number[] = [];
    for (let y = currentY + 2; y >= currentY - 60; y--) {
      list.push(y);
    }
    return list;
  }, [today]);

  const calendarCells = useMemo(() => {
    const firstDayOfMonth = new Date(viewYear, viewMonth, 1).getDay();
    const daysInMonth = new Date(viewYear, viewMonth + 1, 0).getDate();
    const cells: (number | null)[] = [];
    for (let i = 0; i < firstDayOfMonth; i++) cells.push(null);
    for (let d = 1; d <= daysInMonth; d++) cells.push(d);
    return cells;
  }, [viewYear, viewMonth]);

  const handleOpen = () => {
    if (disabled) return;
    const base = selectedDate ?? today;
    setViewYear(base.getFullYear());
    setViewMonth(base.getMonth());
    setOpen((prev) => !prev);
  };

  const handlePrevMonth = () => {
    if (viewMonth === 0) {
      setViewMonth(11);
      setViewYear((y) => y - 1);
    } else {
      setViewMonth((m) => m - 1);
    }
  };

  const handleNextMonth = () => {
    if (viewMonth === 11) {
      setViewMonth(0);
      setViewYear((y) => y + 1);
    } else {
      setViewMonth((m) => m + 1);
    }
  };

  const handlePickDay = (day: number) => {
    const picked = new Date(viewYear, viewMonth, day);
    onChange(formatStandardDateObj(picked));
    setOpen(false);
  };

  const isSameDay = (a: Date | null, y: number, m: number, d: number) =>
    Boolean(a && a.getFullYear() === y && a.getMonth() === m && a.getDate() === d);

  return (
    <div className="space-y-3">
      {/* ปุ่มกดเลือกวันที่เด่นชัด (ขนาดใหญ่ กดง่ายสำหรับวัย 40+) */}
      <button
        id={id}
        type="button"
        disabled={disabled}
        onClick={handleOpen}
        className={`group flex w-full items-center justify-between gap-3 rounded-2xl border-2 px-4 py-3.5 text-left transition-all duration-200 hover:scale-[1.01] active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-60 ${
          open || value
            ? 'border-yimory-coral bg-yimory-coral-soft/45 shadow-[0_6px_18px_rgba(226,137,113,0.16)]'
            : 'border-yimory-coral/55 bg-white hover:border-yimory-coral hover:bg-yimory-coral-soft/20'
        }`}
      >
        <div className="flex items-center gap-3">
          <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-yimory-coral text-white shadow-sm transition-transform group-hover:scale-105">
            <CalendarIcon className="h-5 w-5" />
          </span>
          <div>
            <p className="text-xs font-medium text-yimory-muted">
              {value ? 'วันที่ที่เลือก (รูปแบบมาตรฐานบนกรอบ)' : 'แตะเพื่อเปิดปฏิทินเลือกวันที่'}
            </p>
            <p className="mt-0.5 text-base sm:text-lg font-semibold text-yimory-brown">
              {value || 'เลือกวัน / เดือน / ปี (เช่น 20 Dec 2019)'}
            </p>
          </div>
        </div>
        <span className="shrink-0 rounded-full bg-white px-3 py-1 text-xs sm:text-sm font-semibold text-yimory-coral shadow-sm ring-1 ring-yimory-coral/25">
          {open ? 'ปิดปฏิทิน' : value ? 'เปลี่ยนวันที่' : 'เลือกวันที่'}
        </span>
      </button>

      {/* shadcn-style Calendar Card (ไม่มีช่องเวลา เน้นเลือกวันง่ายและสวย) */}
      {open && !disabled && (
        <div className="overflow-hidden rounded-2xl border border-yimory-border bg-white shadow-frame animate-yimory-pop">
          {/* Header: Month & Year selectors + Prev/Next */}
          <div className="flex items-center justify-between gap-2 border-b border-yimory-border/80 bg-yimory-bg/70 px-4 py-3">
            <button
              type="button"
              onClick={handlePrevMonth}
              className="flex h-9 w-9 items-center justify-center rounded-xl border border-yimory-border bg-white text-yimory-ink transition hover:bg-yimory-sand active:scale-95"
              aria-label="เดือนก่อนหน้า"
            >
              <ChevronLeft className="h-4 w-4" />
            </button>

            <div className="flex flex-1 items-center justify-center gap-2">
              <select
                value={viewMonth}
                onChange={(e) => setViewMonth(Number(e.target.value))}
                className="rounded-xl border border-yimory-border bg-white px-2.5 py-1.5 text-sm font-semibold text-yimory-ink focus:border-yimory-coral focus:outline-none"
                aria-label="เลือกเดือน"
              >
                {MONTHS_TH.map((mName, idx) => (
                  <option key={mName} value={idx}>
                    {mName} ({SHORT_MONTHS_EN[idx]})
                  </option>
                ))}
              </select>

              <select
                value={viewYear}
                onChange={(e) => setViewYear(Number(e.target.value))}
                className="rounded-xl border border-yimory-border bg-white px-2.5 py-1.5 text-sm font-semibold text-yimory-ink focus:border-yimory-coral focus:outline-none"
                aria-label="เลือกปี ค.ศ."
              >
                {yearOptions.map((y) => (
                  <option key={y} value={y}>
                    {y} (พ.ศ. {y + 543})
                  </option>
                ))}
              </select>
            </div>

            <button
              type="button"
              onClick={handleNextMonth}
              className="flex h-9 w-9 items-center justify-center rounded-xl border border-yimory-border bg-white text-yimory-ink transition hover:bg-yimory-sand active:scale-95"
              aria-label="เดือนถัดไป"
            >
              <ChevronRight className="h-4 w-4" />
            </button>
          </div>

          {/* Weekday Headers & Days Grid */}
          <div className="p-4">
            <div className="mb-2 grid grid-cols-7 text-center text-xs font-semibold text-yimory-muted">
              {WEEKDAYS.map((wd) => (
                <div key={wd} className="py-1">
                  {wd}
                </div>
              ))}
            </div>

            <div className="grid grid-cols-7 gap-1">
              {calendarCells.map((day, i) => {
                if (day === null) {
                  return <div key={`empty-${i}`} className="h-10 sm:h-11" />;
                }
                const isSelected = isSameDay(selectedDate, viewYear, viewMonth, day);
                const isToday = isSameDay(today, viewYear, viewMonth, day);

                return (
                  <button
                    key={`day-${viewYear}-${viewMonth}-${day}`}
                    type="button"
                    onClick={() => handlePickDay(day)}
                    className={`flex h-10 sm:h-11 w-full items-center justify-center rounded-xl text-sm sm:text-base font-medium transition-all duration-150 active:scale-95 ${
                      isSelected
                        ? 'bg-yimory-coral font-semibold text-white shadow-sm ring-2 ring-yimory-coral/30'
                        : isToday
                          ? 'bg-yimory-sun-soft font-semibold text-yimory-brown ring-1 ring-yimory-sun/60 hover:bg-yimory-coral-soft'
                          : 'text-yimory-ink hover:bg-yimory-sand/80'
                    }`}
                  >
                    {day}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Footer */}
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-yimory-border/80 bg-yimory-bg/60 px-4 py-3 text-xs sm:text-sm">
            <span className="text-yimory-muted">
              {value ? (
                <>
                  แสดงบนกรอบ: <strong className="font-semibold text-yimory-brown">{value}</strong>
                </>
              ) : (
                'แตะวันที่ในปฏิทินได้เลย'
              )}
            </span>
            <div className="flex items-center gap-2">
              {value && (
                <button
                  type="button"
                  onClick={() => {
                    onChange('');
                    setOpen(false);
                  }}
                  className="inline-flex items-center gap-1 rounded-full border border-yimory-border bg-white px-3 py-1.5 text-xs font-medium text-yimory-muted hover:text-rose-600"
                >
                  <X className="h-3.5 w-3.5" />
                  ล้างวันที่
                </button>
              )}
              <button
                type="button"
                onClick={() => setOpen(false)}
                className="btn-secondary px-3.5 py-1.5 text-xs"
              >
                ปิด
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
