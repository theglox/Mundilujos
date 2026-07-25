/**
 * Cliente mínimo para leer contenido editable desde WordPress (headless) en build-time.
 * Usa Application Password (Basic Auth) — ver WP_API_URL / WP_API_USERNAME / WP_API_PASSWORD en .env.
 *
 * Todas las funciones devuelven null/[] ante cualquier error (WordPress caído, credenciales
 * faltantes, etc.) en vez de lanzar — así el build nunca se rompe por el CMS; cada componente
 * decide su propio valor por defecto.
 */

const WP_API_URL = import.meta.env.WP_API_URL;
const WP_API_USERNAME = import.meta.env.WP_API_USERNAME;
const WP_API_PASSWORD = import.meta.env.WP_API_PASSWORD;

function authHeaders(): HeadersInit {
  if (!WP_API_USERNAME || !WP_API_PASSWORD) return {};
  const token = Buffer.from(`${WP_API_USERNAME}:${WP_API_PASSWORD}`).toString("base64");
  return { Authorization: `Basic ${token}` };
}

async function wpFetch<T>(path: string): Promise<T | null> {
  if (!WP_API_URL) return null;

  try {
    const response = await fetch(`${WP_API_URL}${path}`, { headers: authHeaders() });
    if (!response.ok) return null;
    return (await response.json()) as T;
  } catch {
    return null;
  }
}

export interface WpPage {
  id: number;
  slug: string;
  title: string;
  content: string;
  /** Valores ACF de la página, incluyendo repeaters (vía la propiedad REST personalizada `mundilujos_fields`). */
  fields: Record<string, any>;
}

export async function getPageBySlug(slug: string): Promise<WpPage | null> {
  const pages = await wpFetch<any[]>(
    `/wp-json/wp/v2/pages?slug=${encodeURIComponent(slug)}&_fields=id,slug,title,content,mundilujos_fields`
  );
  const page = pages?.[0];
  if (!page) return null;

  return {
    id: page.id,
    slug: page.slug,
    title: page.title?.rendered ?? "",
    content: page.content?.rendered ?? "",
    fields: page.mundilujos_fields ?? {},
  };
}

export interface WpArticle {
  category: string;
  title: string;
  readTime: string;
}

function estimateReadTime(wordCount: number): string {
  const minutes = Math.max(1, Math.round(wordCount / 200));
  return `${minutes} min de lectura`;
}

export async function getPosts({
  categorySlug,
  perPage = 3,
}: {
  categorySlug: string;
  perPage?: number;
}): Promise<WpArticle[]> {
  const categories = await wpFetch<any[]>(
    `/wp-json/wp/v2/categories?slug=${encodeURIComponent(categorySlug)}&_fields=id`
  );
  const categoryId = categories?.[0]?.id;
  if (!categoryId) return [];

  const posts = await wpFetch<any[]>(
    `/wp-json/wp/v2/posts?categories=${categoryId}&per_page=${perPage}&_embed=wp:term&_fields=id,title,excerpt,content,_links,_embedded`
  );
  if (!posts?.length) return [];

  return posts.map((post) => {
    const categoryName =
      post._embedded?.["wp:term"]?.[0]?.find((t: any) => t.taxonomy === "category")?.name ?? "Blog";
    const wordCount = (post.content?.rendered ?? "").split(/\s+/).filter(Boolean).length;

    return {
      category: categoryName,
      title: post.title?.rendered ?? "",
      readTime: estimateReadTime(wordCount),
    };
  });
}
