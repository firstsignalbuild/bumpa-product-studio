// All Admin GraphQL operations Studio runs, pinned to API version 2026-10.
// Every operation here is listed in docs/permission-matrix.md with its scope.
// Field choices reflect 2026-10 deprecations found during discovery:
// ProductVariant.barcode -> barcodes, ProductVariant.image -> media,
// Publication.name -> catalog title.

export const API_VERSION = "2026-10";

const MF_PRODUCT_KEYS = [
  "product_family", "brand", "division", "merchandise_category", "product_role", "lifecycle_status", "partner",
  "tagline", "short_pitch", "benefits", "badge", "launch_date", "interaction", "picker_style", "card_color", "featured",
  "preferred_variant", "media_placements", "demo", "material", "included_items", "length", "width", "height",
  "recommended_age", "choking_hazard", "small_parts", "small_ball", "contains_rubber_band", "contains_natural_rubber_latex",
  "contains_magnets", "safety_warning", "additional_safety_instructions", "care", "related_products", "compatible_products",
  "wholesale_eligible", "sales_channel", "case_quantity", "inner_pack", "display_type",
];
const MF_VARIANT_KEYS = ["category", "variant_format", "design_theme", "display_rank", "launch_date", "gallery", "collectible_number", "rarity"];

// Uses explicit `metafields(keys:)` so custom.variant_group is never requested.
const mfSelection = (keys: string[]) =>
  `metafields(first: ${keys.length}, keys: [${keys.map((k) => `"custom.${k}"`).join(", ")}]) { nodes { key value compareDigest } }`;

export const PRODUCT_METAFIELD_KEYS = MF_PRODUCT_KEYS;
export const VARIANT_METAFIELD_KEYS = MF_VARIANT_KEYS;

const MEDIA_PAGE = `pageInfo { hasNextPage endCursor } nodes { id alt status mediaContentType preview { image { url } } }`;

export const PRODUCT_QUERY = `#graphql
query StudioProduct($id: ID!, $variantsAfter: String) {
  product(id: $id) {
    id title handle status vendor productType descriptionHtml tags updatedAt
    seo { title description }
    category { fullName }
    options { id name position }
    collections(first: 50) { nodes { id title ruleSet { appliedDisjunctively } } }
    resourcePublicationsV2(first: 25) { nodes { isPublished publication { id catalog { title } } } }
    media(first: 100) { ${MEDIA_PAGE} }
    ${mfSelection(MF_PRODUCT_KEYS)}
    variants(first: 100, after: $variantsAfter) {
      pageInfo { hasNextPage endCursor }
      nodes {
        id title position sku price compareAtPrice availableForSale inventoryQuantity
        barcodes(first: 20) { nodes { value } }
        selectedOptions { name value }
        media(first: 1) { nodes { id ... on MediaImage { image { url } } } }
        ${mfSelection(MF_VARIANT_KEYS)}
      }
    }
  }
}`;

/** Later media pages. PRODUCT_QUERY returns the first 100. */
export const PRODUCT_MEDIA_QUERY = `#graphql
query StudioProductMedia($id: ID!, $after: String) {
  product(id: $id) { media(first: 100, after: $after) { ${MEDIA_PAGE} } }
}`;

export const CATALOG_PAGE_QUERY = `#graphql
query StudioCatalogPage($first: Int!, $after: String, $query: String) {
  products(first: $first, after: $after, query: $query, sortKey: UPDATED_AT, reverse: true) {
    pageInfo { hasNextPage endCursor }
    nodes {
      id title handle status vendor updatedAt tags
      featuredMedia { preview { image { url } } }
      variantsCount { count }
      family: metafield(namespace: "custom", key: "product_family") { value }
      brand: metafield(namespace: "custom", key: "brand") { value }
      variants(first: 100) { nodes { id title sku barcodes(first: 1) { nodes { value } } } }
    }
  }
}`;

export const REFERENCE_DATA_QUERY = `#graphql
query StudioReferenceData {
  families: metaobjects(type: "product_family", first: 250) { nodes { id handle fields { key value } } }
  brands: metaobjects(type: "brand", first: 250) { nodes { id handle fields { key value } } }
  divisions: metaobjects(type: "division", first: 50) { nodes { id handle fields { key value } } }
}`;

export const DEFINITIONS_QUERY = `#graphql
query StudioDefinitions {
  product: metafieldDefinitions(first: 100, ownerType: PRODUCT, namespace: "custom") { nodes { key type { name } access { storefront } metafieldsCount validations { name value } } }
  variant: metafieldDefinitions(first: 100, ownerType: PRODUCTVARIANT, namespace: "custom") { nodes { key type { name } access { storefront } metafieldsCount validations { name value } } }
  metaobjectDefinitions(first: 50) { nodes { type fieldDefinitions { key type { name } } } }
}`;

export const DUPLICATE_CANDIDATES_QUERY = `#graphql
query StudioDuplicateCandidates($query: String!) {
  products(first: 10, query: $query) { nodes { id title handle status } }
}`;

export const SKU_LOOKUP_QUERY = `#graphql
query StudioSkuLookup($query: String!) {
  productVariants(first: 20, query: $query) { nodes { id title sku product { id title } } }
}`;

export const PRODUCT_UPDATE = `#graphql
mutation StudioProductUpdate($product: ProductUpdateInput!) {
  productUpdate(product: $product) { product { id updatedAt } userErrors { field message } }
}`;

export const PRODUCT_CREATE_DRAFT = `#graphql
mutation StudioProductCreate($product: ProductCreateInput!) {
  productCreate(product: $product) { product { id handle status } userErrors { field message } }
}`;

export const METAFIELDS_SET = `#graphql
mutation StudioMetafieldsSet($metafields: [MetafieldsSetInput!]!) {
  metafieldsSet(metafields: $metafields) { metafields { key ownerType compareDigest } userErrors { field message code } }
}`;

export const METAFIELDS_DELETE = `#graphql
mutation StudioMetafieldsDelete($metafields: [MetafieldIdentifierInput!]!) {
  metafieldsDelete(metafields: $metafields) { deletedMetafields { key ownerId } userErrors { field message } }
}`;

export const VARIANTS_BULK_UPDATE = `#graphql
mutation StudioVariantsBulkUpdate($productId: ID!, $variants: [ProductVariantsBulkInput!]!) {
  productVariantsBulkUpdate(productId: $productId, variants: $variants, allowPartialUpdates: false) {
    productVariants { id }
    userErrors { field message code }
  }
}`;

export const MEDIA_UPDATE_ALT = `#graphql
mutation StudioFileUpdate($files: [FileUpdateInput!]!) {
  fileUpdate(files: $files) { files { id alt fileStatus } userErrors { field message code } }
}`;

export const STAFF_MEMBER_QUERY = `#graphql
query StudioCurrentStaff { currentStaffMember { id name email } }`;

/** Native product fields Studio may write through productUpdate. Tags, handle and status are excluded. */
export const WRITABLE_PRODUCT_NATIVE = ["title", "descriptionHtml", "vendor", "productType", "seoTitle", "seoDescription"] as const;

// Media upload (A07): staged upload -> fileCreate -> attach by reference.
// Detaching removes the product reference only; Studio never calls fileDelete.
export const STAGED_UPLOADS_CREATE = `#graphql
mutation StudioStagedUploadsCreate($input: [StagedUploadInput!]!) {
  stagedUploadsCreate(input: $input) { stagedTargets { url resourceUrl parameters { name value } } userErrors { field message } }
}`;

export const FILE_CREATE = `#graphql
mutation StudioFileCreate($files: [FileCreateInput!]!) {
  fileCreate(files: $files) { files { id fileStatus alt } userErrors { field message code } }
}`;

export const FILE_REFERENCES = `#graphql
mutation StudioFileReferences($files: [FileUpdateInput!]!) {
  fileUpdate(files: $files) { files { id fileStatus } userErrors { field message code } }
}`;

export const FILE_STATUS_QUERY = `#graphql
query StudioFileStatus($id: ID!) { node(id: $id) { ... on MediaImage { id fileStatus } ... on Video { id fileStatus } } }`;

export const FILES_BY_NAME = `#graphql
query StudioFilesByName($query: String!) { files(first: 1, query: $query) { nodes { id fileStatus } } }`;
