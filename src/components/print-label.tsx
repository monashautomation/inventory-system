import { useState } from "react";
import { Button } from "@monashautomation/ui/button";
import { NumberInput } from "./inputs/numeric-input";
import { Printer } from "lucide-react";
import { trpc } from "@/client/trpc";
import { toast } from "sonner";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@monashautomation/ui/select";

interface PrintButtonProps {
  itemId: string;
}

const MAX_VALUE = 50;
const LABEL_TYPES = [
  { value: 0, label: "Standard label" },
  { value: 1, label: "Small label" },
  { value: 2, label: "Cable label" },
] as const;

type LabelType = (typeof LABEL_TYPES)[number]["value"];

export const PrintButton = ({ itemId }: PrintButtonProps) => {
  const [quantity, setQuantity] = useState(1);
  const [labelType, setLabelType] = useState<LabelType>(0);

  const labelMut = trpc.item.printLabel.useMutation({
    retry: 1,
    onSuccess: (data) => {
      if (data.ok) {
        toast.success(
          quantity === 1
            ? "Label sent to the printer."
            : `${quantity} labels sent to the printer.`,
        );
      } else {
        toast.error(data.error);
      }
    },
    onError: (error) => {
      toast.error(
        "Could not reach the label printer. Check it is on, then try again.",
        { description: error.message },
      );
    },
  });

  const handlePrint = () => {
    labelMut.mutate({
      itemId: itemId,
      quantity: quantity,
      labelType: labelType,
    });
  };

  const isValidQuantity = quantity > 0 && !isNaN(quantity);

  return (
    <div className="flex w-full flex-col items-center gap-3">
      <Select
        value={String(labelType)}
        onValueChange={(value) => setLabelType(Number(value) as LabelType)}
      >
        <SelectTrigger className="w-full max-w-60">
          <SelectValue placeholder="Label type" />
        </SelectTrigger>
        <SelectContent>
          {LABEL_TYPES.map((option) => (
            <SelectItem key={option.value} value={String(option.value)}>
              {option.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      <div className="flex flex-wrap items-center justify-center gap-3">
        <NumberInput
          className="w-24"
          aria-label="Number of labels"
          value={quantity}
          min={1}
          max={MAX_VALUE}
          onValueChange={(val) => setQuantity(val ?? 0)}
        />
        <Button
          variant="outline"
          onClick={handlePrint}
          disabled={
            labelMut.isPending || !isValidQuantity || quantity > MAX_VALUE
          }
        >
          <Printer />
          {labelMut.isPending ? "Printing…" : "Print label"}
        </Button>
      </div>
    </div>
  );
};
