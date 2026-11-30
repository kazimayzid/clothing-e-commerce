export type ProductCardLinkIntent = {
  defaultPrevented: boolean;
  button: number;
  metaKey: boolean;
  ctrlKey: boolean;
  shiftKey: boolean;
  altKey: boolean;
};

export function shouldStartProductCardNavigation(
  intent: ProductCardLinkIntent,
  currentPath: string,
  href: string,
) {
  return !intent.defaultPrevented
    && intent.button === 0
    && !intent.metaKey
    && !intent.ctrlKey
    && !intent.shiftKey
    && !intent.altKey
    && currentPath !== href;
}
