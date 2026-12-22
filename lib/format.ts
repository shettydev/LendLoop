import { ConvexError } from "convex/values";
import { today } from "@/convex/dates";

const dayFormat = new Intl.DateTimeFormat("en", { month: "short", day: "numeric", timeZone: "UTC" });
export const formatDay = (day: string) => dayFormat.format(new Date(day));

export const formatRange = (start: string, end: string) =>
  start === end ? formatDay(start) : `${formatDay(start)} – ${formatDay(end)}`;

export function timeAgo(time: number) {
  const minutes = Math.round((Date.now() - time) / 60_000);
  if (minutes < 1) return "just now";
  const relative = new Intl.RelativeTimeFormat("en", { numeric: "auto" });
  if (minutes < 60) return relative.format(-minutes, "minute");
  if (minutes < 60 * 24) return relative.format(-Math.round(minutes / 60), "hour");
  return relative.format(-Math.round(minutes / 60 / 24), "day");
}

export type Booking = { startDate: string; endDate: string };

// `booked` comes sorted by start date.
export function availability(booked: Booking[]) {
  const day = today();
  const current = booked.find((b) => b.startDate <= day);
  if (!current) {
    const next = booked[0];
    const label = next ? `Available, booked ${formatRange(next.startDate, next.endDate)}` : "Available";
    return { available: true, label };
  }
  const late = current.endDate < day;
  return {
    available: false,
    label: late ? `Was due back ${formatDay(current.endDate)}` : `On loan until ${formatDay(current.endDate)}`,
  };
}

// Convex hides the text of unexpected errors in production; only ConvexError messages are for people.
export const errorText = (error: unknown) =>
  error instanceof ConvexError ? String(error.data) : "Something went wrong. Please try again.";
