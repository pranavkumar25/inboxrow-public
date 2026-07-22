/**
 * Design-system barrel. Import everything UI from "@/components/ui".
 * Implementation is split by role:
 *   primitives — buttons, cards, badges, stats, status
 *   forms      — inputs, fields, labels
 *   feedback   — banners, empty/loading states
 *   data       — the Row meter, sparklines, table primitives
 *   overlay    — toasts (client-only)
 */
export { cn } from "@/lib/utils";
export * from "./primitives";
export * from "./forms";
export * from "./feedback";
export * from "./data";
export * from "./overlay";
export * from "./chart";
