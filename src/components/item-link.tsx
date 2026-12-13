import { Link } from "react-router-dom";
import { cn } from "@/lib/utils";

/** Every mention of an item goes to its page. */
export function ItemLink({
  id,
  name,
  className,
}: {
  id: string;
  name: string;
  className?: string;
}) {
  return (
    <Link
      to={`/item/${id}`}
      className={cn(
        "font-medium text-link underline-offset-2 hover:underline focus-visible:underline",
        className,
      )}
    >
      {name}
    </Link>
  );
}
