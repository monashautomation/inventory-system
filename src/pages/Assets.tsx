import { useCallback, useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { useParams } from "react-router-dom";
import { keepPreviousData } from "@tanstack/react-query";
import type { inferProcedureOutput } from "@trpc/server";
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
} from "@monashautomation/ui/alert-dialog";
import { MapPin } from "lucide-react";
import { authClient } from "@/auth/client";
import { trpc } from "@/client/trpc";
import type { AppRouter } from "@/server/api/routers/_app";
import { useCart } from "@/contexts/cart-context";
import { groupItems, type ItemGroup } from "@/lib/item-groups";
import Items from "@/layouts/Items";
import { DataTable } from "@/components/data-table/data-table";
import { TableActions } from "@/components/data-table/table-actions";
import { AssetDataRows } from "@/components/data-table/asset-data-rows";
import { AddDialog } from "@/components/data-table/add-dialog";
import { ManageLocationsDialog } from "@/components/data-table/manage-locations-dialog";
import ModifyItemSheet from "@/components/item-crud/ModifyItemSheet";
import { ItemBrowser, Pager } from "@/components/browse/item-browser";
import { useBrowseView } from "@/hooks/use-browse-view";
import { ItemCards } from "@/components/browse/item-cards";
import { ItemList } from "@/components/browse/item-list";
import { ItemPanel } from "@/components/browse/item-panel";
import { SearchBox } from "@/components/browse/search-box";

type BrowseItem = inferProcedureOutput<
  AppRouter["item"]["browse"]
>["items"][number];

const Assets = () => {
  const { addItem, itemInCart, getItem } = useCart();
  const { "*": locationPath } = useParams();
  const locationId = locationPath?.split("/").filter(Boolean).pop() ?? null;

  const { data: session } = authClient.useSession();
  const isAdmin = session?.user.role === "admin";
  const userId = session?.user.id;
  const [view, setView] = useBrowseView(isAdmin);

  const [pageIndex, setPageIndex] = useState(0);
  const [pageSize, setPageSize] = useState(24);
  const [filter, setFilter] = useState("");
  const [openName, setOpenName] = useState<string | null>(null);
  const [locationsDialogOpen, setLocationsDialogOpen] = useState(false);
  const [itemToDelete, setItemToDelete] = useState<BrowseItem | null>(null);
  const [selectedItem, setSelectedItem] = useState<BrowseItem | null>(null);
  const [isSheetOpen, setIsSheetOpen] = useState(false);

  // A new place or search starts at the first page.
  useEffect(() => setPageIndex(0), [locationId, filter]);

  const { data, isLoading, error, refetch } = trpc.item.browse.useQuery(
    {
      consumable: false,
      locationId,
      filter: filter || undefined,
      page: pageIndex,
      pageSize,
    },
    { placeholderData: keepPreviousData, staleTime: 1000 },
  );

  const deleteMut = trpc.item.delete.useMutation({
    onError: (e) => toast.error(`Failed to delete item: ${e.message}`),
    onSuccess: async () => {
      toast.success("Item deleted.");
      await refetch();
    },
  });

  const items = data?.items ?? [];
  const groups = groupItems(items, userId);
  const openGroup = groups.find((g) => g.name === openName) ?? null;
  const pageCount = data?.pageCount ?? 0;

  const handleAddToCart = useCallback(
    (item: BrowseItem) => {
      if (item.stored === false) {
        toast.error(`${item.name} is for lab use and can't be borrowed.`);
        return;
      }
      if (item.ItemRecords?.[0]?.loaned) {
        toast.error(`${item.name} is on loan.`);
        return;
      }
      if (addItem({ ...item, quantity: 1 }))
        toast.success(`${item.name} added to your cart.`);
    },
    [addItem],
  );

  const handleModify = useCallback((item: BrowseItem) => {
    setSelectedItem(item);
    setIsSheetOpen(true);
  }, []);

  const handleDelete = useCallback(
    (item: BrowseItem) => setItemToDelete(item),
    [],
  );

  const getCartQuantity = useCallback(
    (id: string) => getItem(id)?.quantity ?? 0,
    [getItem],
  );

  const columns = useMemo(
    () =>
      Items({
        consumable: false,
        onAddToCart: handleAddToCart,
        onModify: handleModify,
        onDelete: handleDelete,
        itemInCart,
        getCartQuantity,
        isDeleting: deleteMut.isPending,
        isAdmin,
        currentUserId: userId,
        disableFieldSorting: true,
      }),
    [
      handleAddToCart,
      handleModify,
      handleDelete,
      itemInCart,
      getCartQuantity,
      deleteMut.isPending,
      isAdmin,
      userId,
    ],
  );

  const total = data?.totalCount ?? 0;
  const resultText = filter
    ? `${total} ${total === 1 ? "item matches" : "items match"}`
    : data
      ? `${total} ${total === 1 ? "item" : "items"}`
      : undefined;

  const open = (group: ItemGroup<BrowseItem>) => setOpenName(group.name);

  return (
    <>
      <ItemBrowser
        kind="assets"
        title="Assets"
        description="Borrow equipment, and see where everything lives"
        headerAction={
          isAdmin ? (
            <div className="flex shrink-0 gap-2">
              <Button
                variant="outline"
                onClick={() => setLocationsDialogOpen(true)}
              >
                <MapPin className="size-4" aria-hidden />
                <span className="hidden sm:inline">Manage locations</span>
              </Button>
              {view === "table" ? null : <AddDialog />}
            </div>
          ) : null
        }
        locationId={locationId}
        search={
          <SearchBox
            value={filter}
            onChange={setFilter}
            placeholder="Search name, serial, tag, place"
            resultText={resultText}
          />
        }
        view={view}
        onViewChange={setView}
        isAdmin={isAdmin}
        isLoading={isLoading && !data}
        error={error ? error.message : null}
        isEmpty={!!data && items.length === 0}
        hasQuery={!!filter}
      >
        {view === "table" ? (
          <DataTable
            columns={columns}
            data={items}
            filterKey="name"
            hideSearch
            BarComponents={(table) => (
              <TableActions
                table={table}
                onRefetch={refetch}
                isAdmin={isAdmin}
              />
            )}
            pageIndex={pageIndex}
            pageSize={pageSize}
            onPageChange={setPageIndex}
            onPageSizeChange={setPageSize}
            totalCount={data?.totalCount}
            renderRows={(table) => (
              <AssetDataRows
                table={table}
                onAddToCart={handleAddToCart}
                onModify={handleModify}
                onDelete={handleDelete}
                itemInCart={itemInCart}
                getCartQuantity={getCartQuantity}
                isDeleting={deleteMut.isPending}
                isAdmin={isAdmin}
                currentUserId={userId}
              />
            )}
          />
        ) : (
          <>
            {view === "cards" ? (
              <ItemCards
                groups={groups}
                itemInCart={itemInCart}
                onAddToCart={handleAddToCart}
                onOpen={open}
              />
            ) : (
              <ItemList
                groups={groups}
                itemInCart={itemInCart}
                onAddToCart={handleAddToCart}
                onOpen={open}
              />
            )}
            <Pager
              page={pageIndex}
              pageCount={pageCount}
              onPage={setPageIndex}
            />
          </>
        )}
      </ItemBrowser>

      <ItemPanel
        group={openGroup}
        onClose={() => setOpenName(null)}
        itemInCart={itemInCart}
        onAddToCart={handleAddToCart}
        onModify={handleModify}
        onDelete={handleDelete}
        isAdmin={isAdmin}
        isDeleting={deleteMut.isPending}
        onChanged={() => void refetch()}
      />

      {selectedItem && (
        <ModifyItemSheet
          item={selectedItem}
          open={isSheetOpen}
          onOpenChange={setIsSheetOpen}
          onSuccess={refetch}
        />
      )}

      <ManageLocationsDialog
        open={locationsDialogOpen}
        onOpenChange={setLocationsDialogOpen}
      />

      <AlertDialog
        open={!!itemToDelete}
        onOpenChange={(o) => {
          if (!o) setItemToDelete(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete {itemToDelete?.serial}?</AlertDialogTitle>
            <AlertDialogDescription>
              This deletes this one <strong>{itemToDelete?.name}</strong>. It
              can't be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              onClick={() => {
                if (itemToDelete) {
                  deleteMut.mutate({ id: itemToDelete.id });
                  setItemToDelete(null);
                }
              }}
            >
              Delete
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
};

export default Assets;
