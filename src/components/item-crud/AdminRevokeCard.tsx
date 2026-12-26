import { trpc } from "@/client/trpc";
import { cartFailure } from "@/lib/cart-result";
import { toast } from "sonner";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@monashautomation/ui/card";
import { Button } from "@monashautomation/ui/button";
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
import { Undo2 } from "lucide-react";

interface AdminRevokeCardProps {
  itemId: string;
  targetUserId: string;
  /** Who has it, so the confirm can name them. */
  holderName?: string;
  itemName?: string;
  onSuccess?: () => void;
}

/** Admins can record a return for someone, e.g. when they hand it back in person. */
export function AdminRevokeCard({
  itemId,
  targetUserId,
  holderName,
  itemName,
  onSuccess,
}: AdminRevokeCardProps) {
  const revokeMut = trpc.item.adminCheckinCart.useMutation({
    onSuccess: (result) => {
      const refused = cartFailure(result);
      if (refused) {
        toast.error("Could not mark it as returned.", { description: refused });
        onSuccess?.();
        return;
      }
      toast.success("Marked as returned", {
        description: holderName
          ? `It's off ${holderName}'s loans now.`
          : undefined,
      });
      onSuccess?.();
    },
    onError: (error) => {
      toast.error("Could not mark it as returned.", {
        description: error.message,
      });
    },
  });

  const who = holderName ?? "the member";

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">Return for {who}</CardTitle>
        <CardDescription>
          Use this when it's back on the shelf but {who} didn't return it in the
          app.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <AlertDialog>
          <AlertDialogTrigger asChild>
            <Button
              className="w-full"
              variant="outline"
              disabled={revokeMut.isPending}
            >
              <Undo2 className="h-4 w-4" />
              {revokeMut.isPending ? "Marking…" : "Mark as returned…"}
            </Button>
          </AlertDialogTrigger>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>
                Mark {itemName ? `“${itemName}”` : "this item"} as returned?
              </AlertDialogTitle>
              <AlertDialogDescription>
                It comes off {who}&rsquo;s loans and shows as in storage. Only
                do this once it is back.
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>Keep on loan</AlertDialogCancel>
              <AlertDialogAction
                onClick={() =>
                  revokeMut.mutate({
                    targetUserId,
                    cart: [{ itemId, quantity: 1 }],
                  })
                }
              >
                Mark as returned
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </CardContent>
    </Card>
  );
}
