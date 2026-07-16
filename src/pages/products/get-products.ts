import type { APIRoute } from "astro";
import WooCommerceRestApi from "@woocommerce/woocommerce-rest-api";

export const prerender = false;

const api = new WooCommerceRestApi({
  url: import.meta.env.WP_DOMAIN,
  consumerKey: import.meta.env.WC_CONSUMER_KEY,
  consumerSecret: import.meta.env.WC_CONSUMER_SECRET,
  version: "wc/v3",
});

export const GET: APIRoute = async ({ url }) => {
  const perPage = url.searchParams.get("perPage") ?? "50";

  try {
    const { data } = await api.get("products", { per_page: perPage });

    return new Response(JSON.stringify({ success: true, products: data, error: "" }), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    });
  } catch (error: any) {
    return new Response(JSON.stringify({ success: false, products: [], error: error.message }), {
      status: 500,
      headers: { "Content-Type": "application/json" },
    });
  }
};
