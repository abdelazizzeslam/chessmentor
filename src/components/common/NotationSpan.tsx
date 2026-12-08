import type { ReactNode } from 'react';

interface NotationSpanProps {
  children: ReactNode;
  className?: string;
}

export function NotationSpan({ children, className = '' }: NotationSpanProps) {
  return (
    <span dir="ltr" className={`font-mono-ltr inline-block ${className}`}>
      {children}
    </span>
  );
}
