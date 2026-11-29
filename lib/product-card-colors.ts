export type ProductCardColorVariant = {
  colorName: string | null;
  colorHex?: string | null;
  imageSrc?: string;
  primaryImageSrc?: string;
};

export type ProductCardColor = {
  name: string;
  key: string;
  colorHex?: string;
  imageSrc?: string;
  primaryImageSrc?: string;
};

export const PRODUCT_CARD_SWATCH_GEOMETRY = {
  button: 22,
  dot: 14,
  gap: 2,
  ring: 2,
} as const;

export const PRODUCT_CARD_SWATCH_DOT_INSET = PRODUCT_CARD_SWATCH_GEOMETRY.ring + PRODUCT_CARD_SWATCH_GEOMETRY.gap;

export function getVisibleProductCardColors(colors: readonly ProductCardColor[], limit = 5) {
  const visible = colors.slice(0, limit);
  return { visible, remaining: Math.max(0, colors.length - visible.length) };
}

export function needsLightSwatchOutline(colorHex?: string, colorName?: string) {
  const hex = colorHex?.replace(/^#/, "");
  if (hex && /^[0-9a-f]{6}$/i.test(hex)) {
    const channels = [0, 2, 4].map((offset) => Number.parseInt(hex.slice(offset, offset + 2), 16) / 255);
    const luminance = channels
      .map((channel) => channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4)
      .reduce((sum, channel, index) => sum + channel * [0.2126, 0.7152, 0.0722][index], 0);
    return luminance >= 0.82;
  }

  return /\b(white|cream|ivory|beige|ecru|vanilla|chalk|snow|pearl)\b/i.test(colorName ?? "");
}

export function getProductCardColors(variants: readonly ProductCardColorVariant[]): ProductCardColor[] {
  const colors = new Map<string, ProductCardColor>();

  for (const variant of variants) {
    const name = variant.colorName?.trim();
    if (!name) continue;

    const key = name.toLocaleLowerCase();
    const current = colors.get(key);
    if (!current) {
      colors.set(key, {
        name,
        key,
        colorHex: variant.colorHex ?? undefined,
        imageSrc: variant.imageSrc,
        primaryImageSrc: variant.primaryImageSrc,
      });
      continue;
    }

    current.colorHex ??= variant.colorHex ?? undefined;
    current.imageSrc ??= variant.imageSrc;
    current.primaryImageSrc ??= variant.primaryImageSrc;
  }

  return [...colors.values()];
}

export function resolveProductCardColorImage(
  color: ProductCardColor,
  commonImageSrc?: string,
  fallbackImageSrc?: string,
  fallbackImageColorName?: string,
) {
  if (color.primaryImageSrc) return color.primaryImageSrc;
  if (color.imageSrc) return color.imageSrc;
  if (commonImageSrc) return commonImageSrc;

  // A variant image may only be reused as the fallback for that same color.
  if (fallbackImageSrc && fallbackImageColorName?.trim().toLocaleLowerCase() === color.key) {
    return fallbackImageSrc;
  }

  return undefined;
}
