import { defineAction, defineComponent } from "@openuidev/react-lang";
import { openuiChatLibrary } from "@openuidev/react-ui";
import { z } from "zod";
import { InlineCheckoutCard } from "@/components/assistant/InlineCheckoutCard";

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

export const CheckoutCard = defineComponent({
  name: "CheckoutCard",
  description:
    "Interactive in-thread Silangan Fresh checkout widget displaying the customer's live basket, Barangay Silangan East/West subdivision wave selector, address form, QR Ph code with Copy Exact Amount & Save QR, receipt screenshot uploader, and Place Order button. Render this directly inside Card whenever the customer asks to checkout, pay, complete their order, or place an order.",
  props: z.object({
    title: z.string().optional(),
    suggestedSubdivision: z.string().optional(),
    customerNote: z.string().optional(),
  }),
  component: ({ props }) => (
    <InlineCheckoutCard
      title={props.title}
      suggestedSubdivision={props.suggestedSubdivision}
      customerNote={props.customerNote}
    />
  ),
});

export const library = openuiChatLibrary.extend({
  components: {
    add: [{ component: CheckoutCard, slots: ["Card.children"] }],
  },
  actions: {
    add: [addToBasketAction],
  },
});
