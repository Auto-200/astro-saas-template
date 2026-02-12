import type { APIRoute } from "astro";
import { fetchApi } from "../lib/internal-api";

export const prerender = false;

export const GET: APIRoute = async (context) => {
  const response = await fetchApi(context.request, "/api/blog/llms.txt").catch(() => null);
  if (!response) {
    return new Response("llms.txt not found. Generate it from Admin → Blog.", {
      status: 404,
      headers: { "content-type": "text/plain; charset=utf-8" }
    });
  }
  return response;
};
