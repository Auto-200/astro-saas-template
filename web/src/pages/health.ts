export const GET = async () =>
  new Response(JSON.stringify({ ok: true, service: "web" }), {
    headers: { "content-type": "application/json" }
  });
