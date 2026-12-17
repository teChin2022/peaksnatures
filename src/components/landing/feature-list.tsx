import type { ReactNode } from "react";

export interface Feature {
  icon: ReactNode;
  title: string;
  description: ReactNode;
}

/** `<nw>` in a message keeps a Thai compound whole where Chrome's dictionary splits it (ราย|ได้, บริการ|เสริม, Walk-|in). */
export const nw = (chunks: ReactNode) => <span className="whitespace-nowrap">{chunks}</span>;

/** The icon + title + line rows of the "why" and host sections: one pattern, so the two can't drift apart. */
export function FeatureList({ items }: { items: Feature[] }) {
  return (
    <ul>
      {items.map((item, idx) => (
        <li
          key={item.title}
          className={`flex items-start gap-5 py-6 ${idx < items.length - 1 ? "border-b border-line" : ""}`}
        >
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-pine-mist">{item.icon}</div>
          <div>
            <h3 className="mb-1 text-base font-semibold text-ink">{item.title}</h3>
            <div className="text-sm leading-relaxed text-ink-2 text-balance">{item.description}</div>
          </div>
        </li>
      ))}
    </ul>
  );
}
