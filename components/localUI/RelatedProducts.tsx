import { getRelatedProduct } from "@/services/relatedProduct.service";
import ProductCard from "../product/ProductCard";

export default async function RelatedProducts({slug}: {slug: string}) {
    const data = await getRelatedProduct(slug)

    const relatedProducts = data.data
    
    return (
       
        <div className="my-6 grid grid-cols-2 gap-4 md:grid-cols-3 lg:grid-cols-4">
          {relatedProducts.map((product) => (
            <ProductCard key={product.id}
        product={{
          id: String(product.id),
          slug: product.slug,
          title: product.title,
          price: product.price,
          currency: product.currency,
          imageSrc: product.imageSrc,
          commonImageSrc: product.commonImageSrc,
          fallbackImageColorName: product.fallbackImageColorName,
          variants: product.variants?.map((variant) => ({
            id: variant.id,
            name: variant.name,
            size: variant.size ?? null,
            colorName: variant.colorName ?? null,
            colorHex: variant.colorHex,
            imageSrc: variant.images[0],
            primaryImageSrc: variant.primaryImageSrc,
            isAvailable: variant.isActive && variant.stockQuantity > 0,
          })),
        }} />
          ))}
        </div>
    )
}
