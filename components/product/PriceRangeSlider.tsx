"use client";

import { useEffect, useState } from "react";
import { clampLowerPriceHandle, clampUpperPriceHandle, normalizePriceRangeSelection } from "@/lib/price-range";

type Props = {
  currency: string;
  minimum: number;
  maximum: number;
  selectedMinimum?: string;
  selectedMaximum?: string;
  onCommit: (minimum: number, maximum: number) => void;
};

export default function PriceRangeSlider({ currency, minimum, maximum, selectedMinimum, selectedMaximum, onCommit }: Props) {
  const minBound = Number.isFinite(minimum) ? minimum : 0;
  const maxBound = Math.max(minBound, Number.isFinite(maximum) ? maximum : minBound);
  const urlKey = `${currency}:${selectedMinimum ?? ""}:${selectedMaximum ?? ""}:${minBound}:${maxBound}`;
  const [rangeState, setRangeState] = useState({
    urlKey,
    low: normalizePriceRangeSelection(selectedMinimum === undefined ? minBound : Number(selectedMinimum), selectedMaximum === undefined ? maxBound : Number(selectedMaximum), minBound, maxBound).minimum,
    high: normalizePriceRangeSelection(selectedMinimum === undefined ? minBound : Number(selectedMinimum), selectedMaximum === undefined ? maxBound : Number(selectedMaximum), minBound, maxBound).maximum,
  });
  if (rangeState.urlKey !== urlKey) {
    setRangeState({
      urlKey,
      low: normalizePriceRangeSelection(selectedMinimum === undefined ? minBound : Number(selectedMinimum), selectedMaximum === undefined ? maxBound : Number(selectedMaximum), minBound, maxBound).minimum,
      high: normalizePriceRangeSelection(selectedMinimum === undefined ? minBound : Number(selectedMinimum), selectedMaximum === undefined ? maxBound : Number(selectedMaximum), minBound, maxBound).maximum,
    });
  }
  const low = Math.min(rangeState.low, rangeState.high);
  const high = Math.max(rangeState.low, rangeState.high);
  const span = maxBound - minBound || 1;
  const left = ((low - minBound) / span) * 100;
  const right = ((high - minBound) / span) * 100;
  const format = (value: number) => new Intl.NumberFormat("en-GB", { style: "currency", currency, maximumFractionDigits: 2 }).format(value);

  useEffect(() => {
    if (low === (selectedMinimum === undefined ? minBound : Number(selectedMinimum)) && high === (selectedMaximum === undefined ? maxBound : Number(selectedMaximum))) return;
    const timer = window.setTimeout(() => onCommit(low, high), 180);
    return () => window.clearTimeout(timer);
  }, [high, low, maxBound, minBound, onCommit, selectedMaximum, selectedMinimum]);

  const updateLow = (value: number) => setRangeState({ urlKey, low: clampLowerPriceHandle(value, high, minBound, maxBound), high });
  const updateHigh = (value: number) => setRangeState({ urlKey, low, high: clampUpperPriceHandle(value, low, minBound, maxBound) });

  return <section aria-label="Price range" className="space-y-3">
    <div className="flex items-center justify-between text-xs font-medium text-stone-700"><span>Price range</span><span>{currency}</span></div>
    <div className="flex items-center justify-between gap-3 text-xs text-stone-600"><output aria-live="polite">{format(low)}</output><span aria-hidden="true">–</span><output aria-live="polite">{format(high)}</output></div>
    <div className="relative mx-2 h-7 touch-none">
      <div className="absolute inset-x-0 top-3 h-1 rounded-full bg-stone-200" />
      <div className="absolute top-3 h-1 rounded-full bg-stone-900" style={{ left: `${left}%`, right: `${100 - right}%` }} />
      <input aria-label={`Minimum price in ${currency}`} type="range" min={minBound} max={maxBound} step="0.01" value={low} disabled={maxBound <= minBound} onChange={(event) => updateLow(Number(event.target.value))} className="price-range-thumb absolute inset-0 z-20 h-7 w-full appearance-none bg-transparent" />
      <input aria-label={`Maximum price in ${currency}`} type="range" min={minBound} max={maxBound} step="0.01" value={high} disabled={maxBound <= minBound} onChange={(event) => updateHigh(Number(event.target.value))} className="price-range-thumb absolute inset-0 z-10 h-7 w-full appearance-none bg-transparent" />
    </div>
    <div className="flex justify-between text-[10px] text-stone-400"><span>{format(minBound)}</span><span>{format(maxBound)}</span></div>
  </section>;
}
