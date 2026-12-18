const feeds: Record<string, string> = {
  stocks: "https://api.nasdaq.com/api/screener/stocks?tableonly=false&limit=25&download=true",
  etf: "https://api.nasdaq.com/api/screener/etf?tableonly=false&limit=25&download=true",
};
const encoder = new TextEncoder();

function errorResponse(code: number, reason: string, upstreamStatus?: number) {
  return Response.json({ reason, upstreamStatus }, {
    status: code,
    headers: { "Cache-Control": "no-store" },
  });
}

async function authorized(request: Request, feed: string) {
  const secret = Deno.env.get("KIS_SCHEDULER_KEY")?.trim();
  const timestamp = request.headers.get("x-market-feed-time") ?? "";
  const signature = request.headers.get("x-market-feed-signature") ?? "";
  if (!secret || !/^\d{10}$/.test(timestamp) || !/^[a-f0-9]{64}$/.test(signature)) return false;
  if (Math.abs(Date.now() / 1000 - Number(timestamp)) > 120) return false;
  const key = await crypto.subtle.importKey(
    "raw", encoder.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["verify"],
  );
  const bytes = Uint8Array.from(signature.match(/.{2}/g)!, pair => Number.parseInt(pair, 16));
  return crypto.subtle.verify("HMAC", key, bytes, encoder.encode(`public-market-feed:${feed}:${timestamp}`));
}

Deno.serve(async (request: Request) => {
  if (request.method !== "GET") return errorResponse(405, "method");
  const feed = new URL(request.url).searchParams.get("feed") ?? "";
  if (!(await authorized(request, feed))) return errorResponse(401, "scheduler authentication");
  if (!Object.hasOwn(feeds, feed)) return errorResponse(400, "unknown feed");

  try {
    const response = await fetch(feeds[feed], {
      headers: {
        Accept: "application/json",
        Origin: "https://www.nasdaq.com",
        Referer: "https://www.nasdaq.com/market-activity/stocks/screener",
        "User-Agent": "coin-recomand/1.0",
      },
      redirect: "error",
      signal: AbortSignal.timeout(25_000),
    });
    if (!response.ok) {
      await response.body?.cancel();
      return errorResponse(502, "Nasdaq HTTP response", response.status);
    }
    if (!response.headers.get("Content-Type")?.includes("json")) {
      await response.body?.cancel();
      return errorResponse(502, "Nasdaq response is not JSON");
    }
    return new Response(response.body, {
      headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
    });
  } catch (error) {
    const timeout = error instanceof DOMException && error.name === "TimeoutError";
    return errorResponse(timeout ? 504 : 502, timeout ? "Nasdaq timeout" : "Nasdaq connection");
  }
});
