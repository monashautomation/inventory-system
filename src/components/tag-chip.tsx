import type { ReactNode } from "react";
import { Badge } from "@monashautomation/ui/badge";
import { tagDotColour } from "@/lib/tag-colour";
import { cn } from "@/lib/utils";

interface TagLike {
  name: string;
  type?: string | null;
  colour?: string | null;
}

/**
 * A tag: its name in theme colours, with a small dot in the tag's own colour. The text
 * never sits on the tag colour, so it stays readable in light and dark.
 */
export function TagChip({
  tag,
  showType = false,
  className,
  children,
}: {
  tag: TagLike;
  /** Admin views show the type too, to tell same-named tags apart. */
  showType?: boolean;
  className?: string;
  /** Extra controls, e.g. a remove button. */
  children?: ReactNode;
}) {
  const dot = tagDotColour(tag.colour);
  return (
    <Badge
      variant="outline"
      className={cn("gap-1.5 font-normal", className)}
      title={tag.type ? `${tag.name} (${tag.type})` : tag.name}
    >
      <span
        aria-hidden
        className="size-2 shrink-0 rounded-full ring-1 ring-border"
        style={dot ? { backgroundColor: dot } : undefined}
      />
      {tag.name}
      {showType && tag.type ? (
        <span className="text-muted-foreground">{tag.type}</span>
      ) : null}
      {children}
    </Badge>
  );
}
