import { clsx, type ClassValue } from "clsx"
import { twMerge } from "tailwind-merge"

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs))
}

export function formatPrice(price: number) {
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: 0
  }).format(price)
}

export function formatDate(dateString: string) {
  return new Intl.DateTimeFormat('en-IN', {
    year: 'numeric',
    month: 'long',
    day: 'numeric'
  }).format(new Date(dateString))
}

// Display-only cleanup for names/statuses stored in the database.
export function formatCategoryName(name?: string | null) {
  if (!name) return '';
  return name
    .replace(/boy'?s\s+kid'?s/gi, "Boys' Kids")
    .replace(/girl'?s\s+kid'?s/gi, "Girls' Kids")
    .replace(/\bkid'?s\b/gi, "Kids'")
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^./, (c) => c.toUpperCase());
}
export function formatStatusLabel(status?: string | null) {
  if (!status) return '';
  const known: Record<string, string> = {
    en_route: 'En Route', arrived: 'Arrived', in_progress: 'In Progress',
    executive_assigned: 'Executive Assigned', ready_for_pickup: 'Ready for Pickup',
    out_for_delivery: 'Out for Delivery', partially_refunded: 'Partially Refunded',
  };
  return known[status] ?? status.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
}
export function formatFabric(fabric?: string | null) {
  return fabric ? fabric.replace(/\breyon\b/gi, 'Rayon') : fabric;
}
