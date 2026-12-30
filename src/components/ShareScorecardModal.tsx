import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { Download, Loader2, Share2, X } from 'lucide-react';
import type { ExamAttempt } from '../types/exam';
import { formatDurationShort } from '../utils/scoring';
import { registerOverlayBackHandler } from '../utils/historyNav';
import { useBodyScrollLock } from '../hooks/useBodyScrollLock';
import { downloadBlobFile, downloadDataUrlFile } from '../utils/fileDownload';

interface ShareScorecardModalProps {
  attempt: ExamAttempt;
  onClose: () => void;
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

function wrapText(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  maxLines: number
): string[] {
  const words = text.split(/\s+/).filter(Boolean);
  if (words.length === 0) return [text];
  const lines: string[] = [];
  let current = '';
  let idx = 0;

  while (idx < words.length) {
    const word = words[idx];
    const candidate = current ? `${current} ${word}` : word;
    if (ctx.measureText(candidate).width <= maxWidth) {
      current = candidate;
      idx += 1;
      continue;
    }

    if (lines.length === maxLines - 1) {
      // On the last allowed line, truncate the remaining text with an ellipsis
      const rest = [current, ...words.slice(idx)].filter(Boolean).join(' ');
      let clipped = rest;
      while (clipped.length > 1 && ctx.measureText(`${clipped}…`).width > maxWidth) {
        clipped = clipped.slice(0, -1);
      }
      lines.push(`${clipped.trimEnd()}…`);
      return lines;
    }

    if (current) {
      lines.push(current);
      current = word;
      idx += 1;
    } else {
      let chunk = word;
      while (chunk.length > 1 && ctx.measureText(`${chunk}…`).width > maxWidth) {
        chunk = chunk.slice(0, -1);
      }
      lines.push(`${chunk}…`);
      idx += 1;
      current = '';
    }
  }

  if (current) lines.push(current);
  return lines.length > 0 ? lines : [text];
}

async function generateScorecardBlob(attempt: ExamAttempt): Promise<{
  blob: Blob;
  dataUrl: string;
}> {
  const W = 960;
  const H = 1200;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Could not initialize canvas context.');

  // Soft-blue vertical gradient backdrop
  const bg = ctx.createLinearGradient(0, 0, W, H);
  bg.addColorStop(0, '#F0F6FF');
  bg.addColorStop(0.55, '#F8FAFF');
  bg.addColorStop(1, '#E6EEFE');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);

  // Decorative wave arcs
  ctx.strokeStyle = 'rgba(37, 99, 235, 0.08)';
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.arc(W - 80, 90, 260, 0, Math.PI * 2);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(90, H - 100, 320, 0, Math.PI * 2);
  ctx.stroke();

  // Main white card
  const cardX = 56;
  const cardY = 56;
  const cardW = W - 112;
  const cardH = H - 112;
  ctx.save();
  ctx.shadowColor = 'rgba(15, 23, 42, 0.08)';
  ctx.shadowBlur = 40;
  ctx.shadowOffsetY = 16;
  ctx.fillStyle = '#FFFFFF';
  drawRoundedRect(ctx, cardX, cardY, cardW, cardH, 40);
  ctx.fill();
  ctx.restore();
  ctx.strokeStyle = '#DCE5F2';
  ctx.lineWidth = 2;
  drawRoundedRect(ctx, cardX, cardY, cardW, cardH, 40);
  ctx.stroke();

  // Brand logo mark
  drawRoundedRect(ctx, cardX + 52, cardY + 50, 68, 68, 18);
  ctx.fillStyle = '#0F172A';
  ctx.fill();
  ctx.fillStyle = '#FFFFFF';
  ctx.font = '800 22px system-ui, -apple-system, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('JEE', cardX + 86, cardY + 78);
  ctx.fillStyle = '#10B981';
  drawRoundedRect(ctx, cardX + 68, cardY + 96, 36, 7, 4);
  ctx.fill();

  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = '#0F172A';
  ctx.font = '700 30px system-ui, -apple-system, sans-serif';
  ctx.fillText('JEE CBT Practice', cardX + 140, cardY + 80);
  ctx.fillStyle = '#64748B';
  ctx.font = '600 18px system-ui, -apple-system, sans-serif';
  ctx.fillText('PERFORMANCE SCORECARD', cardX + 140, cardY + 108);

  // Date pill on top-right
  const dateStr = new Date(attempt.submittedAt).toLocaleDateString(undefined, {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
  ctx.font = '600 18px system-ui, -apple-system, sans-serif';
  const dateW = ctx.measureText(dateStr).width + 36;
  drawRoundedRect(ctx, cardX + cardW - 52 - dateW, cardY + 62, dateW, 44, 22);
  ctx.fillStyle = '#EFF6FF';
  ctx.fill();
  ctx.fillStyle = '#2563EB';
  ctx.textAlign = 'center';
  ctx.fillText(dateStr, cardX + cardW - 52 - dateW / 2, cardY + 90);

  // Divider
  ctx.strokeStyle = '#EEF2F8';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(cardX + 52, cardY + 150);
  ctx.lineTo(cardX + cardW - 52, cardY + 150);
  ctx.stroke();

  // Test Title
  ctx.textAlign = 'left';
  ctx.fillStyle = '#0F172A';
  ctx.font = '700 38px system-ui, -apple-system, sans-serif';
  const titleLines = wrapText(ctx, attempt.paperTitle, cardW - 104, 2);
  let y = cardY + 216;
  for (const line of titleLines) {
    ctx.fillText(line, cardX + 52, y);
    y += 48;
  }

  // Hero Score Panel
  const scoreBoxY = y + 14;
  drawRoundedRect(ctx, cardX + 52, scoreBoxY, cardW - 104, 196, 28);
  const scoreGrad = ctx.createLinearGradient(cardX + 52, scoreBoxY, cardX + cardW - 52, scoreBoxY + 196);
  scoreGrad.addColorStop(0, '#1E3A8A');
  scoreGrad.addColorStop(1, '#2563EB');
  ctx.fillStyle = scoreGrad;
  ctx.fill();

  const scorePct =
    attempt.maxMarks > 0 ? Math.round((attempt.totalScore / attempt.maxMarks) * 100) : 0;
  ctx.fillStyle = 'rgba(255,255,255,0.78)';
  ctx.font = '600 18px system-ui, -apple-system, sans-serif';
  ctx.fillText('TOTAL SCORE', cardX + 88, scoreBoxY + 52);

  ctx.textAlign = 'right';
  ctx.font = '800 50px system-ui, -apple-system, sans-serif';
  const accStr = `${attempt.accuracy.toFixed(1)}%`;
  const accW = ctx.measureText(accStr).width;
  const maxLeftHeroW = Math.max(220, cardW - 176 - accW - 44);

  ctx.textAlign = 'left';
  const mainScoreStr = `${attempt.totalScore}`;
  const maxScoreStr = `/ ${attempt.maxMarks}`;
  let heroFontPx = 84;
  let maxFontPx = 38;
  while (heroFontPx > 46) {
    ctx.font = `800 ${heroFontPx}px system-ui, -apple-system, sans-serif`;
    const sw = ctx.measureText(mainScoreStr).width;
    ctx.font = `700 ${maxFontPx}px system-ui, -apple-system, sans-serif`;
    const mw = ctx.measureText(maxScoreStr).width;
    if (sw + 10 + mw <= maxLeftHeroW) break;
    heroFontPx -= 6;
    maxFontPx = Math.max(24, Math.round(heroFontPx * 0.45));
  }

  ctx.fillStyle = '#FFFFFF';
  ctx.font = `800 ${heroFontPx}px system-ui, -apple-system, sans-serif`;
  ctx.fillText(mainScoreStr, cardX + 88, scoreBoxY + 142);
  const scoreW = ctx.measureText(mainScoreStr).width;
  ctx.fillStyle = 'rgba(255,255,255,0.72)';
  ctx.font = `700 ${maxFontPx}px system-ui, -apple-system, sans-serif`;
  ctx.fillText(maxScoreStr, cardX + 98 + scoreW, scoreBoxY + 138);

  // Right metrics inside hero box
  ctx.textAlign = 'right';
  ctx.fillStyle = 'rgba(255,255,255,0.78)';
  ctx.font = '600 17px system-ui, -apple-system, sans-serif';
  ctx.fillText('ACCURACY', cardX + cardW - 88, scoreBoxY + 52);
  ctx.fillStyle = '#6EE7B7';
  ctx.font = '800 50px system-ui, -apple-system, sans-serif';
  ctx.fillText(accStr, cardX + cardW - 88, scoreBoxY + 114);
  const attemptedTotal = attempt.totalCorrect + attempt.totalWrong + (attempt.totalPartial ?? 0);
  const questionTotal = attemptedTotal + attempt.totalUnattempted;
  ctx.fillStyle = 'rgba(255,255,255,0.85)';
  ctx.font = '600 17px system-ui, -apple-system, sans-serif';
  ctx.fillText(
    `${attemptedTotal}/${questionTotal} att · ${scorePct}% Score · ${formatDurationShort(attempt.totalTimeSeconds)}`,
    cardX + cardW - 88,
    scoreBoxY + 158
  );

  // Quick C / W / (P) / U summary strip
  const stripY = scoreBoxY + 226;
  const pills = [
    { label: 'Correct', value: `${attempt.totalCorrect}`, color: '#059669', bg: '#ECFDF5' },
    { label: 'Wrong', value: `${attempt.totalWrong}`, color: '#DC2626', bg: '#FEF2F2' },
    ...(attempt.totalPartial && attempt.totalPartial > 0
      ? [{ label: 'Partial', value: `${attempt.totalPartial}`, color: '#B45309', bg: '#FFFBEB' }]
      : []),
    { label: 'Skipped', value: `${attempt.totalUnattempted}`, color: '#475569', bg: '#F1F5F9' },
  ];
  const colW = (cardW - 104 - 16 * (pills.length - 1)) / pills.length;
  pills.forEach((p, idx) => {
    const px = cardX + 52 + idx * (colW + 16);
    drawRoundedRect(ctx, px, stripY, colW, 100, 22);
    ctx.fillStyle = p.bg;
    ctx.fill();
    ctx.textAlign = 'center';
    ctx.fillStyle = p.color;
    ctx.font = '800 38px system-ui, -apple-system, sans-serif';
    ctx.fillText(p.value, px + colW / 2, stripY + 52);
    ctx.fillStyle = '#64748B';
    ctx.font = '600 16px system-ui, -apple-system, sans-serif';
    ctx.fillText(p.label, px + colW / 2, stripY + 82);
  });

  // Subject Breakdown Bars
  const subY = stripY + 148;
  ctx.textAlign = 'left';
  ctx.fillStyle = '#0F172A';
  ctx.font = '700 24px system-ui, -apple-system, sans-serif';
  ctx.fillText('Subject Accuracy Breakdown', cardX + 52, subY);
  const extraSubjectsCount = Math.max(0, attempt.subjectStats.length - 4);
  if (extraSubjectsCount > 0) {
    ctx.textAlign = 'right';
    ctx.fillStyle = '#64748B';
    ctx.font = '600 17px system-ui, -apple-system, sans-serif';
    ctx.fillText(`+${extraSubjectsCount} more`, cardX + cardW - 52, subY);
    ctx.textAlign = 'left';
  }

  const visibleSubjects = attempt.subjectStats.slice(0, 4);
  let barY = subY + 42;
  if (visibleSubjects.length === 0) {
    ctx.fillStyle = '#64748B';
    ctx.font = '500 20px system-ui, -apple-system, sans-serif';
    ctx.fillText('Single-section attempt recorded.', cardX + 52, barY + 10);
  } else {
    for (const s of visibleSubjects) {
      const rightLabel = `${s.score}/${s.maxMarks}  ·  ${s.accuracy.toFixed(0)}%`;
      ctx.font = '700 20px system-ui, -apple-system, sans-serif';
      const rightW = ctx.measureText(rightLabel).width;

      ctx.fillStyle = '#0F172A';
      ctx.font = '700 22px system-ui, -apple-system, sans-serif';
      ctx.textAlign = 'left';
      const maxSubjectW = Math.max(80, cardW - 104 - rightW - 24);
      let subjLabel = s.subject;
      if (ctx.measureText(subjLabel).width > maxSubjectW) {
        while (subjLabel.length > 1 && ctx.measureText(`${subjLabel}…`).width > maxSubjectW) {
          subjLabel = subjLabel.slice(0, -1);
        }
        subjLabel = `${subjLabel.trimEnd()}…`;
      }
      ctx.fillText(subjLabel, cardX + 52, barY);

      ctx.textAlign = 'right';
      ctx.fillStyle = '#334155';
      ctx.font = '700 20px system-ui, -apple-system, sans-serif';
      ctx.fillText(rightLabel, cardX + cardW - 52, barY);

      // Bar track
      const trackW = cardW - 104;
      drawRoundedRect(ctx, cardX + 52, barY + 16, trackW, 20, 10);
      ctx.fillStyle = '#EEF2F8';
      ctx.fill();

      if (s.accuracy > 0) {
        const fillPct = Math.max(0.03, Math.min(1, s.accuracy / 100));
        drawRoundedRect(ctx, cardX + 52, barY + 16, trackW * fillPct, 20, 10);
        ctx.fillStyle = s.accuracy >= 75 ? '#10B981' : s.accuracy >= 50 ? '#F59E0B' : '#EF4444';
        ctx.fill();
      }

      barY += 74;
    }
  }

  // Footer Branding
  ctx.strokeStyle = '#EEF2F8';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(cardX + 52, cardY + cardH - 100);
  ctx.lineTo(cardX + cardW - 52, cardY + cardH - 100);
  ctx.stroke();

  ctx.textAlign = 'left';
  ctx.fillStyle = '#64748B';
  ctx.font = '600 18px system-ui, -apple-system, sans-serif';
  ctx.fillText('Practiced on JEE Main CBT', cardX + 52, cardY + cardH - 54);
  ctx.textAlign = 'right';
  ctx.fillStyle = '#2563EB';
  ctx.font = '700 19px system-ui, -apple-system, sans-serif';
  ctx.fillText('jee-main-cbt-pwa.vercel.app', cardX + cardW - 52, cardY + cardH - 54);

  const dataUrl = canvas.toDataURL('image/png');
  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('PNG export failed.'))), 'image/png');
  });
  return { blob, dataUrl };
}

export const ShareScorecardModal: React.FC<ShareScorecardModalProps> = ({ attempt, onClose }) => {
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [pngBlob, setPngBlob] = useState<Blob | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  useBodyScrollLock(true);

  useEffect(() => {
    const unregister = registerOverlayBackHandler('share-scorecard-modal', onClose);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => {
      unregister();
      window.removeEventListener('keydown', onKey);
    };
  }, [onClose]);

  useEffect(() => {
    let active = true;
    void generateScorecardBlob(attempt)
      .then(({ blob, dataUrl }) => {
        if (!active) return;
        setPngBlob(blob);
        setPreviewUrl(dataUrl);
      })
      .catch((err) => {
        if (!active) return;
        setError(err instanceof Error ? err.message : 'Failed to generate scorecard image.');
      });
    return () => {
      active = false;
    };
  }, [attempt]);

  const filename = `JEE_Scorecard_${attempt.testId.replace(/[^a-zA-Z0-9_-]/g, '_')}.png`;

  const handleDownload = async () => {
    if (!previewUrl && !pngBlob) return;
    try {
      const outcome = pngBlob
        ? await downloadBlobFile(filename, pngBlob, 'exports/test results')
        : await downloadDataUrlFile(filename, previewUrl!, 'image/png', 'exports/test results');
      setNotice(
        outcome === 'native'
          ? `Saved ${filename} to jee cbt/exports/test results.`
          : 'Scorecard PNG downloaded.'
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save scorecard PNG.');
    }
  };

  const handleShare = async () => {
    if (!pngBlob) {
      handleDownload();
      return;
    }
    try {
      const file = new File([pngBlob], filename, { type: 'image/png' });
      if (
        typeof navigator !== 'undefined' &&
        typeof navigator.share === 'function' &&
        (!navigator.canShare || navigator.canShare({ files: [file] }))
      ) {
        await navigator.share({
          title: attempt.paperTitle,
          text: `Scored ${attempt.totalScore}/${attempt.maxMarks} (${attempt.accuracy.toFixed(1)}% accuracy) on ${attempt.paperTitle}!`,
          files: [file],
        });
        setNotice('Scorecard shared.');
      } else {
        handleDownload();
        setNotice('Direct share unavailable on this browser — PNG downloaded instead.');
      }
    } catch (err) {
      if ((err as { name?: string })?.name !== 'AbortError') {
        handleDownload();
      }
    }
  };

  if (typeof document === 'undefined') return null;

  return createPortal(
    <div
      className="fixed inset-0 z-[80] flex items-end justify-center bg-[#0F172A]/60 sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Shareable Scorecard PNG"
      onClick={onClose}
    >
      <div
        className="flex max-h-[90dvh] w-full max-w-md flex-col overflow-hidden rounded-t-3xl bg-white shadow-2xl sm:rounded-3xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="shrink-0 flex items-center justify-between gap-2 border-b border-[#EEF2F8] px-5 pt-5 pb-3">
          <div>
            <h2 className="font-display text-lg font-bold text-[#0F172A]">Share Scorecard</h2>
            <p className="text-xs text-[#64748B]">Branded PNG ready to save or share</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close scorecard preview"
            className="inline-flex h-9 w-9 items-center justify-center rounded-full bg-[#F1F5F9] text-[#475569] hover:bg-[#E2E8F0]"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 py-4 space-y-3">
          <div className="overflow-hidden rounded-2xl border border-[#E6ECF5] bg-[#F4F7FC]">
            {error ? (
              <p className="p-6 text-center text-xs font-medium text-[#DC2626]">{error}</p>
            ) : previewUrl ? (
              <img
                src={previewUrl}
                alt={`${attempt.paperTitle} scorecard preview`}
                className="block h-auto w-full"
              />
            ) : (
              <div className="flex h-72 items-center justify-center gap-2 text-xs font-semibold text-[#64748B]">
                <Loader2 className="h-4 w-4 animate-spin text-[#2563EB]" aria-hidden="true" />
                Generating scorecard...
              </div>
            )}
          </div>

          {notice && (
            <p className="rounded-xl bg-[#ECFDF5] px-3 py-2 text-center text-xs font-medium text-[#065F46]">
              {notice}
            </p>
          )}
        </div>

        <div className="shrink-0 grid grid-cols-2 gap-2.5 border-t border-[#EEF2F8] bg-white px-5 pt-3 pb-[calc(1rem+env(safe-area-inset-bottom))]">
          <button
            type="button"
            disabled={!previewUrl}
            onClick={handleDownload}
            className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-2xl border border-[#DCE5F2] bg-white px-4 py-2 text-xs font-semibold text-[#0F172A] hover:bg-[#F8FAFC] disabled:opacity-50"
          >
            <Download className="h-4 w-4" aria-hidden="true" />
            Download PNG
          </button>
          <button
            type="button"
            disabled={!previewUrl}
            onClick={() => void handleShare()}
            className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-2xl bg-[#2563EB] px-4 py-2 text-xs font-semibold text-white hover:bg-[#1E3A8A] disabled:opacity-50"
          >
            <Share2 className="h-4 w-4" aria-hidden="true" />
            Share
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
};
