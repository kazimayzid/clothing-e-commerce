import AnnouncementBar from "@/components/layout/AnnouncementBar";
import Footer from "@/components/layout/Footer";
import Header from "@/components/layout/Header";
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
      <Header />
      {children}

      <Footer />
      </WishlistProvider>
    </CartProvider>
  );
}
