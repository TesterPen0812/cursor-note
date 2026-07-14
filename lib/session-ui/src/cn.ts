import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

/** Standard Tailwind class combiner used across every screen. */
export function cn(...inputs: ClassValue[]): string {
  return twMerge(clsx(inputs));
}
