const domain = import.meta.env.WP_DOMAIN;
const apiuRL = `${domain}/wp-json/wp/v2`;
export const getPageInfo = async (slug: string) => {
  const response = await fetch(`${apiuRL}/pages?slug=${slug}`);
  if (!response.ok) throw new Error(`Failed to fetch page info for slug: ${slug}`);

  const [data] = await response.json();
  const {
    title: { rendered: title },
    content: { rendered: content },
  } = data;
  return { title, content };
};



import WooCommerceRestApi from "@woocommerce/woocommerce-rest-api";

const WooCommerce = new WooCommerceRestApi.default({
  url: import.meta.env.WP_DOMAIN, // ej: https://tu-sitio.com
  consumerKey: import.meta.env.WC_CONSUMER_KEY,
  consumerSecret: import.meta.env.WC_CONSUMER_SECRET,
  version: "wc/v3",
});

export default WooCommerce;

const { data: products } = await WooCommerce.get("products", {
  per_page: 20,
});