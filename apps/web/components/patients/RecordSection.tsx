import type { HTMLAttributes } from 'react';
import { cn } from '@/lib/utils';

/** A titled section of a page, as the shared section card (`.panel`). */
export function RecordSection({ className, ...props }: HTMLAttributes<HTMLElement>) {
  return <section className={cn('panel', className)} {...props} />;
}

export function RecordSectionHeader({ className, ...props }: HTMLAttributes<HTMLDivElement>) {
  return <div className={cn('space-y-1.5 pb-3', className)} {...props} />;
}

export function RecordSectionContent({ className, ...props }: HTMLAttributes<HTMLDivElement>) {
  return <div className={className} {...props} />;
}

export function RecordSectionDescription({ className, ...props }: HTMLAttributes<HTMLDivElement>) {
  return (
    <div className={cn('type-label font-normal text-muted-foreground', className)} {...props} />
  );
}

export function RecordSectionTitle({
  className,
  children,
  ...props
}: HTMLAttributes<HTMLHeadingElement>) {
  return (
    <h2 className={cn('type-section-title', className)} {...props}>
      {children}
    </h2>
  );
}
