const APP_ORIGIN = "https://f1replay.app";

export function isLocalOrigin(origin: string): boolean {
  try {
    const url = new URL(origin);
    return url.origin === origin &&
      (url.protocol === "http:" || url.protocol === "https:") &&
      (url.hostname === "localhost" || url.hostname === "127.0.0.1");
  } catch {
    return false;
  }
}

export function isAllowedOrigin(origin: string): boolean {
  return origin === APP_ORIGIN || isLocalOrigin(origin);
}

export async function withOriginPolicy(
  request: Request,
  handle: () => Promise<Response>,
): Promise<Response> {
  const origin = request.headers.get("Origin");
  if (origin !== null && !isAllowedOrigin(origin)) {
    return Response.json({ error: "Origin not allowed." }, {
      status: 403,
      headers: { "Cache-Control": "no-store", Vary: "Origin" },
    });
  }

  const response = await handle();
  const headers = new Headers(response.headers);
  headers.delete("Access-Control-Allow-Origin");
  if (origin !== null) headers.set("Access-Control-Allow-Origin", origin);
  const vary = headers.get("Vary");
  if (!vary) headers.set("Vary", "Origin");
  else if (!vary.split(",").some((value) => value.trim().toLowerCase() === "origin") && vary.trim() !== "*") {
    headers.append("Vary", "Origin");
  }
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}
