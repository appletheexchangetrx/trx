import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "apikey, authorization, content-type, x-client-info",
  "Access-Control-Allow-Methods": "GET, OPTIONS",
};

const PRODUCT_COLUMNS = [
  "id",
  "item_group_id",
  "product_type",
  "title",
  "color",
  "image_link",
  "size",
  "price",
  "description",
  "brand",
  "currency",
  "sale_price",
  "sale_price_effective_date",
  "availability",
  "condition",
  "link",
  "additional_image_link",
  "mpn",
  "gtin",
  "google_product_category",
  "created_at",
  "updated_at",
  "last_synced_at",
  "custom_label_0",
  "custom_number_0",
  "custom_data",
].join(",");

type Product = Record<string, unknown> & {
  id: string;
  item_group_id: string | null;
};

function json(data: unknown, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json; charset=utf-8" },
  });
}

function invalidQuery(message: string) {
  return json({ success: false, error: message }, 400);
}

export function parsePrice(value: unknown): number {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value !== "string") return Number.POSITIVE_INFINITY;

  // Supports numeric values and feed strings such as "MYR 1,299.00".
  const normalized = value.replace(/[^0-9,.-]/g, "").replace(/,(?=.*\.)/g, "").replace(/,/g, "");
  if (!/[0-9]/.test(normalized)) return Number.POSITIVE_INFINITY;
  const parsed = Number(normalized);
  return Number.isFinite(parsed) ? parsed : Number.POSITIVE_INFINITY;
}

export function isSalePriceActive(value: unknown, now: number): boolean {
  if (typeof value !== "string" || !value.trim()) return false;

  // Meta feed format: "start/end", with ISO-8601 timestamps.
  const [startRaw, endRaw] = value.split("/");
  if (!startRaw || !endRaw) return false;

  const start = Date.parse(startRaw);
  const end = Date.parse(endRaw);
  return Number.isFinite(start) && Number.isFinite(end) && now >= start && now <= end;
}

function effectivePrice(product: Product, now: number): unknown {
  if (
    product.sale_price !== null &&
    product.sale_price !== undefined &&
    isSalePriceActive(product.sale_price_effective_date, now)
  ) {
    return product.sale_price;
  }
  return product.price;
}

function compareVariants(a: Product, b: Product, now: number): number {
  return parsePrice(effectivePrice(a, now)) - parsePrice(effectivePrice(b, now));
}

export function buildApiResponse(data: ReturnType<typeof buildResponse>) {
  return {
    success: true as const,
    version: "v1" as const,
    count: data.length,
    data,
  };
}

export function buildResponse(products: Product[], selectedId: string | null) {
  const now = Date.now();
  const groups = new Map<string, Product[]>();

  for (const product of products) {
    const groupKey = product.item_group_id || `__ungrouped__:${product.id}`;
    const group = groups.get(groupKey) ?? [];
    group.push(product);
    groups.set(groupKey, group);
  }

  const data = Array.from(groups.values()).map((variants) => {
    const sorted = [...variants].sort((a, b) => compareVariants(a, b, now));
    const cardVariant = sorted[0];
    const groupProduct = variants[0];

    return {
      card: {
        item_group_id: groupProduct.item_group_id,
        title: groupProduct.title,
        brand: groupProduct.brand,
        product_type: groupProduct.product_type,
        image_link: cardVariant.image_link,
        price: cardVariant.price,
        sale_price: cardVariant.sale_price,
        sale_price_effective_date: cardVariant.sale_price_effective_date,
        effective_price: effectivePrice(cardVariant, now),
        availability: cardVariant.availability,
        condition: cardVariant.condition,
      },
      productdetailpage: {
        item_group_id: groupProduct.item_group_id,
        title: groupProduct.title,
        description: groupProduct.description,
        brand: groupProduct.brand,
        product_type: groupProduct.product_type,
        selected_variant_id: selectedId && variants.some((variant) => variant.id === selectedId)
          ? selectedId
          : null,
        variants: variants.map((variant) => ({
          id: variant.id,
          color: variant.color,
          size: variant.size,
          price: variant.price,
          sale_price: variant.sale_price,
          sale_price_effective_date: variant.sale_price_effective_date,
          effective_price: effectivePrice(variant, now),
          availability: variant.availability,
          condition: variant.condition,
          image_link: variant.image_link,
          additional_image_link: variant.additional_image_link,
          link: variant.link,
        })),
      },
    };
  });

  return data;
}

export async function handler(req: Request): Promise<Response> {
  if (req.method === "OPTIONS") {
    return new Response(null, { status: 204, headers: corsHeaders });
  }

  if (req.method !== "GET") {
    return json({ success: false, error: "Method not allowed." }, 405);
  }

  const url = new URL(req.url);
  const allowed = new Set(["item_group_id", "id"]);
  for (const key of url.searchParams.keys()) {
    if (!allowed.has(key)) return invalidQuery(`Unsupported query parameter: ${key}`);
    if (url.searchParams.getAll(key).length !== 1) {
      return invalidQuery(`Duplicate query parameter: ${key}`);
    }
  }

  const itemGroupId = url.searchParams.get("item_group_id");
  const selectedId = url.searchParams.get("id");

  if (url.searchParams.has("item_group_id") && !itemGroupId?.trim()) {
    return invalidQuery("item_group_id must not be empty.");
  }
  if (url.searchParams.has("id") && !selectedId?.trim()) {
    return invalidQuery("id must not be empty.");
  }
  if (selectedId && !itemGroupId) {
    return invalidQuery("id requires item_group_id.");
  }

  try {
    const supabaseUrl = Deno.env.get("SUPABASE_URL");
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ??
      Deno.env.get("SUPABASE_SECRET_KEY");

    if (!supabaseUrl || !serviceKey) {
      console.error("Missing SUPABASE_URL or server-side service key.");
      return json({ success: false, error: "Server configuration error." }, 500);
    }

    const supabase = createClient(supabaseUrl, serviceKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });

    let query = supabase
      .from("trx_products")
      .select(PRODUCT_COLUMNS)
      .order("created_at", { ascending: false });

    if (itemGroupId) query = query.eq("item_group_id", itemGroupId);

    const { data: rows, error } = await query;
    if (error) {
      console.error("GET trx_products query error:", error.message);
      return json({ success: false, error: "Unable to retrieve TRX products." }, 500);
    }

    const products = (rows ?? []) as unknown as Product[];
    if (selectedId && !products.some((product) => product.id === selectedId)) {
      return invalidQuery("id does not belong to the requested item_group_id.");
    }

    const grouped = buildResponse(products, selectedId);
    return json(buildApiResponse(grouped));
  } catch (error) {
    console.error("GET trx_products unexpected error:", error);
    return json({ success: false, error: "Internal server error." }, 500);
  }
}

if (import.meta.main) Deno.serve(handler);
