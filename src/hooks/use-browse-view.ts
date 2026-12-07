import { useState } from "react";

export type BrowseView = "list" | "cards" | "table";

const VIEW_KEY = "inventory:browse-view";

function readView(): BrowseView {
  try {
    const v = window.localStorage.getItem(VIEW_KEY);
    return v === "cards" || v === "table" ? v : "list";
  } catch {
    return "list";
  }
}

/** The view chosen on this device (List, Cards, or Table for admins). */
export function useBrowseView(
  isAdmin: boolean,
): [BrowseView, (v: BrowseView) => void] {
  const [view, setView] = useState<BrowseView>(readView);
  const set = (v: BrowseView) => {
    setView(v);
    try {
      window.localStorage.setItem(VIEW_KEY, v);
    } catch {
      // Private windows can refuse storage; the choice just isn't remembered.
    }
  };
  return [view === "table" && !isAdmin ? "list" : view, set];
}
