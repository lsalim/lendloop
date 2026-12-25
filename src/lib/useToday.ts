"use client";

import { useSyncExternalStore } from "react";
import { todayLocal } from "./dates";

const noSubscribe = () => () => {};

/**
 * Today's date, read in the browser only. During prerender it is null, so the
 * page doesn't bake in the day it was built.
 */
export function useToday(): string | null {
  return useSyncExternalStore(noSubscribe, todayLocal, () => null);
}
