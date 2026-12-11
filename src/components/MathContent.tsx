import React, { useMemo, useState } from 'react';
import { ZoomIn } from 'lucide-react';
import { renderMathHtml } from '../utils/mathRenderer';
import { DiagramLightbox } from './DiagramLightbox';

interface MathContentProps {
  html: string;
  className?: string;
}

export const MathContent: React.FC<MathContentProps> = React.memo(({ html, className = '' }) => {
  const rendered = useMemo(() => renderMathHtml(html), [html]);
  const hasEmbeddedImage = useMemo(() => /<img\b/i.test(rendered), [rendered]);
  const [lightboxImage, setLightboxImage] = useState<{ src: string; alt: string } | null>(null);

  const handleContainerClick = (e: React.MouseEvent<HTMLDivElement>) => {
    const target = e.target;
    if (target instanceof HTMLImageElement) {
      e.stopPropagation();
      const src = target.currentSrc || target.src;
      if (src) {
        setLightboxImage({
          src,
          alt: target.alt || 'Diagram preview',
        });
      }
    }
  };

  return (
    <div className={`min-w-0 max-w-full ${className}`}>
      <div
        className="math-content text-slate-900 leading-relaxed"
        onClick={handleContainerClick}
        dangerouslySetInnerHTML={{ __html: rendered }}
      />
      {hasEmbeddedImage && (
        <p className="mt-1 inline-flex items-center gap-1 text-[11px] font-medium text-slate-500 select-none">
          <ZoomIn className="h-3 w-3 shrink-0" aria-hidden="true" />
          <span>Tap diagram to zoom</span>
        </p>
      )}
      {lightboxImage && (
        <DiagramLightbox
          src={lightboxImage.src}
          alt={lightboxImage.alt}
          onClose={() => setLightboxImage(null)}
        />
      )}
    </div>
  );
});

MathContent.displayName = 'MathContent';
