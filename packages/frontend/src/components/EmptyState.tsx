import type { ReactNode } from "react";

/**
 * The "you need to do something first" card. Shared by every page that gates on
 * a wallet connection so the four routes stay visually identical when empty.
 */
export function EmptyState({
  title,
  body,
  action,
}: {
  title: string;
  body: string;
  action?: ReactNode;
}) {
  return (
    <div className="panel mx-auto max-w-md p-6 text-center sm:p-8">
      <h1 className="mb-2 text-lg font-medium text-gray-1000">{title}</h1>
      <p className="text-[13px] leading-relaxed text-gray-900">{body}</p>
      {action && <div className="mt-6 flex justify-center">{action}</div>}
    </div>
  );
}
