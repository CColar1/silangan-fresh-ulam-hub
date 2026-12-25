import type { Metadata } from "next";
import { UlamAssistantClient } from "@/components/assistant/UlamAssistantClient";

export const metadata: Metadata = {
  title: "Ulam & Meal Planner Assistant",
  description:
    "Ask for Barangay Silangan ulam recommendations, budget meal plans, pantry-exclusion savings, and RTC/RTE comparisons.",
};

export default function AssistantPage() {
  return <UlamAssistantClient />;
}
