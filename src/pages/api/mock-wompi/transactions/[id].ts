import type { APIRoute } from "astro";
import { mockTransactions, notFound, WOMPI_MOCK } from "@/lib/wompi-mock";

export const prerender = false;

/** Equivale a GET /v1/transactions/:id de Wompi (misma forma: { data: {...} }). */
export const GET: APIRoute = ({ params }) => {
  if (!WOMPI_MOCK) return notFound();
  const tx = params.id ? mockTransactions.get(params.id) : undefined;
  return new Response(JSON.stringify(tx ? { data: tx } : { error: { type: "NOT_FOUND_ERROR" } }), {
    status: tx ? 200 : 404,
    headers: { "Content-Type": "application/json" },
  });
};
