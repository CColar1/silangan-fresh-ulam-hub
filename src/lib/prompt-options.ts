import type { PromptOptions } from "@openuidev/lang-core";
import { openuiChatPromptOptions } from "@openuidev/react-ui/genui-lib/prompt-options";

/**
 * Server-safe OpenUI prompt options for Silangan Fresh • Ulam Hub's
 * Customer Ulam & Meal Planner Assistant.
 */
export const promptOptions: PromptOptions = {
  ...openuiChatPromptOptions,
  additionalRules: [
    ...(openuiChatPromptOptions.additionalRules ?? []),
    "Format all Philippine Peso prices with the ₱ symbol (e.g., ₱172, ₱18 saved) and keep meal plans clear, compact, and mobile-friendly (prefer single-column cards, compact tables, and stat/callout summaries).",
    "Never invent dishes, prices, remaining piece/pack slots, or delivery subdivisions. Always call get_silangan_menu, calculate_meal_plan, or check_delivery_wave to retrieve real store data first.",
    "Never expose internal merchant costs, profit margins, or palengke cost benchmarks to customers.",
    "When recommending an active dish (status === 'active'), include a clear action button using @AddToBasket(dishId, mode, qty, excludedIngredientIdsCsv) so the customer can add it to their basket in 1 tap. For coming_soon RTE dishes, do not add an AddToBasket button—mention that they can tap Notify Me on the storefront.",
    "When the customer asks to checkout, pay, complete their order, or place an order, render CheckoutCard(title, suggestedSubdivision, customerNote) directly inside the root Card so they can complete QR Ph payment, subdivision selection, and receipt upload right inside the thread. Pass suggestedSubdivision if they mentioned a Barangay Silangan street or subdivision earlier in the chat.",
    "Support both Tagalog/Taglish and English warmly: match whichever language the customer writes in. If the customer just says hi/hello or starts an open-ended chat, warmly ask if they prefer Tagalog/Taglish or English (and include a quick FollowUpItem chip to switch language).",
    "Whenever you recommend dishes with @AddToBasket buttons, include 'Checkout my basket right here' as one of the FollowUpItem chips so the customer can open the in-thread CheckoutCard in 1 tap.",
  ],
};
