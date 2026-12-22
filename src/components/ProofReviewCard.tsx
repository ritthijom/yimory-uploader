import { CheckCircle2, Edit3, Loader2, Sparkles } from 'lucide-react';
import { useState } from 'react';
import { respondToOrderProof } from '../lib/api';
import type { Order, OrderProof } from '../types/domain';
import { AnimatedCheckmark } from './AnimatedCheckmark';

interface ProofReviewCardProps {
  orderCode: string;
  token: string;
  proofs: OrderProof[];
  onResponded: (proof: OrderProof, order: Order) => void;
}

export function ProofReviewCard({
  orderCode,
  token,
  proofs,
  onResponded,
}: ProofReviewCardProps) {
  const latest = proofs[0];
  const [showRevisionForm, setShowRevisionForm] = useState(false);
  const [feedback, setFeedback] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!latest) return null;

  const handleDecision = async (decision: 'APPROVED' | 'REVISION') => {
    if (decision === 'REVISION' && !feedback.trim()) {
      setError('กรุณาระบุรายละเอียดจุดที่ต้องการให้ทีมออกแบบแก้ไข');
      return;
    }

    setError(null);
    setSubmitting(true);
    try {
      const res = await respondToOrderProof(orderCode, token, {
        proofId: latest.id,
        decision,
        feedback: decision === 'REVISION' ? feedback.trim() : undefined,
      });
      onResponded(res.proof, res.order);
      setShowRevisionForm(false);
      setFeedback('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'ไม่สามารถส่งคำตอบได้ กรุณาลองใหม่');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="mb-6 overflow-hidden rounded-2xl border border-yimory-coral/35 bg-white shadow-soft">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-yimory-border bg-yimory-coral-soft/60 px-5 py-3.5">
        <div className="flex items-center gap-2">
          <Sparkles className="h-4 w-4 text-yimory-coral" />
          <h2 className="text-sm font-medium text-yimory-ink">
            แบบดราฟต์สำหรับตรวจสอบ (เวอร์ชัน v{latest.version})
          </h2>
        </div>
        <span
          className={`rounded-full px-2.5 py-0.5 text-xs font-medium ${
            latest.status === 'APPROVED'
              ? 'bg-emerald-100 text-emerald-800'
              : latest.status === 'REVISION'
                ? 'bg-amber-100 text-amber-900'
                : 'bg-white text-yimory-coral'
          }`}
        >
          {latest.status === 'APPROVED'
            ? 'ยืนยันแบบแล้ว'
            : latest.status === 'REVISION'
              ? 'ส่งคำขอแก้ไขแล้ว'
              : 'รอคุณตรวจสอบแบบ'}
        </span>
      </div>

      <div className="p-5">
        {latest.proof_url && (
          <div className="mb-4 overflow-hidden rounded-xl border border-yimory-border bg-yimory-bg p-2">
            <img
              src={latest.proof_url}
              alt={`Draft proof v${latest.version}`}
              className="mx-auto max-h-[520px] w-auto rounded-lg object-contain"
            />
          </div>
        )}

        {error && (
          <div className="mb-3 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-800">
            {error}
          </div>
        )}

        {latest.status === 'WAITING' ? (
          <div className="space-y-3">
            {!showRevisionForm ? (
              <div className="flex flex-col gap-2.5 sm:flex-row">
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => void handleDecision('APPROVED')}
                  className="btn-primary flex-1 py-2.5"
                >
                  {submitting ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <CheckCircle2 className="h-4 w-4" />
                  )}
                  ยืนยันแบบ (พร้อมสั่งผลิต)
                </button>
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => setShowRevisionForm(true)}
                  className="btn-secondary flex-1 py-2.5"
                >
                  <Edit3 className="h-4 w-4" />
                  ขอแก้ไขแบบ
                </button>
              </div>
            ) : (
              <div className="space-y-2.5 rounded-xl border border-yimory-border bg-yimory-bg/60 p-3.5">
                <label className="block text-xs font-medium text-yimory-ink">
                  ระบุจุดที่ต้องการแก้ไข (เช่น แก้ตัวสะกดชื่อ, ปรับขนาดรูปช่องที่ 3)
                </label>
                <textarea
                  rows={3}
                  value={feedback}
                  onChange={(e) => setFeedback(e.target.value)}
                  placeholder="พิมพ์รายละเอียดที่ต้องการแก้ไข..."
                  className="input-minimal bg-white"
                />
                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={() => {
                      setShowRevisionForm(false);
                      setError(null);
                    }}
                    className="btn-secondary text-xs"
                  >
                    ยกเลิก
                  </button>
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={() => void handleDecision('REVISION')}
                    className="btn-primary text-xs"
                  >
                    {submitting ? (
                      <>
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        กำลังส่ง...
                      </>
                    ) : (
                      'ส่งคำขอแก้ไขให้ทีมออกแบบ'
                    )}
                  </button>
                </div>
              </div>
            )}
          </div>
        ) : latest.status === 'APPROVED' ? (
          <div className="flex flex-col items-center gap-2 py-1 text-center">
            <AnimatedCheckmark size="sm" />
            <p className="text-xs font-medium text-emerald-800">
              คุณยืนยันแบบเวอร์ชัน v{latest.version} เรียบร้อยแล้ว ทีม YIMORY จะดำเนินการผลิตและจัดส่งให้ตามลำดับค่ะ
            </p>
          </div>
        ) : (
          <div className="rounded-xl border border-amber-200 bg-amber-50/70 p-3 text-xs text-amber-950">
            <p className="font-medium">คำขอแก้ไขที่ส่งไป (v{latest.version}):</p>
            <p className="mt-1 whitespace-pre-wrap">{latest.customer_feedback}</p>
          </div>
        )}
      </div>
    </div>
  );
}
