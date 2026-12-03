import { createFileRoute } from "@tanstack/react-router";
import { appEndpoint, query } from "@/lib/app-api.server";

const handler = appEndpoint(async ({ request, params }) => {
  const { getWrapGames } = await import("@/lib/wrap.server");
  return getWrapGames({ ...query(request), username: params.username });
});

/** A player's finished public games for one year, for Hamduk Chess Wrap. */
export const Route = createFileRoute("/api/app/v1/wrap/$username")({
  server: {
    handlers: {
      GET: async (ctx) => {
        const res = await handler(ctx);
        // The wrap's server calls this for every visitor from shared Vercel IPs: let the CDN
        // absorb repeats. A year's games only change as the player plays more.
        if (res.ok)
          res.headers.set("cache-control", "public, s-maxage=600, stale-while-revalidate=600");
        return res;
      },
    },
  },
});
