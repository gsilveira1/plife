import type { ReactNode } from 'react';

export interface EmptyStateProps {
  title: string;
  body?: string;
  icon?: ReactNode;
  action?: ReactNode;
}

export function EmptyState({ title, body, icon, action }: EmptyStateProps) {
  return (
    <div className="flex flex-col items-center gap-3 rounded-card border border-dashed border-border bg-surface-raised p-8 text-center">
      {icon && (
        <div aria-hidden="true" className="text-4xl">
          {icon}
        </div>
      )}
      <h2 className="text-lg font-semibold text-text">{title}</h2>
      {body && <p className="max-w-prose text-sm text-text-muted">{body}</p>}
      {action}
    </div>
  );
}
