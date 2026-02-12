import type { APIRoute } from "astro";
import { getEnvFromAstroLocals } from "../lib/astro-env";

export const prerender = false;

export const GET: APIRoute = async (context) => {
  const env = getEnvFromAstroLocals(context.locals);
  if (!env.BLOG_STORAGE) {
    return new Response("BLOG_STORAGE not configured", {
      status: 404,
      headers: { "content-type": "text/plain; charset=utf-8" },
    });
  }

  const object = await env.BLOG_STORAGE.get("llms/llms.txt").catch(() => null);
  if (!object) {
    return new Response("llms.txt not found. Generate it from Admin → Blog.", {
      status: 404,
      headers: { "content-type": "text/plain; charset=utf-8" },
    });
  }

  const headers = new Headers();
  headers.set("content-type", "text/plain; charset=utf-8");
  headers.set("cache-control", "public, max-age=300");

  return new Response(object.body, { status: 200, headers });
};

