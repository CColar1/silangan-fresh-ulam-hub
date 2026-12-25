import { defineAction } from "@openuidev/react-lang";
import { openuiChatLibrary } from "@openuidev/react-ui";
import { z } from "zod";

export const addToBasketAction = defineAction({
  name: "AddToBasket",
  description:
    "Add an active Silangan Fresh dish to the customer's shopping basket. Pass comma-separated excludedIngredientIds (empty string if none) for Ready-to-Cook pantry exclusions.",
  params: z.object({
    dishId: z.string(),
    mode: z.enum(["rtc", "rte"]),
    qty: z.number(),
    excludedIngredientIdsCsv: z.string().optional(),
  }),
});

export const library = openuiChatLibrary.extend({
  actions: {
    add: [addToBasketAction],
  },
});
