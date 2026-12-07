import { useCallback, useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { useParams } from "react-router-dom";
import { keepPreviousData } from "@tanstack/react-query";
import type { inferProcedureOutput } from "@trpc/server";
import { Dialog } from "@monashautomation/ui/dialog";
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
import { authClient } from "@/auth/client";
import { trpc } from "@/client/trpc";
import type { AppRouter } from "@/server/api/routers/_app";
import { useCart } from "@/contexts/cart-context";
import { groupItems, type ItemGroup } from "@/lib/item-groups";
import Items from "@/layouts/Items";
import { DataTable } from "@/components/data-table/data-table";
import { TableActions } from "@/components/data-table/table-actions";
import { AddDialog } from "@/components/data-table/add-dialog";
import { RequestConsumableDialog } from "@/components/request-consumable-dialog";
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

const Consumables = () => {
  const { itemInCart, getItem } = useCart();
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
  const [isRequestOpen, setIsRequestOpen] = useState(false);
  const [selectedItem, setSelectedItem] = useState<BrowseItem | null>(null);
  const [isSheetOpen, setIsSheetOpen] = useState(false);
  const [itemToDelete, setItemToDelete] = useState<BrowseItem | null>(null);

  // A new place or search starts at the first page.
  useEffect(() => setPageIndex(0), [locationId, filter]);

  const { data, isLoading, error, refetch } = trpc.item.browse.useQuery(
    {
      consumable: true,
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

  // Consumables aren't borrowed: the button asks for more to be bought.
  const handleRequest = useCallback((item: BrowseItem) => {
    setSelectedItem(item);
    setIsRequestOpen(true);
  }, []);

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
        consumable: true,
        onAddToCart: handleRequest,
        onModify: handleModify,
        onDelete: handleDelete,
        itemInCart,
        getCartQuantity,
        isDeleting: deleteMut.isPending,
        callback: () => void refetch(),
        isAdmin,
        currentUserId: userId,
        disableFieldSorting: true,
      }),
    [
      handleRequest,
      handleModify,
      handleDelete,
      itemInCart,
      getCartQuantity,
      deleteMut.isPending,
      refetch,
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
        kind="consumables"
        title="Consumables"
        description="Stock the lab uses up, and asking for more"
        headerAction={
          isAdmin && view !== "table" ? <AddDialog defaultConsumable /> : null
        }
        locationId={locationId}
        search={
          <SearchBox
            value={filter}
            onChange={setFilter}
            placeholder="Search name, tag, place"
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
                defaultConsumable
                isAdmin={isAdmin}
              />
            )}
            pageIndex={pageIndex}
            pageSize={pageSize}
            onPageChange={setPageIndex}
            onPageSizeChange={setPageSize}
            totalCount={data?.totalCount}
          />
        ) : (
          <>
            {view === "cards" ? (
              <ItemCards
                groups={groups}
                itemInCart={itemInCart}
                onAddToCart={handleRequest}
                onOpen={open}
              />
            ) : (
              <ItemList
                groups={groups}
                itemInCart={itemInCart}
                onAddToCart={handleRequest}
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
        onAddToCart={handleRequest}
        onModify={handleModify}
        onDelete={handleDelete}
        isAdmin={isAdmin}
        isDeleting={deleteMut.isPending}
        onChanged={() => void refetch()}
      />

      <Dialog open={isRequestOpen} onOpenChange={setIsRequestOpen}>
        {selectedItem && (
          <RequestConsumableDialog
            item={selectedItem}
            onClose={() => setIsRequestOpen(false)}
          />
        )}
      </Dialog>

      {selectedItem && (
        <ModifyItemSheet
          item={selectedItem}
          open={isSheetOpen}
          onOpenChange={setIsSheetOpen}
          onSuccess={refetch}
        />
      )}

      <AlertDialog
        open={!!itemToDelete}
        onOpenChange={(o) => {
          if (!o) setItemToDelete(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete {itemToDelete?.name}?</AlertDialogTitle>
            <AlertDialogDescription>
              This deletes it and its stock count. It can't be undone.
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

export default Consumables;
