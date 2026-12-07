import { Input } from "@monashautomation/ui/input";
import { Search, X } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";

/**
 * Search that waits for you to stop typing, focuses with "/", and clears with Esc or ×.
 * Every word has to match something (name, serial, tag, location or notes).
 */
export function SearchBox({
  value,
  onChange,
  placeholder,
  resultText,
}: {
  value: string;
  onChange: (value: string) => void;
  placeholder: string;
  /** e.g. "12 items match", read out to screen readers when it changes. */
  resultText?: string;
}) {
  const id = useId();
  const ref = useRef<HTMLInputElement>(null);
  const [text, setText] = useState(value);

  useEffect(() => setText(value), [value]);

  useEffect(() => {
    if (text === value) return;
    const timer = setTimeout(() => onChange(text.trim()), 250);
    return () => clearTimeout(timer);
  }, [text, value, onChange]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const typing =
        (target?.isContentEditable ?? false) ||
        ["INPUT", "TEXTAREA", "SELECT"].includes(target?.tagName ?? "");
      if (e.key === "/" && !typing && !e.metaKey && !e.ctrlKey) {
        e.preventDefault();
        ref.current?.focus();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const clear = () => {
    setText("");
    onChange("");
    ref.current?.focus();
  };

  return (
    <div className="flex min-w-0 flex-1 flex-col gap-1">
      <label htmlFor={id} className="sr-only">
        Search
      </label>
      <div className="relative">
        <Search
          className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
          aria-hidden
        />
        <Input
          ref={ref}
          id={id}
          type="search"
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Escape" && text) {
              e.preventDefault();
              clear();
            }
          }}
          placeholder={placeholder}
          aria-describedby={`${id}-hint`}
          className="pr-20 pl-9"
          autoComplete="off"
        />
        {text ? (
          <button
            type="button"
            onClick={clear}
            aria-label="Clear search"
            className="absolute top-1/2 right-1.5 grid size-8 -translate-y-1/2 place-items-center rounded-md text-muted-foreground outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring"
          >
            <X className="size-4" aria-hidden />
          </button>
        ) : (
          <kbd className="pointer-events-none absolute top-1/2 right-3 hidden -translate-y-1/2 rounded border border-border px-1.5 text-xs text-muted-foreground sm:block">
            /
          </kbd>
        )}
      </div>
      <p id={`${id}-hint`} className="sr-only">
        Matches names, serials, tags, locations and notes. Every word has to
        match.
      </p>
      <p aria-live="polite" className="min-h-5 text-sm text-muted-foreground">
        {resultText}
      </p>
    </div>
  );
}
