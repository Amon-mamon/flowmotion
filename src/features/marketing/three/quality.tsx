"use client";

import { PerformanceMonitor } from "@react-three/drei";
import { useThree } from "@react-three/fiber";
import { createContext, useCallback, useContext, useState, type ReactNode } from "react";

/**
 * Quality control (design.md "Landing 3D redesign" item 9): drei's
 * PerformanceMonitor watches the frame rate; on a decline the pulses are
 * dropped and the pixel ratio set to 1. It never raises quality again in the
 * same visit.
 */

export type Quality = { pulses: boolean };

const QualityContext = createContext<Quality>({ pulses: true });

export function useQuality(): Quality {
  return useContext(QualityContext);
}

export function QualityProvider({ children }: { children: ReactNode }) {
  const [quality, setQuality] = useState<Quality>({ pulses: true });
  const setDpr = useThree((state) => state.setDpr);
  const decline = useCallback(() => {
    setDpr(1);
    setQuality((q) => (q.pulses ? { pulses: false } : q));
  }, [setDpr]);
  return (
    <PerformanceMonitor onDecline={decline} onFallback={decline} flipflops={1}>
      <QualityContext.Provider value={quality}>{children}</QualityContext.Provider>
    </PerformanceMonitor>
  );
}
