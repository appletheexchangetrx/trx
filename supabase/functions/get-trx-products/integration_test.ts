import { assert, assertEquals } from "jsr:@std/assert@1";
import { handler } from "./index.ts";

Deno.test("integration: handler uses Supabase client/PostgREST and maps grouped rows", async () => {
  const previousUrl = Deno.env.get("SUPABASE_URL");
  const previousServiceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  const previousSecretKey = Deno.env.get("SUPABASE_SECRET_KEY");
  const now = Date.now();
  const rows = [
    {
      id: "variant-a",
      item_group_id: "group-1",
      title: "TRX Phone",
      description: "Integration fixture",
      brand: "TRX",
      product_type: "Phone",
      color: "Black",
      size: "256GB",
      price: "MYR 4,000.00",
      sale_price: "MYR 3,000.00",
      sale_price_effective_date: `${new Date(now - 60_000).toISOString()}/${new Date(now + 60_000).toISOString()}`,
      availability: "in stock",
      condition: "new",
      image_link: "https://example.test/black.jpg",
      additional_image_link: null,
      link: "https://example.test/product",
      created_at: new Date(now).toISOString(),
    },
    {
      id: "variant-b",
      item_group_id: "group-1",
      title: "TRX Phone",
      description: "Integration fixture",
      brand: "TRX",
      product_type: "Phone",
      color: "Silver",
      size: "512GB",
      price: "MYR 3,200.00",
      sale_price: null,
      sale_price_effective_date: null,
      availability: "in stock",
      condition: "new",
      image_link: "https://example.test/silver.jpg",
      additional_image_link: null,
      link: "https://example.test/product",
      created_at: new Date(now - 1_000).toISOString(),
    },
  ];

  const requests: Array<{ method: string; url: string; apikey: string | null; authorization: string | null }> = [];
  const server = Deno.serve(
    { hostname: "127.0.0.1", port: 0, onListen: () => {} },
    (request) => {
      const url = new URL(request.url);
      requests.push({
        method: request.method,
        url: request.url,
        apikey: request.headers.get("apikey"),
        authorization: request.headers.get("authorization"),
      });
      if (url.pathname !== "/rest/v1/trx_products") {
        return new Response("not found", { status: 404 });
      }
      return new Response(JSON.stringify(rows), {
        status: 200,
        headers: {
          "content-type": "application/json",
          "content-range": "0-1/2",
        },
      });
    },
  );

  try {
    const address = server.addr;
    assert(address.transport === "tcp");
    Deno.env.set("SUPABASE_URL", `http://127.0.0.1:${address.port}`);
    Deno.env.set("SUPABASE_SERVICE_ROLE_KEY", "test-only-service-role-key");
    Deno.env.delete("SUPABASE_SECRET_KEY");

    const response = await handler(new Request(
      "http://function.test/functions/v1/get-trx-products?item_group_id=group-1&id=variant-b",
    ));
    assertEquals(response.status, 200);

    const body = await response.json();
    assertEquals(body.success, true);
    assertEquals(body.version, "v1");
    assertEquals(body.count, 1);
    assertEquals(body.data[0].card.effective_price, "MYR 3,000.00");
    assertEquals(body.data[0].productdetailpage.selected_variant_id, "variant-b");
    assertEquals(body.data[0].productdetailpage.variants.length, 2);

    assertEquals(requests.length, 1);
    const postgrestRequest = requests[0];
    const requestUrl = new URL(postgrestRequest.url);
    assertEquals(postgrestRequest.method, "GET");
    assertEquals(requestUrl.pathname, "/rest/v1/trx_products");
    assertEquals(requestUrl.searchParams.get("item_group_id"), "eq.group-1");
    assertEquals(
      requestUrl.searchParams.get("select"),
      "id,item_group_id,product_type,title,color,image_link,size,price,description,brand,sale_price,sale_price_effective_date,availability,condition,link,additional_image_link",
    );
    assertEquals(requestUrl.searchParams.get("order"), "created_at.desc");
    assertEquals(postgrestRequest.apikey, "test-only-service-role-key");
    assertEquals(
      postgrestRequest.authorization,
      "Bearer test-only-service-role-key",
    );

    const invalidVariant = await handler(new Request(
      "http://function.test/functions/v1/get-trx-products?item_group_id=group-1&id=missing",
    ));
    assertEquals(invalidVariant.status, 400);
    assertEquals((await invalidVariant.json()).success, false);
  } finally {
    await server.shutdown();
    if (previousUrl === undefined) Deno.env.delete("SUPABASE_URL");
    else Deno.env.set("SUPABASE_URL", previousUrl);
    if (previousServiceKey === undefined) {
      Deno.env.delete("SUPABASE_SERVICE_ROLE_KEY");
    } else Deno.env.set("SUPABASE_SERVICE_ROLE_KEY", previousServiceKey);
    if (previousSecretKey === undefined) Deno.env.delete("SUPABASE_SECRET_KEY");
    else Deno.env.set("SUPABASE_SECRET_KEY", previousSecretKey);
  }
});
