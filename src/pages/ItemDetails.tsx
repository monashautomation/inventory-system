import { validate as isValidUUID } from "uuid";
import { Link, useNavigate, useParams } from "react-router-dom";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "@monashautomation/ui/card";
import { TagChip } from "@/components/tag-chip";
import { QRCodeCanvas } from "qrcode.react";
import { trpc } from "@/client/trpc";
import ErrorPage from "./Error";
import Loading from "@/components/misc/loading";
import { ImageZoom } from "@/components/ui/image-zoom";
import { useRef, useState } from "react";
import { Skeleton } from "@monashautomation/ui/skeleton";
import RestockForm from "@/components/item-crud/RestockForm";
import { AdminAssignCard } from "@/components/item-crud/AdminAssignCard";
import { AdminRevokeCard } from "@/components/item-crud/AdminRevokeCard";
import { authClient } from "@/auth/client";
import { PrintButton } from "@/components/print-label";
import { Button } from "@monashautomation/ui/button";
import { Textarea } from "@monashautomation/ui/textarea";
import { cartFailure } from "@/lib/cart-result";
import { reachServer } from "@/lib/reach-server";
import { toast } from "sonner";
import {
  Pencil,
  X,
  Check,
  Upload,
  Trash2,
  MoreHorizontal,
  ArrowRightToLine,
  ShoppingCart,
  Link2,
  PackagePlus,
} from "lucide-react";
import { Dialog } from "@monashautomation/ui/dialog";
import { RequestConsumableDialog } from "@/components/request-consumable-dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@monashautomation/ui/dropdown-menu";
import { ItemStatusBadge } from "@/components/data-table/item-status-badge";
import { getLoanState } from "@/lib/loan";
import {
  formatDate,
  formatDateTime,
  formatDaysAgo,
  formatMoney,
  MOVEMENT_LABEL,
  movementKind,
  plural,
} from "@/lib/format";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@monashautomation/ui/alert-dialog";

interface ItemDetailsProps {
  passedId?: string;
  callback?: () => void;
}

const ItemDetails = ({ passedId, callback }: ItemDetailsProps) => {
  const { id } = useParams();
  const { data: session, isPending } = authClient.useSession();

  const itemId = passedId ?? id;

  const [isImgLoading, setIsImgLoading] = useState(true);
  const [isUploading, setIsUploading] = useState(false);
  const [showGroupDialog, setShowGroupDialog] = useState(false);
  const [showDeleteGroupDialog, setShowDeleteGroupDialog] = useState(false);
  const [isRequestOpen, setIsRequestOpen] = useState(false);
  const [isApplyingToGroup, setIsApplyingToGroup] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const navigate = useNavigate();
  const validId = !!itemId && isValidUUID(itemId);
  const safeId = validId ? itemId : "";

  // Hooks run before any early return (React needs the same order every render).
  const { data: qrData, isLoading: qrIsLoading } = trpc.qr.generateUrl.useQuery(
    { id: safeId },
    { enabled: validId },
  );
  const { data, isLoading, error, refetch } = trpc.item.get.useQuery(
    { id: safeId },
    { enabled: validId },
  );

  const { data: imageUrl, refetch: refetchImage } =
    trpc.item.getImageUrl.useQuery(
      { id: safeId },
      { enabled: validId && !!data?.image },
    );

  const { data: siblingCount } = trpc.item.countByName.useQuery(
    { id: safeId },
    { enabled: validId && !!data },
  );

  const utils = trpc.useUtils();
  const afterLoanChange = async () => {
    await refetch();
    callback?.();
    void utils.item.list.invalidate();
    void utils.item.browse.invalidate();
    void utils.itemRecord.getUserLoanedItems.invalidate();
  };
  const checkoutMut = trpc.item.checkoutCart.useMutation({
    onSuccess: async (result) => {
      const refused = cartFailure(result);
      if (refused) {
        toast.error("Could not borrow this item.", { description: refused });
        await afterLoanChange();
        return;
      }
      toast.success("Item borrowed", {
        description:
          "It's on loan to you now. Return it from My loans when you're done.",
        action: { label: "My loans", onClick: () => void navigate("/checkin") },
      });
      await afterLoanChange();
    },
    onError: (err) =>
      toast.error("Could not borrow this item.", { description: err.message }),
  });
  const checkinMut = trpc.item.checkinCart.useMutation({
    onSuccess: async (result) => {
      const refused = cartFailure(result);
      if (refused) {
        toast.error("Could not return this item.", { description: refused });
        await afterLoanChange();
        return;
      }
      toast.success("Item returned", {
        description: data?.location?.name
          ? `Please put it back at ${data.location.name}.`
          : undefined,
      });
      await afterLoanChange();
    },
    onError: (err) =>
      toast.error("Could not return this item.", { description: err.message }),
  });

  const handleImageUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setIsUploading(true);
    setIsImgLoading(true);
    try {
      const body = new FormData();
      body.append("image", file);
      const res = await reachServer(`/api/items/${itemId}/image`, {
        method: "POST",
        body,
        credentials: "include",
      });
      if (!res.ok) {
        const err = await res
          .json()
          .catch(() => ({ message: "Upload failed" }));
        throw new Error(
          (err as { message?: string }).message ?? "Upload failed",
        );
      }
      await refetch();
      await refetchImage();
      toast.success("Image updated");
      if (siblingCount && siblingCount > 0) {
        setShowGroupDialog(true);
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Upload failed");
    } finally {
      setIsUploading(false);
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  };

  const handleApplyToGroup = async () => {
    setIsApplyingToGroup(true);
    try {
      const res = await reachServer(
        `/api/items/${itemId}/image/apply-to-group`,
        {
          method: "POST",
          credentials: "include",
        },
      );
      if (!res.ok) throw new Error("Failed to apply image to group");
      const result = (await res.json()) as { updated: number };
      toast.success(`Image added to ${plural(result.updated, "other unit")}`);
    } catch {
      toast.error("Failed to apply image to group.");
    } finally {
      setIsApplyingToGroup(false);
      setShowGroupDialog(false);
    }
  };

  const handleImageDelete = async () => {
    setIsUploading(true);
    try {
      const res = await reachServer(`/api/items/${itemId}/image`, {
        method: "DELETE",
        credentials: "include",
      });
      if (!res.ok) throw new Error("Delete failed");
      await refetch();
      await refetchImage();
      toast.success("Image removed");
      if (siblingCount && siblingCount > 0) {
        setShowDeleteGroupDialog(true);
      }
    } catch {
      toast.error("Failed to remove image.");
    } finally {
      setIsUploading(false);
    }
  };

  const handleDeleteFromGroup = async () => {
    setIsApplyingToGroup(true);
    try {
      const res = await reachServer(
        `/api/items/${itemId}/image/apply-to-group`,
        {
          method: "DELETE",
          credentials: "include",
        },
      );
      if (!res.ok) throw new Error("Failed to remove image from group");
      const result = (await res.json()) as { updated: number };
      toast.success(
        `Image removed from ${plural(result.updated, "other unit")}`,
      );
    } catch {
      toast.error("Failed to remove image from group.");
    } finally {
      setIsApplyingToGroup(false);
      setShowDeleteGroupDialog(false);
    }
  };

  const onRestock = async () => {
    await refetch();
    callback?.();
  };

  if (!validId || !itemId) {
    return (
      <ErrorPage
        title="This link doesn't point to an item"
        message="Check the link, or find the item in Assets."
      />
    );
  }

  if (isLoading || isPending) {
    return (
      <div className="py-10 flex justify-center">
        <Loading />
      </div>
    );
  }

  if (error) {
    return (
      <ErrorPage
        title="Could not load this item"
        message="Check your connection and try again."
      />
    );
  }
  if (!data) {
    return (
      <ErrorPage
        title="Item not found"
        message="It may have been removed. Find it in Assets instead."
      />
    );
  }

  const latestRecord = data.ItemRecords?.slice().sort(
    (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
  )[0];
  const isLabUse = data.stored === false;
  const isInUse = latestRecord?.loaned ?? false;
  const { state: loanState, heldByMe } = getLoanState(data, session?.user.id);
  const isAdmin = session?.user.role === "admin";
  const canCheckOut = !data.consumable && loanState === "stored";
  const canCheckIn = !data.consumable && loanState === "loaned" && heldByMe;
  const allRecords = (data.ItemRecords ?? [])
    .slice()
    .sort(
      (a, b) =>
        new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
    );
  // Members get their own records from the server (plus who has it now); the full
  // history is for admins.
  const historyRecords = isAdmin
    ? allRecords
    : allRecords.filter((r) => r.actionByUserId === session?.user.id);
  const recentRecords = historyRecords.slice(0, 5);

  return (
    <div className="@container p-2 max-w-6xl mx-auto space-y-2">
      {/* Laid out by the space it gets (it also opens in the narrow item panel), not the window. */}
      <div className="grid grid-cols-1 @3xl:grid-cols-3 gap-6">
        {/* Main Content Card */}
        <Card className="min-w-0 @3xl:col-span-2">
          <CardHeader className="flex flex-col @md:flex-row @md:items-start @md:justify-between gap-4">
            <div className="space-y-2">
              <div>
                <CardTitle className="text-2xl break-words">
                  {data?.name}
                </CardTitle>
                <p className="text-sm text-muted-foreground break-words">
                  <span className="font-mono">{data?.serial}</span>
                  {data?.location?.name ? ` · ${data.location.name}` : ""}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <ItemStatusBadge state={loanState} heldByMe={heldByMe} />
                {loanState === "loaned" &&
                latestRecord?.actionBy &&
                !heldByMe ? (
                  <span className="text-sm text-muted-foreground">
                    with {latestRecord.actionBy.name}, borrowed{" "}
                    {formatDaysAgo(latestRecord.createdAt)}
                  </span>
                ) : null}
              </div>
            </div>

            <div className="flex items-start gap-3">
              {data?.image && (
                <div className="relative h-20 w-20">
                  {isImgLoading && (
                    <Skeleton className="h-full w-full rounded-md bg-muted" />
                  )}
                  {imageUrl && (
                    <ImageZoom>
                      <img
                        loading="lazy"
                        src={imageUrl}
                        alt={`${data.name} preview`}
                        className={`max-h-20 rounded-md object-contain border ${isImgLoading ? "opacity-0" : "opacity-100"} transition-opacity`}
                        onLoad={() => setIsImgLoading(false)}
                        onError={() => setIsImgLoading(false)}
                      />
                    </ImageZoom>
                  )}
                </div>
              )}

              {/* One primary action, based on what you can do with this item. */}
              {canCheckOut && (
                <Button
                  onClick={() => checkoutMut.mutate([{ itemId, quantity: 1 }])}
                  disabled={checkoutMut.isPending}
                >
                  <ShoppingCart />
                  {checkoutMut.isPending ? "Borrowing…" : "Borrow"}
                </Button>
              )}
              {data.consumable && (
                <Button onClick={() => setIsRequestOpen(true)}>
                  <PackagePlus />
                  Request more
                </Button>
              )}
              {canCheckIn && (
                <Button
                  onClick={() => checkinMut.mutate([{ itemId, quantity: 1 }])}
                  disabled={checkinMut.isPending}
                >
                  <ArrowRightToLine />
                  {checkinMut.isPending ? "Returning…" : "Return"}
                </Button>
              )}

              {isAdmin && (
                <>
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="image/jpeg,image/png,image/webp,image/gif"
                    className="hidden"
                    onChange={handleImageUpload}
                  />
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <Button
                        variant="outline"
                        size="icon"
                        aria-label="More actions"
                      >
                        <MoreHorizontal />
                      </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end">
                      <DropdownMenuItem
                        disabled={isUploading}
                        onSelect={() => fileInputRef.current?.click()}
                      >
                        <Upload className="h-4 w-4" />
                        {data?.image ? "Replace image" : "Upload image"}
                      </DropdownMenuItem>
                      {data?.image && (
                        <DropdownMenuItem
                          variant="destructive"
                          disabled={isUploading}
                          onSelect={() => void handleImageDelete()}
                        >
                          <Trash2 className="h-4 w-4" />
                          Remove image
                        </DropdownMenuItem>
                      )}
                    </DropdownMenuContent>
                  </DropdownMenu>
                </>
              )}
            </div>
          </CardHeader>
          <CardContent className="space-y-6">
            {/* Basic Information */}
            {loanState === "loaned" && !heldByMe ? (
              <p className="rounded-md bg-info-bg px-3 py-2 text-sm text-info">
                Need it? Ask {latestRecord?.actionBy?.name ?? "whoever has it"}{" "}
                when they&rsquo;ll be done, or look for another unit in Assets.
              </p>
            ) : isLabUse ? (
              <p className="rounded-md bg-muted px-3 py-2 text-sm">
                This one stays in the lab, so it can&rsquo;t be borrowed. Use it
                there.
              </p>
            ) : null}
            <Section title="Details">
              <dl className="grid grid-cols-1 @md:grid-cols-2 gap-x-6 gap-y-3">
                <InfoRow
                  label="Serial"
                  value={<span className="font-mono">{data.serial}</span>}
                />
                <InfoRow
                  label="Kept at"
                  value={data?.location?.name ?? "No location set"}
                />
                {isInUse && latestRecord?.actionBy && (
                  <InfoRow
                    label="On loan to"
                    value={`${latestRecord.actionBy.name} (since ${formatDate(latestRecord.createdAt)})`}
                  />
                )}
                {data.consumable ? (
                  <InfoRow
                    label="In stock"
                    value={`${data.consumable.available} of ${data.consumable.total}${data.consumable.minStock ? ` (reorder at ${data.consumable.minStock})` : ""}`}
                  />
                ) : null}
                {data.cost ? (
                  <InfoRow label="Value" value={formatMoney(data.cost)} />
                ) : null}
              </dl>
            </Section>

            {/* Recent history, with the full list one tap away */}
            <Section title={isAdmin ? "History" : "Your history"}>
              {recentRecords.length ? (
                <ul className="mt-2 divide-y divide-border text-sm">
                  {recentRecords.map((r) => (
                    <li
                      key={r.id}
                      className="flex flex-wrap items-center justify-between gap-x-3 gap-y-0.5 py-1.5"
                    >
                      <span className="min-w-0">
                        {
                          MOVEMENT_LABEL[
                            movementKind({ loaned: r.loaned, item: data })
                          ]
                        }
                        {data.consumable ? ` ${r.quantity}` : ""} by{" "}
                        {r.actionBy?.name ?? "someone"}
                      </span>
                      <span className="text-muted-foreground">
                        {formatDate(r.createdAt)}
                      </span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="mt-2 text-sm text-muted-foreground">
                  {isAdmin
                    ? data.consumable
                      ? "No one has taken any yet."
                      : "No one has borrowed it yet."
                    : data.consumable
                      ? "You haven't taken any."
                      : "You haven't borrowed it."}
                </p>
              )}
              {historyRecords.length > 0 ? (
                <Button
                  variant="link"
                  size="sm"
                  className="mt-1 h-auto px-0"
                  asChild
                >
                  <Link to={`/activity?item=${itemId}`}>
                    {historyRecords.length > recentRecords.length
                      ? `See all ${historyRecords.length} records`
                      : "Open in Activity"}
                  </Link>
                </Button>
              ) : null}
            </Section>

            {/* Tags */}
            <Section title="Tags">
              <div className="flex flex-wrap gap-2 mt-2">
                {data?.tags.length ? (
                  data.tags.map((tag) => <TagChip key={tag.id} tag={tag} />)
                ) : (
                  <span className="text-sm text-muted-foreground">
                    No tags.
                  </span>
                )}
              </div>
            </Section>

            {/* Notes */}
            <ItemNotes itemId={itemId} data={data} onSaved={refetch} />

            <p className="text-xs text-muted-foreground">
              Added {formatDate(data.createdAt)} · Last changed{" "}
              {formatDate(data.updatedAt)}
            </p>
          </CardContent>
        </Card>

        <div className="min-w-0 @3xl:col-span-1 space-y-6">
          {/* Sidebar - QR code and label printing */}
          <Card className="h-fit">
            <CardHeader>
              <CardTitle className="text-base">Label</CardTitle>
            </CardHeader>
            <CardContent className="flex flex-col items-center gap-3">
              {qrIsLoading || !qrData ? (
                <Skeleton className="h-[140px] w-[140px]" />
              ) : typeof qrData === "string" ? (
                <QRCodeCanvas
                  value={qrData}
                  size={140}
                  bgColor="#ffffff"
                  fgColor="#000000"
                  level="H"
                  includeMargin
                />
              ) : (
                <div className="text-destructive">
                  {qrData?.error || "Failed to load QR code"}
                </div>
              )}
              {typeof qrData === "string" && (
                <Button
                  variant="ghost"
                  size="sm"
                  className="text-link"
                  onClick={() => {
                    navigator.clipboard
                      .writeText(qrData)
                      .then(() => toast.success("Link copied"))
                      .catch(() => toast.error("Could not copy the link."));
                  }}
                >
                  <Link2 />
                  Copy link
                </Button>
              )}
              <PrintButton itemId={itemId} />
            </CardContent>
          </Card>

          {session?.user.role === "admin" && data.consumable && (
            <Card>
              <CardHeader>
                <CardTitle className="text-base">Restock</CardTitle>
              </CardHeader>
              <CardContent className="flex flex-col items-center">
                <RestockForm item={data} callback={onRestock} />
              </CardContent>
            </Card>
          )}

          {session?.user.role === "admin" &&
            !data.consumable &&
            !isLabUse &&
            !isInUse && (
              <AdminAssignCard
                itemId={itemId}
                onSuccess={async () => {
                  await refetch();
                  callback?.();
                }}
              />
            )}

          {session?.user.role === "admin" &&
            !data.consumable &&
            !isLabUse &&
            isInUse &&
            latestRecord?.actionByUserId && (
              <AdminRevokeCard
                itemId={itemId}
                targetUserId={latestRecord.actionByUserId}
                holderName={latestRecord.actionBy?.name}
                itemName={data.name}
                onSuccess={async () => {
                  await refetch();
                  callback?.();
                }}
              />
            )}
        </div>
      </div>

      <Dialog open={isRequestOpen} onOpenChange={setIsRequestOpen}>
        {isRequestOpen && data.consumable ? (
          <RequestConsumableDialog
            item={data}
            onClose={() => setIsRequestOpen(false)}
          />
        ) : null}
      </Dialog>

      <AlertDialog
        open={showDeleteGroupDialog}
        onOpenChange={setShowDeleteGroupDialog}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Remove image from all versions?</AlertDialogTitle>
            <AlertDialogDescription>
              There {siblingCount === 1 ? "is" : "are"}{" "}
              <strong>{siblingCount}</strong> other item
              {siblingCount === 1 ? "" : "s"} named &ldquo;{data?.name}&rdquo;.
              Remove the image from all of them too?
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={isApplyingToGroup}>
              No, just this one
            </AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              onClick={(e) => {
                e.preventDefault();
                void handleDeleteFromGroup();
              }}
              disabled={isApplyingToGroup}
            >
              {isApplyingToGroup ? "Removing…" : "Yes, remove from all"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog open={showGroupDialog} onOpenChange={setShowGroupDialog}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Apply image to all versions?</AlertDialogTitle>
            <AlertDialogDescription>
              There {siblingCount === 1 ? "is" : "are"}{" "}
              <strong>{siblingCount}</strong> other item
              {siblingCount === 1 ? "" : "s"} named &ldquo;{data?.name}&rdquo;.
              Apply this image to all of them?
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={isApplyingToGroup}>
              No, just this one
            </AlertDialogCancel>
            <AlertDialogAction
              onClick={(e) => {
                e.preventDefault();
                void handleApplyToGroup();
              }}
              disabled={isApplyingToGroup}
            >
              {isApplyingToGroup ? "Applying…" : "Yes, apply to all"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
};

interface ItemNotesProps {
  itemId: string;
  data: {
    notes?: string | null;
    notesUpdatedAt?: Date | string | null;
    notesUpdatedBy?: { id: string; name: string } | null;
  };
  onSaved: () => void;
}

const ItemNotes = ({ itemId, data, onSaved }: ItemNotesProps) => {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(data.notes ?? "");

  const updateNote = trpc.item.updateNote.useMutation({
    onSuccess: () => {
      toast.success("Note saved");
      setEditing(false);
      onSaved();
    },
    onError: (err) => {
      toast.error("Could not save the note.", { description: err.message });
    },
  });

  const handleEdit = () => {
    setDraft(data.notes ?? "");
    setEditing(true);
  };

  const handleCancel = () => {
    setEditing(false);
    setDraft(data.notes ?? "");
  };

  const handleSave = () => {
    updateNote.mutate({ id: itemId, notes: draft });
  };

  return (
    <Section title="Notes">
      <div className="space-y-2">
        <p className="text-xs text-muted-foreground">
          Anyone signed in can read and edit these notes.
        </p>
        {editing ? (
          <div className="space-y-2">
            <Textarea
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              aria-label="Notes"
              placeholder="e.g. Battery holds about 2 hours; charger is in the bag."
              className="min-h-[80px] resize-y"
              maxLength={2000}
            />
            <div className="flex gap-2">
              <Button
                size="sm"
                onClick={handleSave}
                disabled={updateNote.isPending}
              >
                <Check className="h-3.5 w-3.5 mr-1" />
                {updateNote.isPending ? "Saving…" : "Save note"}
              </Button>
              <Button
                size="sm"
                variant="outline"
                onClick={handleCancel}
                disabled={updateNote.isPending}
              >
                <X className="h-3.5 w-3.5 mr-1" />
                Cancel
              </Button>
            </div>
          </div>
        ) : (
          <div className="space-y-1">
            <div className="flex items-start justify-between gap-2">
              <p className="min-w-0 text-sm whitespace-pre-wrap break-words">
                {data.notes ?? (
                  <span className="text-muted-foreground italic">
                    No notes yet.
                  </span>
                )}
              </p>
              <Button
                size="sm"
                variant="ghost"
                className="flex-shrink-0"
                onClick={handleEdit}
              >
                <Pencil className="h-3.5 w-3.5 mr-1" />
                {data.notes ? "Edit note" : "Add note"}
              </Button>
            </div>
            {data.notesUpdatedBy && data.notesUpdatedAt && (
              <p className="text-xs text-muted-foreground">
                Last edited by {data.notesUpdatedBy.name} on{" "}
                {formatDateTime(data.notesUpdatedAt)}
              </p>
            )}
          </div>
        )}
      </div>
    </Section>
  );
};

// Reusable Section Component
const Section = ({
  title,
  children,
}: {
  title: string;
  children: React.ReactNode;
}) => (
  <section>
    <h3 className="font-semibold text-lg mb-2">{title}</h3>
    {children}
  </section>
);

// Reusable Field Row
const InfoRow = ({
  label,
  value,
}: {
  label: string;
  value: React.ReactNode;
}) => (
  <div className="min-w-0">
    <dt className="text-sm text-muted-foreground">{label}</dt>
    <dd className="break-words">{value}</dd>
  </div>
);

export default ItemDetails;
