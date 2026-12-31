interface ProductSymbolIconProps {
  slug?: string | null;
  layoutType?: string | null;
  name?: string | null;
  className?: string;
}

/**
 * Clean symbolic category thumbnail (44–54px) representing each YIMORY product family.
 * Never displays customer photos — safe for public/mobile order list scanning.
 */
export function ProductSymbolIcon({
  slug,
  layoutType,
  name,
  className = 'h-12 w-12',
}: ProductSymbolIconProps) {
  const s = (slug ?? '').toLowerCase();
  const lt = (layoutType ?? '').toLowerCase();
  const n = (name ?? '').toLowerCase();

  // 1. 12-Month First Year Collage Frame (grid_ring)
  if (lt === 'grid_ring' || s.includes('12m') && !s.includes('clock')) {
    return (
      <div
        aria-hidden="true"
        className={`flex shrink-0 items-center justify-center rounded-xl border border-[#EAE8E5] bg-[#FAF8F5] text-[#6E5646] ${className}`}
      >
        <svg viewBox="0 0 40 40" fill="none" className="h-7 w-7">
          <rect
            x="5"
            y="4"
            width="30"
            height="32"
            rx="3.5"
            fill="#FFFFFF"
            stroke="#8B6F5C"
            strokeWidth="1.75"
          />
          {/* Top 4 slots */}
          <rect x="8.5" y="7.5" width="4.5" height="4.5" rx="1" fill="#E8D8CC" />
          <rect x="14.5" y="7.5" width="4.5" height="4.5" rx="1" fill="#F2DDD4" />
          <rect x="20.5" y="7.5" width="4.5" height="4.5" rx="1" fill="#E8D8CC" />
          <rect x="26.5" y="7.5" width="4.5" height="4.5" rx="1" fill="#F2DDD4" />
          {/* Side slots */}
          <rect x="8.5" y="13.5" width="4.5" height="4.5" rx="1" fill="#F2DDD4" />
          <rect x="26.5" y="13.5" width="4.5" height="4.5" rx="1" fill="#E8D8CC" />
          <rect x="8.5" y="19.5" width="4.5" height="4.5" rx="1" fill="#E8D8CC" />
          <rect x="26.5" y="19.5" width="4.5" height="4.5" rx="1" fill="#F2DDD4" />
          {/* Center highlight */}
          <rect
            x="15"
            y="14"
            width="10"
            height="10"
            rx="2"
            fill="#FDF1ED"
            stroke="#C65137"
            strokeWidth="1.4"
          />
          {/* Bottom 4 slots */}
          <rect x="8.5" y="25.5" width="4.5" height="4.5" rx="1" fill="#F2DDD4" />
          <rect x="14.5" y="25.5" width="4.5" height="4.5" rx="1" fill="#E8D8CC" />
          <rect x="20.5" y="25.5" width="4.5" height="4.5" rx="1" fill="#F2DDD4" />
          <rect x="26.5" y="25.5" width="4.5" height="4.5" rx="1" fill="#E8D8CC" />
        </svg>
      </div>
    );
  }

  // 2. 12-Month Clock Frame (clock_ring)
  if (lt === 'clock_ring' || s.includes('clock') || n.includes('นาฬิกา')) {
    return (
      <div
        aria-hidden="true"
        className={`flex shrink-0 items-center justify-center rounded-xl border border-[#EAE8E5] bg-[#F7F6FA] text-[#5B4D7A] ${className}`}
      >
        <svg viewBox="0 0 40 40" fill="none" className="h-7 w-7">
          <rect
            x="5"
            y="5"
            width="30"
            height="30"
            rx="4"
            fill="#FFFFFF"
            stroke="#7B6B9B"
            strokeWidth="1.75"
          />
          <circle cx="20" cy="20" r="10.5" stroke="#D7CEE9" strokeWidth="1.5" strokeDasharray="2 2.2" />
          <circle cx="20" cy="20" r="6" fill="#F1EDFC" stroke="#624696" strokeWidth="1.4" />
          <path d="M20 16.5V20L22.5 21.5" stroke="#624696" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </div>
    );
  }

  // 3. 4×6 White Minimal Pair Frames (unlimited_pairs)
  if (lt === 'unlimited_pairs' || s.includes('4x6') || n.includes('4×6') || n.includes('4x6')) {
    return (
      <div
        aria-hidden="true"
        className={`flex shrink-0 items-center justify-center rounded-xl border border-[#EAE8E5] bg-[#F4F8F6] text-[#1D6B4F] ${className}`}
      >
        <svg viewBox="0 0 40 40" fill="none" className="h-7 w-7">
          {/* Back frame */}
          <rect
            x="14"
            y="5"
            width="20"
            height="25"
            rx="2.5"
            fill="#FFFFFF"
            stroke="#8CB8A6"
            strokeWidth="1.6"
          />
          <rect x="17" y="8" width="14" height="19" rx="1.2" fill="#E5F6ED" />
          {/* Front frame */}
          <rect
            x="6"
            y="10"
            width="20"
            height="25"
            rx="2.5"
            fill="#FFFFFF"
            stroke="#146145"
            strokeWidth="1.75"
          />
          <rect x="9" y="13" width="14" height="19" rx="1.2" fill="#F5FBF8" stroke="#CBEAD9" strokeWidth="1" />
          <circle cx="13.5" cy="18" r="1.8" fill="#146145" opacity="0.65" />
          <path d="M10.5 29L15 23.5L18.2 26.8L20.5 24.5L22.5 29H10.5Z" fill="#77B99D" opacity="0.7" />
        </svg>
      </div>
    );
  }

  // 4. Pet / Illustration Single Frame (single_canvas)
  if (lt === 'single_canvas' || s.includes('pet') || n.includes('สัตว์เลี้ยง') || n.includes('ภาพวาด') || n.includes('รูปวาด')) {
    return (
      <div
        aria-hidden="true"
        className={`flex shrink-0 items-center justify-center rounded-xl border border-[#EAE8E5] bg-[#FDF6F2] text-[#B8573B] ${className}`}
      >
        <svg viewBox="0 0 40 40" fill="none" className="h-7 w-7">
          <rect
            x="7"
            y="5"
            width="26"
            height="30"
            rx="3.5"
            fill="#FFFFFF"
            stroke="#C65137"
            strokeWidth="1.75"
          />
          <rect x="11" y="9" width="18" height="22" rx="1.8" fill="#FDF1ED" />
          <path
            d="M20 24.2C20 24.2 14.5 20.9 14.5 17.5C14.5 15.8 15.8 14.5 17.3 14.5C18.4 14.5 19.4 15.1 20 16C20.6 15.1 21.6 14.5 22.7 14.5C24.2 14.5 25.5 15.8 25.5 17.5C25.5 20.9 20 24.2 20 24.2Z"
            fill="#C65137"
            opacity="0.82"
          />
        </svg>
      </div>
    );
  }

  // 5. Fallback generic frame symbol (clean, distinct even for newly added products)
  return (
    <div
      aria-hidden="true"
      className={`flex shrink-0 items-center justify-center rounded-xl border border-[#EAE8E5] bg-[#F7F6F4] text-[#6B6560] ${className}`}
    >
      <svg viewBox="0 0 40 40" fill="none" className="h-7 w-7">
        <rect
          x="6"
          y="6"
          width="28"
          height="28"
          rx="3.5"
          fill="#FFFFFF"
          stroke="#7A736E"
          strokeWidth="1.75"
        />
        <rect x="10" y="10" width="20" height="20" rx="1.5" fill="#F4F2EF" />
        <circle cx="15.5" cy="15.5" r="2" fill="#A69F98" />
        <path d="M11.5 27.5L17.2 21.2L21.5 25.2L24.5 22.2L28.5 27.5H11.5Z" fill="#B9B2AB" />
      </svg>
    </div>
  );
}

/**
 * Short display product name for mobile list rows (removes redundant parenthetical details
 * while preserving clarity — full product name & variants live in the detail panel).
 */
export function getShortProductName(name?: string | null): string {
  if (!name) return 'ไม่ระบุสินค้า';
  const trimmed = name.trim();
  const map: Record<string, string> = {
    'กรอบรูปเก็บความทรงจำ 12 เดือนแรก': 'กรอบรูป 12 เดือนแรก',
    'กรอบรูปนาฬิกา 12 เดือน (Clock Frame)': 'กรอบรูปนาฬิกา 12 เดือน',
    'กรอบรูปภาพวาดสัตว์เลี้ยง (1 ช่อง)': 'กรอบรูปภาพวาดสัตว์เลี้ยง',
    'กรอบขาวพร้อมพิมพ์รูป 4×6 นิ้ว': 'กรอบขาว 4×6 นิ้ว',
  };
  if (map[trimmed]) return map[trimmed];
  return trimmed.replace(/\s*\([^)]*\)\s*/g, ' ').replace(/\s+/g, ' ').trim() || trimmed;
}
