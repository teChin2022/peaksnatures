"use client";

import { useEffect, useRef } from "react";

// Open layers, innermost last; one listener for all, so Back closes only the top one.
const layers: Array<() => void> = [];
// Pops caused by our own history.back() (a layer closed with X or Esc): not the guest's Back.
let ownPops = 0;
let listening = false;

function onPopState() {
  if (ownPops > 0) {
    ownPops--;
    return;
  }
  layers.pop()?.();
}

/**
 * Phone Back (and swipe-back) closes an open viewer or dialog instead of
 * leaving the page (re-critique 2026-12-16). Opening adds a history entry
 * the same way booking-section.tsx arms its guard: null state, no URL, and
 * never pushed from inside popstate (that makes the App Router reload).
 * Closing in the UI takes the entry back off, so the next Back leaves.
 */
export function useBackToClose(open: boolean, close: () => void) {
  const closeRef = useRef(close);
  useEffect(() => {
    closeRef.current = close;
  });
  const layerRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    if (open && !layerRef.current) {
      if (!listening) {
        window.addEventListener("popstate", onPopState);
        listening = true;
      }
      const layer = () => {
        layerRef.current = null; // Back already took the entry off
        closeRef.current();
      };
      layerRef.current = layer;
      layers.push(layer);
      window.history.pushState(null, "");
    } else if (!open && layerRef.current) {
      const i = layers.indexOf(layerRef.current);
      if (i !== -1) layers.splice(i, 1);
      layerRef.current = null;
      ownPops++;
      window.history.back();
    }
  }, [open]);

  // Unmounted while open: a navigation away must not be undone, so history is left alone.
  // shortcut: the open layer's entry stays behind (one no-op Back); none of these unmount open today.
  useEffect(
    () => () => {
      const i = layerRef.current ? layers.indexOf(layerRef.current) : -1;
      if (i !== -1) layers.splice(i, 1);
      layerRef.current = null;
    },
    [],
  );
}
