import { useState } from "react";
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
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@monashautomation/ui/select";
import { UserCheck } from "lucide-react";

interface AdminAssignCardProps {
  itemId: string;
  onSuccess?: () => void;
}

export function AdminAssignCard({ itemId, onSuccess }: AdminAssignCardProps) {
  const [selectedUserId, setSelectedUserId] = useState<string>("");

  const { data: users, isLoading: usersLoading } = trpc.user.list.useQuery();

  const assignMut = trpc.item.adminCheckoutCart.useMutation({
    onSuccess: (result) => {
      const refused = cartFailure(result);
      if (refused) {
        toast.error("Could not lend this item.", { description: refused });
        onSuccess?.();
        return;
      }
      const name = users?.find((u) => u.id === selectedUserId)?.name;
      toast.success(name ? `Lent to ${name}` : "Item lent", {
        description: "It now shows in their My loans.",
      });
      setSelectedUserId("");
      onSuccess?.();
    },
    onError: (error) => {
      toast.error("Could not lend this item.", { description: error.message });
    },
  });

  const handleAssign = () => {
    if (!selectedUserId) return;
    assignMut.mutate({
      targetUserId: selectedUserId,
      cart: [{ itemId, quantity: 1 }],
    });
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">Lend to a member</CardTitle>
        <CardDescription>
          Borrow it on someone's behalf, e.g. when they collect it in person.
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        <Select
          value={selectedUserId}
          onValueChange={setSelectedUserId}
          disabled={usersLoading}
        >
          <SelectTrigger className="w-full" aria-label="Member">
            <SelectValue
              placeholder={
                usersLoading ? "Loading members…" : "Choose a member"
              }
            />
          </SelectTrigger>
          <SelectContent>
            {users
              ?.slice()
              .sort((a, b) => (a.name ?? "").localeCompare(b.name ?? ""))
              .map((user) => (
                <SelectItem key={user.id} value={user.id}>
                  {user.name}
                  <span className="ml-2 text-muted-foreground text-xs">
                    {user.email}
                  </span>
                </SelectItem>
              ))}
          </SelectContent>
        </Select>

        <Button
          variant="outline"
          className="w-full"
          size="lg"
          disabled={!selectedUserId || assignMut.isPending}
          onClick={handleAssign}
        >
          <UserCheck className="h-4 w-4" />
          {assignMut.isPending ? "Lending…" : "Lend item"}
        </Button>
      </CardContent>
    </Card>
  );
}
