import React, { useMemo } from 'react';
import { renderMathHtml } from '../utils/mathRenderer';

interface MathContentProps {
  html: string;
  className?: string;
}

export const MathContent: React.FC<MathContentProps> = React.memo(({ html, className = '' }) => {
  const rendered = useMemo(() => renderMathHtml(html), [html]);

  return (
    <div
      className={`math-content text-slate-900 leading-relaxed ${className}`}
      dangerouslySetInnerHTML={{ __html: rendered }}
    />
  );
});

MathContent.displayName = 'MathContent';
