
'use client'

import Image from 'next/image';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useCallback, useEffect, useMemo, useRef, useState, type MouseEvent } from 'react';
import { Award, Clock } from 'lucide-react';
import ProductCardWishlistButton from './ProductCardWishlistButton';
import ProductCardQuickAdd from './ProductCardQuickAdd';
import ProductCardNavigationFeedback from './ProductCardNavigationFeedback';
import { shouldStartProductCardNavigation } from '@/lib/product-card-navigation';
import type { ProductCardVariant } from './ProductCardQuickAdd';
import { getProductCardColors, getVisibleProductCardColors, needsLightSwatchOutline, PRODUCT_CARD_SWATCH_DOT_INSET, PRODUCT_CARD_SWATCH_GEOMETRY, resolveProductCardColorImage } from '@/lib/product-card-colors';

export interface Product {
  id: string;
  slug?: string;
  title: string;
  colorName?: string;
  price: string;
  currency?: string;
  multibuyPrice?: string;
  imageSrc: string;
  isNew?: boolean;
  bestsellerRank?: number;
  categoryName?: string;
  sellingFastCount?: number;
  colorCount?: number;
  commonImageSrc?: string;
  fallbackImageColorName?: string;
  variants?: ProductCardVariant[];
}
function createSlug(title: string) {
  return title
    .toLowerCase()
    .trim()
    .replace(/[^\w\s-]/g, '')
    .replace(/\s+/g, '-');
}


export default function ProductCard({
  product,
}: {
  product: Product;
}) {
  const {
    title,
    id,
    slug: productSlug,
    colorName,
    price,
    currency,
    multibuyPrice,
    imageSrc,
    isNew = false,
    bestsellerRank,
    categoryName,
    sellingFastCount = 0,
    commonImageSrc,
    fallbackImageColorName,
    variants = [],
  } = product;

  const colors = useMemo(() => getProductCardColors(variants), [variants]);
  const [selectedColorKey, setSelectedColorKey] = useState<string>();
  const [navigationPending, setNavigationPending] = useState(false);
  const navigationPendingRef = useRef(false);
  const pathname = usePathname();
  const selectedColor = colors.find(({ key }) => key === selectedColorKey);
  const selectedImage = selectedColor
    ? resolveProductCardColorImage(selectedColor, commonImageSrc, imageSrc, fallbackImageColorName)
    : imageSrc;
  const { visible: shownColors, remaining: hiddenColorCount } = getVisibleProductCardColors(colors);

  const slug = productSlug ?? createSlug(title);

  const productHref = `/products/${slug}`;
  const clearNavigationPending = useCallback(() => {
    navigationPendingRef.current = false;
    setNavigationPending(false);
  }, []);
  const startProductNavigation = useCallback((event: MouseEvent<HTMLAnchorElement>) => {
    if (!shouldStartProductCardNavigation(event, pathname, productHref)) return;
    if (navigationPendingRef.current) {
      event.preventDefault();
      event.stopPropagation();
      return;
    }
    navigationPendingRef.current = true;
    setNavigationPending(true);
  }, [pathname, productHref]);

  const previousPathname = useRef(pathname);
  useEffect(() => {
    if (previousPathname.current === pathname) return;
    previousPathname.current = pathname;
    clearNavigationPending();
  }, [clearNavigationPending, pathname]);
  const numericPrice = Number(price.replace(/[^\d.]/g, "")) || 0;
  const displayPrice = currency
    ? new Intl.NumberFormat("en-GB", { style: "currency", currency }).format(numericPrice)
    : price;

  return (
    <div className="group cursor-pointer">
      
      <div className="relative aspect-[3/4] overflow-hidden bg-card">
        <Link
          href={productHref}
          onClick={startProductNavigation}
          aria-busy={navigationPending || undefined}
          className="absolute inset-0 z-0 block"
          aria-label={`View ${title}`}
        >
          {selectedImage ? <Image
            src={selectedImage}
            alt={selectedColor ? `${title} - ${selectedColor.name}` : colorName ? `${title} - ${colorName}` : title}
            fill
            sizes="(max-width: 768px) 50vw, (max-width: 1200px) 33vw, 25vw"
            className="object-cover object-top transition-transform duration-500 group-hover:scale-105"
          /> : <span className="absolute inset-0 bg-stone-100" aria-hidden="true" />}

      
        {isNew && (
          <div className="absolute top-0 left-0 bg-[#001d4a] px-3 py-1 text-[11px] font-bold tracking-widest text-white uppercase">
            NEW
          </div>
        )}

        
        {sellingFastCount > 0 && (
          <div className={`absolute left-3 flex items-center gap-1.5 rounded-xs bg-[#ff5252] px-2.5 py-1 text-[11px] font-semibold text-white shadow-xs ${shownColors.length > 0 ? 'bottom-14' : 'bottom-3'}`}>
            <Clock className="h-3.5 w-3.5 stroke-[2.2]" />

            <span>
              Selling Fast! Sold {sellingFastCount} times in the last 48hrs
            </span>
          </div>
        )}

        <ProductCardNavigationFeedback
          active={navigationPending}
          onSettled={clearNavigationPending}
        />

        
        </Link>

        {shownColors.length > 0 && <div
          role="group"
          aria-label={`Available colors for ${title}`}
          className="absolute bottom-2 left-2 z-10 flex max-w-[calc(100%-0.5rem)] items-center gap-px overflow-hidden"
        >
          {shownColors.map((color) => {
            const isSelected = selectedColorKey === color.key;
            return <button
              key={color.key}
              type="button"
              aria-label={`Select ${color.name} color`}
              aria-pressed={isSelected}
              title={color.name}
              onClick={(event) => {
                event.preventDefault();
                event.stopPropagation();
                setSelectedColorKey(color.key);
              }}
              onPointerDown={(event) => event.stopPropagation()}
              className="relative inline-flex shrink-0 items-center justify-center rounded-full border-0 bg-transparent p-0 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-white"
              style={{
                width: PRODUCT_CARD_SWATCH_GEOMETRY.button,
                height: PRODUCT_CARD_SWATCH_GEOMETRY.button,
                flex: `0 0 ${PRODUCT_CARD_SWATCH_GEOMETRY.button}px`,
              }}
            >
              <span
                aria-hidden="true"
                className="absolute rounded-full"
                style={{
                  inset: PRODUCT_CARD_SWATCH_DOT_INSET,
                  width: PRODUCT_CARD_SWATCH_GEOMETRY.dot,
                  height: PRODUCT_CARD_SWATCH_GEOMETRY.dot,
                  backgroundColor: color.colorHex ?? color.name,
                  border: needsLightSwatchOutline(color.colorHex, color.name) ? '1px solid rgba(0, 0, 0, 0.28)' : 'none',
                }}
              />
              {isSelected && <span
                aria-hidden="true"
                className="pointer-events-none absolute inset-0 box-border rounded-full border-black"
                style={{ borderWidth: PRODUCT_CARD_SWATCH_GEOMETRY.ring }}
              />}
            </button>;
          })}
          {hiddenColorCount > 0 && <span
            aria-label={`${hiddenColorCount} more colors`}
            title={`${hiddenColorCount} more colors`}
            className="shrink-0 text-[9px] font-semibold leading-none text-white drop-shadow-[0_1px_3px_rgba(0,0,0,0.9)]"
          >+{hiddenColorCount}</span>}
        </div>}

        <ProductCardWishlistButton
          item={{
            id,
            slug,
            title,
            price: numericPrice,
            imageSrc,
          }}
        />
      </div>

      
      <div className="flex flex-col pt-3 pb-1 text-left">
        
        {bestsellerRank && bestsellerRank > 0 && (
          <div className="flex items-center gap-1.5 text-xs font-semibold text-[#a88238]">
            <Award className="h-4 w-4 fill-[#a88238]/15 stroke-[1.75]" />

            <span>
              Top {bestsellerRank} Bestseller{categoryName && <span className="font-normal text-neutral-500"> in {categoryName}</span>}
            </span>
          </div>
        )}

        
        <h3 className="mt-1.5 min-w-0 overflow-hidden text-foreground/80 font-jost group-hover:underline">
          <Link
            href={productHref}
            onClick={startProductNavigation}
            aria-busy={navigationPending || undefined}
            className="block min-w-0 truncate whitespace-nowrap overflow-hidden cursor-pointer"
          >
            {title}
            {colorName && ` - ${colorName}`}
            <ProductCardNavigationFeedback
              active={navigationPending}
              onSettled={clearNavigationPending}
              showOverlay={false}
            />
          </Link>
        </h3>

        
        <div className="mt-1 flex flex-col">
          <span className="text-sm font-bold text-neutral-900">
            {displayPrice}
          </span>

          {multibuyPrice && (
            <span className="text-xs font-normal text-neutral-500">
              {multibuyPrice} Multibuy
            </span>
          )}
        </div>
        <ProductCardQuickAdd
          product={{ id, slug, title, price, currency, imageSrc, variants }}
          selectedColorName={selectedColor?.name}
          navigationPending={navigationPending}
          onProductNavigate={startProductNavigation}
          onNavigationSettled={clearNavigationPending}
        />
      </div>
    </div>
  );
}

