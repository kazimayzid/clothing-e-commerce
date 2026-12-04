import { Suspense } from "react";
import AnnouncementBar from "@/components/layout/AnnouncementBar";
import Footer from "@/components/layout/Footer";
import Header from "@/components/layout/Header";
import HeaderFallback from "@/components/layout/HeaderFallback";
import NavigationLoadingBoundary from "@/components/layout/NavigationLoadingBoundary";
import CartProvider from "@/contexts/CartProvider";
import WishlistProvider from "@/contexts/WishlistProvider";

export default function StoreLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <CartProvider>
      <WishlistProvider>
      <AnnouncementBar />
      <Suspense fallback={<HeaderFallback />}><Header /></Suspense>
      <NavigationLoadingBoundary>{children}</NavigationLoadingBoundary>

      <Footer />
      </WishlistProvider>
    </CartProvider>
  );
}
