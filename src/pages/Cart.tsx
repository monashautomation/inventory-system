import { CartDialogItem } from "@/components/cart/cart-item";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@monashautomation/ui/alert-dialog";
import { useCart } from "@/contexts/cart-context";
import { Button } from "@monashautomation/ui/button";
import { EmptyState } from "@monashautomation/ui/empty-state";
import { QRScanner } from "@/components/ui/qr-scanner";
import { ArrowLeft, ShoppingCart, Trash2 } from "lucide-react";
import { formSchema, type CartForm } from "@/components/cart/cart-dialog";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { Form } from "@monashautomation/ui/form";
import { useEffect } from "react";
import { Link, useNavigate } from "react-router-dom";
import { plural } from "@/lib/format";
import { toast } from "sonner";
import { trpc } from "@/client/trpc";
function getItemInvalidReason(
  item: ReturnType<typeof useCart>["items"][number],
): string | null {
  if (item.consumable) {
    if (item.quantity > (item.consumable.available ?? 0)) {
      return `Only ${item.consumable.available} available`;
    }

    return null;
  }

  if (item.stored === false) {
    return "Stays in the lab";
  }

  const latest = item.ItemRecords?.slice().sort(
    (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
  )[0];

  return latest?.loaned ? "Someone has borrowed it" : null;
}

export default function Cart() {
  const { items, clearCart, checkout, isCheckingOut, addItem, itemInCart } =
    useCart();
  const utils = trpc.useUtils();
  const navigate = useNavigate();

  const form = useForm<CartForm>({
    resolver: zodResolver(formSchema),
    defaultValues: {
      items: [],
    },
  });

  useEffect(() => {
    const formItems = items.map((item) => ({
      id: item.id,
      quantity: item.quantity,
    }));

    form.setValue("items", formItems);
  }, [items, form]);

  // Borrowing is done here, so go to where the things now are.
  const onSubmit = () => {
    checkout(() => void navigate("/checkin"));
  };

  // Each scan fetches independently - avoids race where scan B replaces scan A mid-flight
  const handleQRScan = async (qrData: string) => {
    let data;
    try {
      toast.info("Looking up that item…");
      data = await utils.qr.scan.fetch({ url: qrData });
    } catch (err) {
      const message =
        err instanceof Error ? err.message : "Failed to process QR code";
      toast.error(message);
      return;
    }

    if (!data) {
      toast.error("No item matches that label.");
      return;
    }

    if ("ok" in data) {
      toast.error(data.error || "That doesn't look like an item label.");
      return;
    }

    if (!data.consumable && data.stored === false) {
      toast.error(`${data.name} stays in the lab and can't be borrowed.`);
      return;
    }

    if (!data.consumable) {
      const latest = data.ItemRecords?.slice().sort(
        (a, b) =>
          new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
      )[0];
      if (latest?.loaned) {
        toast.error(`${data.name} is already on loan.`);
        return;
      }
    }

    if (!data.consumable && itemInCart(data.id)) {
      toast.info(`${data.name} is already in your cart.`);
      return;
    }

    const added = addItem({ ...data, quantity: 1 });
    if (added) {
      toast.success(`Added ${data.name} to your cart.`);
    }
  };

  const getFormIndex = (itemId: string) => {
    return items.findIndex((item) => item.id === itemId);
  };

  const invalidReasons = new Map<string, string>(
    items
      .map(
        (item) =>
          [item.id, getItemInvalidReason(item)] as [string, string | null],
      )
      .filter((entry): entry is [string, string] => entry[1] !== null),
  );
  const hasInvalidItems = invalidReasons.size > 0;

  // Calculate total items
  const totalItems = items.reduce((sum, item) => sum + item.quantity, 0);

  return (
    <div className="mx-auto w-full max-w-4xl p-4 md:p-8">
      <div className="mb-6 flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-3xl font-bold">Cart</h1>
          <p className="text-muted-foreground">
            {items.length === 0
              ? "Gather what you want to borrow, then borrow it all at once."
              : `${plural(totalItems, "item")} ready to borrow.`}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <QRScanner
            onScan={handleQRScan}
            title="Scan items to borrow"
            description="Scan each item's label to add it. The camera stays open so you can scan several."
            multiScan
          />
          {items.length > 0 && (
            <AlertDialog>
              <AlertDialogTrigger asChild>
                <Button variant="danger" size="sm">
                  <Trash2 aria-hidden />
                  Clear cart…
                </Button>
              </AlertDialogTrigger>
              <AlertDialogContent>
                <AlertDialogHeader>
                  <AlertDialogTitle>Clear your cart?</AlertDialogTitle>
                  <AlertDialogDescription>
                    This removes {plural(items.length, "item")} from your cart.
                    Nothing is borrowed or returned.
                  </AlertDialogDescription>
                </AlertDialogHeader>
                <AlertDialogFooter>
                  <AlertDialogCancel>Keep them</AlertDialogCancel>
                  <AlertDialogAction
                    onClick={clearCart}
                    className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
                  >
                    Clear cart
                  </AlertDialogAction>
                </AlertDialogFooter>
              </AlertDialogContent>
            </AlertDialog>
          )}
        </div>
      </div>

      {items.length === 0 ? (
        <EmptyState
          icon={<ShoppingCart />}
          title="Your cart is empty"
          description="Add equipment from Assets, or scan an item's label. Then borrow it all here."
          action={
            <Button asChild>
              <Link to="/assets">Browse assets</Link>
            </Button>
          }
        />
      ) : (
        <Form {...form}>
          <form onSubmit={form.handleSubmit(onSubmit)}>
            <ul className="divide-y divide-border rounded-lg border bg-card">
              {items.map((item, index) => (
                <li key={`${item.id}-${index}`} className="p-2 sm:p-3">
                  <CartDialogItem
                    item={item}
                    index={getFormIndex(item.id)}
                    form={form}
                    invalidReason={invalidReasons.get(item.id) ?? null}
                  />
                </li>
              ))}
            </ul>

            <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
              <Button variant="ghost" asChild>
                <Link to="/assets">
                  <ArrowLeft aria-hidden />
                  Add more from Assets
                </Link>
              </Button>
              <Button
                size="lg"
                type="submit"
                className="w-full sm:w-auto"
                disabled={hasInvalidItems || isCheckingOut}
              >
                {isCheckingOut
                  ? "Borrowing…"
                  : `Borrow ${plural(totalItems, "item")}`}
              </Button>
            </div>
            {hasInvalidItems && (
              <p className="mt-2 text-sm text-destructive sm:text-right">
                Remove the items marked above to borrow the rest.
              </p>
            )}
          </form>
        </Form>
      )}
    </div>
  );
}
