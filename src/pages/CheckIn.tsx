import { useState } from "react";
import { Link } from "react-router-dom";
import { cartFailure } from "@/lib/cart-result";
import { toast } from "sonner";
import { AlertTriangle, Package } from "lucide-react";
import { Button } from "@monashautomation/ui/button";
import { EmptyState } from "@monashautomation/ui/empty-state";
import { Skeleton } from "@monashautomation/ui/skeleton";
import { trpc } from "@/client/trpc";
import CheckinItem from "@/components/checkin/CheckinItem";
import { QRScanner } from "@/components/ui/qr-scanner";
import { parseQrItemId } from "@/lib/qr";
import { plural } from "@/lib/format";

/** My loans: everything you have borrowed, and returning it. */
export default function CheckIn() {
  const utils = trpc.useUtils();
  const [selected, setSelected] = useState<string[]>([]);

  const {
    data: loanedItems,
    isLoading,
    error,
    refetch,
  } = trpc.itemRecord.getUserLoanedItems.useQuery();
  const loans = loanedItems ?? [];

  const checkinMut = trpc.item.checkinCart.useMutation({
    onSuccess: (result, variables) => {
      const refused = cartFailure(result);
      if (refused) {
        toast.error("Could not return those items.", { description: refused });
        void utils.itemRecord.getUserLoanedItems.invalidate();
        return;
      }
      const places = [
        ...new Set(
          loans
            .filter((l) => variables.some((v) => v.itemId === l.itemId))
            .map((l) => l.item.location?.name)
            .filter((n): n is string => !!n),
        ),
      ];
      toast.success(`Returned ${plural(variables.length, "item")}`, {
        description: places.length
          ? `Put ${variables.length === 1 ? "it" : "them"} back at ${places.join(", ")}.`
          : undefined,
      });
      setSelected([]);
      void utils.itemRecord.getUserLoanedItems.invalidate();
      void utils.itemRecord.list.invalidate();
      void utils.item.list.invalidate();
      void utils.item.browse.invalidate();
    },
    onError: (err) => {
      toast.error("Could not return those items.", {
        description: err.message,
      });
    },
  });

  const toggle = (itemId: string, on: boolean) =>
    setSelected((prev) =>
      on ? [...new Set([...prev, itemId])] : prev.filter((id) => id !== itemId),
    );

  const returnSelected = () =>
    checkinMut.mutate(selected.map((itemId) => ({ itemId, quantity: 1 })));

  const handleQRScan = (qrData: string) => {
    const itemId = parseQrItemId(qrData);
    const loan = loans.find((item) => item.itemId === itemId);
    if (!loan) {
      toast.error("That item isn't on your loans.", {
        description: "Only things you borrowed can be returned here.",
      });
      return;
    }
    if (selected.includes(loan.itemId)) {
      toast.info(`${loan.item.name} is already selected.`);
      return;
    }
    toggle(loan.itemId, true);
    toast.success(`Selected ${loan.item.name} to return`);
  };

  const allSelected = loans.length > 0 && selected.length === loans.length;

  return (
    <div className="mx-auto w-full max-w-4xl p-4 md:p-8">
      <div className="mb-6 flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-3xl font-bold">My loans</h1>
          <p className="text-muted-foreground">
            Everything you&rsquo;ve borrowed. Return things here once
            they&rsquo;re back where they live.
          </p>
        </div>
        {loans.length > 0 ? (
          <QRScanner
            onScan={handleQRScan}
            title="Scan what you're returning"
            description="Scan each item's label. The camera stays open so you can scan several."
            multiScan
          />
        ) : null}
      </div>

      {error ? (
        <EmptyState
          icon={<AlertTriangle />}
          title="Could not load your loans"
          description="Check your connection and try again."
          action={
            <Button variant="outline" onClick={() => void refetch()}>
              Try again
            </Button>
          }
        />
      ) : isLoading ? (
        <div className="space-y-3" aria-label="Loading your loans">
          {[0, 1, 2].map((i) => (
            <Skeleton key={i} className="h-20 w-full" />
          ))}
        </div>
      ) : loans.length === 0 ? (
        <EmptyState
          icon={<Package />}
          title="Nothing on loan"
          description="When you borrow something it shows up here until you return it."
          action={
            <Button asChild>
              <Link to="/assets">Browse assets</Link>
            </Button>
          }
        />
      ) : (
        <>
          <div className="mb-2 flex items-center justify-between gap-3 text-sm">
            <span className="text-muted-foreground">
              {plural(loans.length, "item")} on loan
            </span>
            <Button
              variant="ghost"
              size="sm"
              onClick={() =>
                setSelected(allSelected ? [] : loans.map((l) => l.itemId))
              }
            >
              {allSelected ? "Clear selection" : "Select all"}
            </Button>
          </div>
          <ul className="grid gap-3">
            {loans.map((record) => (
              <CheckinItem
                key={record.id}
                record={record}
                checked={selected.includes(record.itemId)}
                onCheckedChange={(on) => toggle(record.itemId, on)}
              />
            ))}
          </ul>

          <div className="sticky bottom-20 mt-4 flex flex-wrap items-center justify-between gap-3 rounded-lg border bg-card p-4 shadow-lg md:bottom-4">
            <p className="text-sm text-muted-foreground" aria-live="polite">
              {selected.length === 0
                ? "Tick what you're returning, or scan it."
                : `${plural(selected.length, "item")} selected`}
            </p>
            <Button
              size="lg"
              disabled={selected.length === 0 || checkinMut.isPending}
              onClick={returnSelected}
            >
              {checkinMut.isPending
                ? "Returning…"
                : selected.length === 0
                  ? "Return items"
                  : `Return ${plural(selected.length, "item")}`}
            </Button>
          </div>
        </>
      )}
    </div>
  );
}
