// Same shape as the shopify.d.ts that Shopify CLI generates for each target module.
import '@shopify/ui-extensions';

//@ts-ignore
declare module './src/ProductBlock.tsx' {
  const shopify: import('@shopify/ui-extensions/admin.product-details.block.render').Api;
  const globalThis: { shopify: typeof shopify };
}
//@ts-ignore
declare module './src/ProductAction.tsx' {
  const shopify: import('@shopify/ui-extensions/admin.product-details.action.render').Api;
  const globalThis: { shopify: typeof shopify };
}
//@ts-ignore
declare module './src/VariantBlock.tsx' {
  const shopify: import('@shopify/ui-extensions/admin.product-variant-details.block.render').Api;
  const globalThis: { shopify: typeof shopify };
}
//@ts-ignore
declare module './src/readiness.ts' {
  const shopify: import('@shopify/ui-extensions/admin.product-details.block.render').Api;
  const globalThis: { shopify: typeof shopify };
}
