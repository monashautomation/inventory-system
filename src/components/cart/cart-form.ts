import z from "zod";

/** The cart page form: each item and how many. */
const cartItemSchema = z.object({
  id: z.uuid(),
  quantity: z
    .number()
    .min(1, "Quantity must be at least 1")
    .int("Quantity must be a whole number"),
});

export const formSchema = z.object({
  items: z.array(cartItemSchema),
});

export type CartForm = z.infer<typeof formSchema>;
