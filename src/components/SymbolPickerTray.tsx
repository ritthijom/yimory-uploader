import { Ban, Check, ChevronLeft, ChevronRight } from 'lucide-react';
import { useState } from 'react';

export interface SymbolPage {
  title: string;
  items: { value: string; label: string }[];
}

export const YIMORY_SYMBOL_PAGES: SymbolPage[] = [
  {
    title: 'ยอดนิยม & น่ารัก',
    items: [
      { value: '♡', label: 'หัวใจโปร่ง' },
      { value: '♥', label: 'หัวใจทึบ' },
      { value: '★', label: 'ดาวทึบ' },
      { value: '☆', label: 'ดาวโปร่ง' },
      { value: '✦', label: 'ประกายดาว' },
      { value: '✨', label: 'วิ้งๆ' },
      { value: '✿', label: 'ดอกไม้ทึบ' },
      { value: '❀', label: 'ดอกไม้โปร่ง' },
      { value: '♕', label: 'มงกุฎ' },
      { value: '☾', label: 'พระจันทร์' },
      { value: '☀', label: 'พระอาทิตย์' },
      { value: '☁', label: 'ก้อนเมฆ' },
      { value: '♪', label: 'ตัวโน้ต' },
      { value: '∞', label: 'อินฟินิตี้' },
      { value: '🐾', label: 'อุ้งเท้า' },
      { value: '🧸', label: 'ตุ๊กตาหมี' },
      { value: '🎀', label: 'โบว์' },
      { value: '🦋', label: 'ผีเสื้อ' },
      { value: '🌈', label: 'สายรุ้ง' },
      { value: '🎂', label: 'เค้กวันเกิด' },
      { value: '🎈', label: 'ลูกโป่ง' },
    ],
  },
  {
    title: 'สัตว์น่ารัก & นักษัตร',
    items: [
      { value: '🐶', label: 'สุนัข' },
      { value: '🐱', label: 'แมว' },
      { value: '🐰', label: 'กระต่าย' },
      { value: '🐻', label: 'หมี' },
      { value: '🐼', label: 'แพนด้า' },
      { value: '🐨', label: 'โคอาล่า' },
      { value: '🐯', label: 'เสือ' },
      { value: '🦁', label: 'สิงโต' },
      { value: '🐮', label: 'วัว' },
      { value: '🐷', label: 'หมู' },
      { value: '🐸', label: 'กบ' },
      { value: '🐵', label: 'ลิง' },
      { value: '🦄', label: 'ยูนิคอร์น' },
      { value: '🐥', label: 'ลูกเจี๊ยบ' },
      { value: '🐣', label: 'ไข่ฟัก' },
      { value: '🐤', label: 'เป็ดน้อย' },
      { value: '🦕', label: 'ไดโนเสาร์' },
      { value: '🐳', label: 'วาฬ' },
      { value: '🐬', label: 'โลมา' },
      { value: '🐘', label: 'ช้าง' },
      { value: '🐉', label: 'มังกร' },
    ],
  },
  {
    title: 'อักษร & ตัวเลขวงกลม',
    items: [
      { value: 'Ⓐ', label: 'A' },
      { value: 'Ⓑ', label: 'B' },
      { value: 'Ⓒ', label: 'C' },
      { value: 'Ⓓ', label: 'D' },
      { value: 'Ⓔ', label: 'E' },
      { value: 'Ⓕ', label: 'F' },
      { value: 'Ⓖ', label: 'G' },
      { value: 'Ⓗ', label: 'H' },
      { value: 'Ⓘ', label: 'I' },
      { value: 'Ⓙ', label: 'J' },
      { value: 'Ⓚ', label: 'K' },
      { value: 'Ⓛ', label: 'L' },
      { value: 'Ⓜ', label: 'M' },
      { value: 'Ⓝ', label: 'N' },
      { value: 'Ⓞ', label: 'O' },
      { value: 'Ⓟ', label: 'P' },
      { value: 'Ⓠ', label: 'Q' },
      { value: 'Ⓡ', label: 'R' },
      { value: 'Ⓢ', label: 'S' },
      { value: 'Ⓣ', label: 'T' },
      { value: '①', label: '1' },
      { value: '②', label: '2' },
      { value: '③', label: '3' },
      { value: '④', label: '4' },
      { value: '⑤', label: '5' },
      { value: '⑥', label: '6' },
      { value: '⑦', label: '7' },
      { value: '⑧', label: '8' },
      { value: '⑨', label: '9' },
      { value: '⑩', label: '10' },
      { value: '⑪', label: '11' },
      { value: '⑫', label: '12' },
      { value: '❶', label: '1 ทึบ' },
      { value: '❷', label: '2 ทึบ' },
      { value: '❸', label: '3 ทึบ' },
    ],
  },
];

interface SymbolPickerTrayProps {
  selectedValue?: string;
  showNoneOption?: boolean;
  disabled?: boolean;
  onSelect: (symbol: string) => void;
}

export function SymbolPickerTray({
  selectedValue,
  showNoneOption = false,
  disabled = false,
  onSelect,
}: SymbolPickerTrayProps) {
  const [pageIndex, setPageIndex] = useState(0);
  const currentPage = YIMORY_SYMBOL_PAGES[pageIndex];

  const normalizedSelected =
    selectedValue === 'heart' ? '♡' : selectedValue === 'none' ? 'none' : selectedValue;

  return (
    <div className="rounded-2xl border border-yimory-border bg-yimory-bg/60 p-3.5">
      {/* ปุ่ม "ไม่ใส่สัญลักษณ์" เด่นชัดด้านบนสุด (ลูกค้าส่วนใหญ่เลือกอันนี้) */}
      {showNoneOption && (
        <button
          type="button"
          disabled={disabled}
          onClick={() => onSelect('none')}
          className={`mb-3.5 flex w-full items-center justify-between gap-2 rounded-2xl border-2 px-4 py-3 text-left transition-all duration-150 hover:scale-[1.01] active:scale-[0.98] disabled:opacity-50 ${
            normalizedSelected === 'none'
              ? 'border-yimory-coral bg-yimory-coral-soft/60 text-yimory-brown shadow-sm ring-2 ring-yimory-coral/20'
              : 'border-yimory-border bg-white text-yimory-ink hover:border-yimory-coral/50'
          }`}
        >
          <span className="inline-flex items-center gap-2.5 text-sm sm:text-base font-semibold">
            <Ban className="h-4 w-4 shrink-0 text-yimory-coral" />
            ไม่ใส่สัญลักษณ์ข้างชื่อ (แบบเรียบมินิมอล)
          </span>
          <span
            className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full border-2 ${
              normalizedSelected === 'none'
                ? 'border-yimory-coral bg-yimory-coral text-white'
                : 'border-yimory-border bg-yimory-bg'
            }`}
          >
            {normalizedSelected === 'none' && <Check className="h-3 w-3" />}
          </span>
        </button>
      )}

      {/* Category header + arrows */}
      <div className="mb-3 flex items-center justify-between gap-2">
        <span className="text-xs sm:text-sm font-medium text-yimory-muted">
          {currentPage.title}
        </span>
        <div className="flex items-center gap-1">
          <button
            type="button"
            disabled={pageIndex === 0}
            onClick={() => setPageIndex((p) => Math.max(0, p - 1))}
            className="rounded-full border border-yimory-border bg-white p-1.5 text-yimory-ink transition hover:bg-yimory-sand active:scale-95 disabled:opacity-35"
            aria-label="หน้าก่อนหน้า"
          >
            <ChevronLeft className="h-4 w-4" />
          </button>
          <button
            type="button"
            disabled={pageIndex === YIMORY_SYMBOL_PAGES.length - 1}
            onClick={() => setPageIndex((p) => Math.min(YIMORY_SYMBOL_PAGES.length - 1, p + 1))}
            className="rounded-full border border-yimory-border bg-white p-1.5 text-yimory-ink transition hover:bg-yimory-sand active:scale-95 disabled:opacity-35"
            aria-label="หน้าถัดไป"
          >
            <ChevronRight className="h-4 w-4" />
          </button>
        </div>
      </div>

      {/* Symbol Grid (7 columns like Apple) */}
      <div className="grid grid-cols-7 gap-1.5 sm:gap-2">
        {currentPage.items.map((item) => {
          const active = normalizedSelected === item.value;
          return (
            <button
              key={item.value}
              type="button"
              disabled={disabled}
              title={item.label}
              onClick={() => onSelect(item.value)}
              className={`flex h-10 sm:h-11 items-center justify-center rounded-xl border text-lg sm:text-xl transition-all duration-150 hover:scale-110 active:scale-95 disabled:opacity-50 ${
                active
                  ? 'border-yimory-coral bg-yimory-coral-soft ring-2 ring-yimory-coral/25 shadow-sm'
                  : 'border-transparent bg-white hover:border-yimory-border hover:shadow-sm'
              }`}
            >
              {item.value}
            </button>
          );
        })}
      </div>

      {/* Pagination dots */}
      <div className="mt-3 flex items-center justify-center gap-2 pt-1">
        {YIMORY_SYMBOL_PAGES.map((p, idx) => (
          <button
            key={p.title}
            type="button"
            onClick={() => setPageIndex(idx)}
            aria-label={`ไปหน้า ${p.title}`}
            className={`h-2.5 rounded-full transition-all ${
              idx === pageIndex
                ? 'w-6 bg-yimory-coral'
                : 'w-2.5 bg-yimory-border hover:bg-yimory-muted/50'
            }`}
          />
        ))}
      </div>
    </div>
  );
}
