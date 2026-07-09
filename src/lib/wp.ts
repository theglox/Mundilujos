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
