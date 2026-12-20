"use client";
import { useEffect } from "react";

/** Scrolls the selected chip ([aria-current]) of a horizontal list into view. */
export function ScrollSelected({ containerId }: { containerId: string }) {
  useEffect(() => {
    const el = document.getElementById(containerId)?.querySelector<HTMLElement>("[aria-current]");
    el?.scrollIntoView({ block: "nearest", inline: "center" });
  });
  return null;
}
