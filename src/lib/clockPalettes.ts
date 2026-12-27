export interface ClockBgPreset {
  id: string;
  nameTh: string;
  nameEn: string;
  outerHex: string;
  innerHex: string;
}

export const CLOCK_BG_PRESETS: ClockBgPreset[] = [
  {
    id: 'milk_honey',
    nameTh: 'นมสดน้ำผึ้ง',
    nameEn: 'Milk & Honey',
    outerHex: '#FDFCFA',
    innerHex: '#F7E8D0',
  },
  {
    id: 'sky_peach',
    nameTh: 'ฟ้าใสลูกพีช',
    nameEn: 'Sky & Peach',
    outerHex: '#CBE4F0',
    innerHex: '#F3B79B',
  },
  {
    id: 'strawberry_milk',
    nameTh: 'นมสตรอว์เบอร์รี',
    nameEn: 'Strawberry Milk',
    outerHex: '#FDECEF',
    innerHex: '#F7C6D0',
  },
  {
    id: 'matcha_cream',
    nameTh: 'มัทฉะครีม',
    nameEn: 'Matcha Cream',
    outerHex: '#EBF4EB',
    innerHex: '#CFE3CC',
  },
  {
    id: 'butter_cloud',
    nameTh: 'ก้อนเมฆเนยสด',
    nameEn: 'Butter Cloud',
    outerHex: '#FEF9E7',
    innerHex: '#F8E3A3',
  },
  {
    id: 'lavender_mist',
    nameTh: 'ลาเวนเดอร์ละมุน',
    nameEn: 'Lavender Mist',
    outerHex: '#F4EFFA',
    innerHex: '#DFD1F2',
  },
  {
    id: 'baby_blue_cloud',
    nameTh: 'ท้องฟ้าปุยเมฆ',
    nameEn: 'Baby Blue Cloud',
    outerHex: '#E2F0FA',
    innerHex: '#FFFDF9',
  },
  {
    id: 'peach_sorbet',
    nameTh: 'ซอร์เบต์พีช',
    nameEn: 'Peach Sorbet',
    outerHex: '#FDF1EB',
    innerHex: '#F5C7B4',
  },
  {
    id: 'mint_lemon',
    nameTh: 'มิ้นต์เลมอน',
    nameEn: 'Mint & Lemon',
    outerHex: '#E7F6F2',
    innerHex: '#FDF2C5',
  },
  {
    id: 'warm_latte',
    nameTh: 'ลาเต้อุ่นๆ',
    nameEn: 'Warm Latte',
    outerHex: '#F6EFE6',
    innerHex: '#E3CEB8',
  },
];

export const SOFT_PASTEL_SWATCHES: { name: string; hex: string }[] = [
  { name: 'ขาวอุ่น', hex: '#FDFCFA' },
  { name: 'ครีมเบจ', hex: '#F6EFE6' },
  { name: 'น้ำผึ้งอ่อน', hex: '#F7E8D0' },
  { name: 'เนยสด', hex: '#FEF5D4' },
  { name: 'พีชอ่อน', hex: '#F5C7B4' },
  { name: 'ชมพูนม', hex: '#FDECEF' },
  { name: 'ฟ้าใส', hex: '#CBE4F0' },
  { name: 'ฟ้าอ่อน', hex: '#E4F0FA' },
  { name: 'เขียวมิ้นต์', hex: '#E5F5EE' },
  { name: 'มัทฉะอ่อน', hex: '#DCECD8' },
  { name: 'ลาเวนเดอร์', hex: '#EAE0F7' },
  { name: 'ลาเต้', hex: '#E3CEB8' },
];

export function resolveClockLayerColors(selectedVariant: Record<string, string> | undefined): {
  outerHex: string;
  innerHex: string;
  presetName: string | null;
} {
  const outerCustom = selectedVariant?.bg_outer;
  const innerCustom = selectedVariant?.bg_inner;
  const presetId = selectedVariant?.bg_tone;
  const preset = CLOCK_BG_PRESETS.find((p) => p.id === presetId);

  if (outerCustom && innerCustom) {
    return {
      outerHex: outerCustom,
      innerHex: innerCustom,
      presetName: preset ? `${preset.nameTh} (${preset.nameEn})` : null,
    };
  }

  if (preset) {
    return {
      outerHex: preset.outerHex,
      innerHex: preset.innerHex,
      presetName: `${preset.nameTh} (${preset.nameEn})`,
    };
  }

  // Default: Milk & Honey
  return {
    outerHex: CLOCK_BG_PRESETS[0].outerHex,
    innerHex: CLOCK_BG_PRESETS[0].innerHex,
    presetName: `${CLOCK_BG_PRESETS[0].nameTh} (${CLOCK_BG_PRESETS[0].nameEn})`,
  };
}
