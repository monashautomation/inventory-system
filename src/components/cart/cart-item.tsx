import { useCart, type CartItem } from "@/contexts/cart-context";
import { Trash2 } from "lucide-react";
import { Button } from "@monashautomation/ui/button";
import { NumberInput } from "@/components/inputs/numeric-input";
import { FormControl, FormField, FormItem } from "@monashautomation/ui/form";
import type { ControllerRenderProps, UseFormReturn } from "react-hook-form";
import type { CartForm } from "@/components/cart/cart-dialog";
import { ImageZoom } from "../ui/image-zoom";
import React, { useCallback, useState } from "react";
import { Skeleton } from "@monashautomation/ui/skeleton";
import { Badge } from "@monashautomation/ui/badge";
import { ItemLink } from "@/components/item-link";

interface CartDialogItemProps {
  item: CartItem;
  form: UseFormReturn<CartForm>;
  index: number;
  invalidReason: string | null;
}

export const CartDialogItem = React.memo(
  ({ item, form, index, invalidReason }: CartDialogItemProps) => {
    const { updateQty, removeItem } = useCart();
    const [imageSrc, setImageSrc] = useState(
      item.image ? `/api/items/${item.id}/image` : "",
    );
    const [isImgLoading, setIsImgLoading] = useState(true);
    const handleChangeQuantity = useCallback(
      (field: ControllerRenderProps<CartForm>) =>
        (value: number | undefined) => {
          const numericValue = typeof value === "number" ? value : 0;

          // Ensure input is valid before updating state
          if (!isNaN(numericValue)) {
            field.onChange(numericValue);
            updateQty(item.id, numericValue);
          }
        },
      [updateQty, item.id],
    );

    return (
      <div
        className={`flex w-full min-h-10 items-center justify-between gap-3 rounded-md p-1 ${invalidReason ? "border border-destructive/50 bg-danger-bg" : ""}`}
      >
        {/* Left Section - Image + Name */}
        <div className="flex min-w-0 flex-1 items-center gap-3">
          <div className="aspect-square h-12 shrink-0 overflow-hidden rounded-lg border bg-muted">
            {item.image && (
              <>
                {isImgLoading && (
                  <Skeleton className="h-full w-full rounded-lg" />
                )}
                <ImageZoom>
                  <img
                    loading="lazy"
                    src={imageSrc}
                    alt={`${item.name} preview`}
                    className={`h-full w-full object-contain ${isImgLoading ? "opacity-0" : "opacity-100"} transition-opacity`}
                    onLoad={() => setIsImgLoading(false)}
                    onError={() => {
                      setImageSrc("");
                      setIsImgLoading(false);
                    }}
                  />
                </ImageZoom>
              </>
            )}
          </div>
          <div className="flex min-w-0 flex-col text-left">
            <ItemLink
              id={item.id}
              name={item.name}
              className="truncate text-sm"
            />
            <span className="font-mono text-xs text-muted-foreground">
              {item.serial}
              {item.location?.name ? (
                <span className="font-sans"> · {item.location.name}</span>
              ) : null}
            </span>
            {invalidReason && (
              <Badge variant="danger" className="mt-1">
                {invalidReason}
              </Badge>
            )}
          </div>
        </div>

        {/* Right Section - Controls */}
        <div className="flex shrink-0 items-center gap-3">
          {item.consumable && (
            <FormField
              control={form.control}
              name={`items.${index}.quantity`}
              render={({ field }) => (
                <FormItem>
                  <FormControl>
                    <NumberInput
                      min={1}
                      max={item.consumable?.available}
                      value={item.quantity}
                      onValueChange={handleChangeQuantity(field)}
                      placeholder="Qty"
                      thousandSeparator=","
                      className="w-30"
                    />
                  </FormControl>
                </FormItem>
              )}
            />
          )}

          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="hover:bg-destructive/10"
            aria-label={`Remove ${item.name} from your cart`}
            onClick={() => removeItem(item.id)}
          >
            <Trash2 className="text-destructive" size={18} />
          </Button>
        </div>
      </div>
    );
  },
);

CartDialogItem.displayName = "CartDialogItem";
