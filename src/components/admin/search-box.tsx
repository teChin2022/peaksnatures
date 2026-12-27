"use client";

import { useState } from "react";
import { Search, X } from "lucide-react";
import { cn } from "@/lib/utils";

/**
 * Search a list by submitting (Enter or the button), not on every keystroke:
 * each search is a counted query against the whole table.
 */
export function SearchBox({
  value,
  onSearch,
  label,
  placeholder,
  className,
}: {
  /** The term the list is filtered by now. */
  value: string;
  onSearch: (term: string) => void;
  label: string;
  placeholder: string;
  className?: string;
}) {
  const [draft, setDraft] = useState(value);
  // Changed from outside (Clear search, Back): the box follows.
  const [shown, setShown] = useState(value);
  if (value !== shown) {
    setShown(value);
    setDraft(value);
  }

  return (
    <form
      role="search"
      onSubmit={(e) => {
        e.preventDefault();
        onSearch(draft.trim());
      }}
      className={cn("flex w-full items-center gap-2 sm:w-96", className)}
    >
      <div className="relative flex-1">
        <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-earth-600" aria-hidden />
        <input
          type="search"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          aria-label={label}
          placeholder={placeholder}
          className={cn(
            "h-11 w-full rounded-full border border-earth-500 bg-white pl-9 text-base text-earth-900 md:h-10 md:text-sm placeholder:text-earth-600 focus:outline-none focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 [&::-webkit-search-cancel-button]:hidden",
            // Room for the clear button only when it is there, or phones cut the placeholder.
            draft ? "pr-11 md:pr-9" : "pr-3",
          )}
        />
        {draft && (
          <button
            type="button"
            onClick={() => {
              setDraft("");
              if (value) onSearch("");
            }}
            aria-label="Clear search"
            className="absolute right-0.5 top-1/2 flex size-10 -translate-y-1/2 md:right-1 md:size-8 cursor-pointer items-center justify-center rounded-full text-earth-600 hover:bg-earth-50 hover:text-brand focus:outline-none focus-visible:ring-2 focus-visible:ring-brand"
          >
            <X className="h-4 w-4" />
          </button>
        )}
      </div>
      <button
        type="submit"
        className="h-11 shrink-0 cursor-pointer rounded-full bg-brand px-4 md:h-10 text-sm font-medium text-white hover:bg-brand-hover focus:outline-none focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2"
      >
        Search
      </button>
    </form>
  );
}
