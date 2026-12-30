import { ChevronDown, ChevronUp, PencilLine, RotateCcw } from 'lucide-react';
import { useMemo, useState } from 'react';
import {
  getEditableLabelSlots,
  getModifiedSlotLabels,
  getSlotLabelFieldKey,
  TWELVE_SLOT_LABEL_PRESETS,
  type SlotLabelPreset,
} from '../lib/slotLabels';
import type { ProductSlot } from '../types/domain';

interface SlotLabelEditorProps {
  slots: ProductSlot[];
  fieldValues: Record<string, string>;
  readOnly: boolean;
  onChangeField: (key: string, value: string) => void;
  onChangeFieldsBatch: (updates: Record<string, string>) => void;
}

export function SlotLabelEditor({
  slots,
  fieldValues,
  readOnly,
  onChangeField,
  onChangeFieldsBatch,
}: SlotLabelEditorProps) {
  const editableSlots = useMemo(() => getEditableLabelSlots(slots), [slots]);
  const modifiedList = useMemo(
    () => getModifiedSlotLabels(slots, fieldValues),
    [slots, fieldValues],
  );
  const [expanded, setExpanded] = useState<boolean>(false);

  // Only show for multi-slot frames (like 12-month frame / 12-month clock)
  if (editableSlots.length < 2) return null;

  const applyPreset = (preset: SlotLabelPreset) => {
    if (readOnly) return;
    const updates: Record<string, string> = {};
    editableSlots.forEach((slot, idx) => {
      const key = getSlotLabelFieldKey(slot.slot_key);
      if (preset.labels === null) {
        updates[key] = '';
      } else {
        updates[key] = preset.labels[idx] ?? slot.label_display;
      }
    });
    onChangeFieldsBatch(updates);
  };

  const handleResetAll = () => {
    if (readOnly) return;
    const updates: Record<string, string> = {};
    for (const slot of editableSlots) {
      updates[getSlotLabelFieldKey(slot.slot_key)] = '';
    }
    onChangeFieldsBatch(updates);
  };

  return (
    <div className="mt-4 rounded-2xl border border-yimory-border bg-white shadow-soft overflow-hidden">
      <button
        type="button"
        onClick={() => setExpanded((v) => !v)}
        className="flex w-full items-center justify-between gap-3 px-4 py-3.5 text-left transition hover:bg-yimory-bg/60"
      >
        <div className="flex items-center gap-2.5 min-w-0">
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-yimory-coral-soft text-yimory-coral">
            <PencilLine className="h-4 w-4" />
          </span>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-1.5">
              <p className="text-sm sm:text-base font-semibold text-yimory-ink">
                แก้ไขชื่อเดือน / ข้อความใต้รูปทั้ง {editableSlots.length} ช่อง
              </p>
              {modifiedList.length > 0 && (
                <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[11px] font-bold text-emerald-700">
                  แก้ไขแล้ว {modifiedList.length} ช่อง
                </span>
              )}
            </div>
            <p className="text-xs text-yimory-muted">
              เปลี่ยนเป็น 1–2 ขวบ (13–23 months), ม.ค.–ธ.ค. หรือพิมพ์แก้ทีละช่องได้เอง
            </p>
          </div>
        </div>
        <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-yimory-sand/70 px-3 py-1.5 text-xs font-semibold text-yimory-brown">
          {expanded ? (
            <>
              ซ่อน <ChevronUp className="h-4 w-4" />
            </>
          ) : (
            <>
              แก้ไข <ChevronDown className="h-4 w-4" />
            </>
          )}
        </span>
      </button>

      {expanded && (
        <div className="border-t border-yimory-border/80 bg-yimory-bg/40 p-4 space-y-4">
          {/* Quick 1-Tap Presets (for 12-slot frames) */}
          {!readOnly && editableSlots.length === 12 && (
            <div>
              <div className="mb-2 flex items-center justify-between gap-2">
                <p className="text-xs font-semibold text-yimory-brown">
                  เลือกชุดข้อความสำเร็จรูป (แตะเปลี่ยนครบ 12 ช่องทันที):
                </p>
                {modifiedList.length > 0 && (
                  <button
                    type="button"
                    onClick={handleResetAll}
                    className="inline-flex items-center gap-1 text-xs font-medium text-yimory-muted hover:text-yimory-coral"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    คืนค่าเริ่มต้น
                  </button>
                )}
              </div>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                {TWELVE_SLOT_LABEL_PRESETS.map((preset) => (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => applyPreset(preset)}
                    className="flex flex-col items-start rounded-xl border border-yimory-border bg-white px-3 py-2 text-left transition hover:border-yimory-coral hover:bg-yimory-coral-soft/40 active:scale-[0.98]"
                  >
                    <span className="text-xs sm:text-sm font-semibold text-yimory-ink">
                      {preset.label}
                    </span>
                    <span className="text-[11px] text-yimory-muted">{preset.description}</span>
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Individual Editable Inputs for Every Slot */}
          <div>
            <p className="mb-2 text-xs font-semibold text-yimory-brown">
              หรือพิมพ์แก้แยกทีละช่อง (เห็นตัวอย่างเปลี่ยนบนกรอบทันที):
            </p>
            <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
              {editableSlots.map((slot, idx) => {
                const fieldKey = getSlotLabelFieldKey(slot.slot_key);
                const customVal = fieldValues[fieldKey] ?? '';
                const isModified = Boolean(customVal.trim() && customVal.trim() !== slot.label_display);

                return (
                  <div key={slot.id} className="space-y-1">
                    <label
                      htmlFor={`slot-label-input-${slot.slot_key}`}
                      className="flex items-center justify-between text-[11px] font-medium text-yimory-muted"
                    >
                      <span>
                        ช่อง {String(idx + 1).padStart(2, '0')} ({slot.label_display})
                      </span>
                      {isModified && (
                        <span className="h-1.5 w-1.5 rounded-full bg-yimory-coral" title="แก้ไขแล้ว" />
                      )}
                    </label>
                    <input
                      id={`slot-label-input-${slot.slot_key}`}
                      type="text"
                      disabled={readOnly}
                      maxLength={24}
                      value={customVal}
                      onChange={(e) => onChangeField(fieldKey, e.target.value)}
                      placeholder={slot.label_display}
                      className={`input-minimal bg-white px-3 py-2 text-xs sm:text-sm ${
                        isModified ? 'border-yimory-coral/70 font-semibold text-yimory-ink' : ''
                      }`}
                    />
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
