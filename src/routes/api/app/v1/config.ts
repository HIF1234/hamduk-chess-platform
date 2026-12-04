import { createFileRoute } from "@tanstack/react-router";
import { APP_API_VERSION, appEndpoint } from "@/lib/app-api.server";

const SITE = "https://play.chess.hamduk.com.ng";

/** Everything the app needs before sign-in: backend details, minimum supported app version,
 *  time controls and the bot personalities (so bots play on-device exactly as on the site).
 *  Public; safe to cache for an hour. */
export const Route = createFileRoute("/api/app/v1/config")({
  server: {
    handlers: {
      GET: appEndpoint(async () => {
        const [{ BOT_PERSONAS }, { TIME_CONTROLS }] = await Promise.all([
          import("@/lib/bot-personas"),
          import("@/lib/time-controls"),
        ]);
        return {
          apiVersion: APP_API_VERSION,
          // Raise to force old apps to update after a breaking change.
          minAppVersion: process.env.APP_MIN_VERSION ?? "1.0.0",
          // Optional: set when a newer version exists but isn't required yet. The app shows
          // a small dismissible banner instead of blocking, when this is above its own version.
          latestAppVersion: process.env.APP_LATEST_VERSION ?? null,
          // Server-controlled downtime notice. Shown as a banner; offline features (bots,
          // puzzles, local play) keep working underneath it.
          maintenance: {
            enabled: process.env.MAINTENANCE_ENABLED === "true",
            message: process.env.MAINTENANCE_MESSAGE ?? "We're upgrading. Back soon.",
          },
          // Remote kill switches so a feature can be turned off without an app release.
          // Covers anything store-policy, payment, or abuse risk might force off on short
          // notice. Missing keys default to enabled.
          features: {
            paidTournaments: process.env.FEATURE_PAID_TOURNAMENTS !== "false",
            // Paystack checkout for a subscription upgrade -- real money, external payment
            // redirect, the kind of flow a store review can object to.
            subscriptionUpgrade: process.env.FEATURE_SUBSCRIPTION_UPGRADE !== "false",
            // Paystack checkout for booking a coach -- same payment/store risk as above.
            coachBooking: process.env.FEATURE_COACH_BOOKING !== "false",
            // Player-to-player messaging -- user-generated content with abuse risk; an off
            // switch means we don't need a release to respond to a spike in reports.
            chat: process.env.FEATURE_CHAT !== "false",
          },
          supabase: {
            url: process.env.SUPABASE_URL,
            // The publishable (anon) key; it's already public in the website's bundle.
            anonKey: process.env.SUPABASE_PUBLISHABLE_KEY,
          },
          // The Web-type OAuth client used as the audience for Google sign-in (native
          // Android sign-in requests an ID token issued for this client, which is what
          // Supabase's Google provider is configured to accept). Google sign-in is hidden
          // in the app until this is set — no Android client exists to sign in with yet.
          googleWebClientId: process.env.GOOGLE_WEB_CLIENT_ID ?? null,
          timeControls: TIME_CONTROLS,
          bots: BOT_PERSONAS.map((b) => ({
            id: b.id,
            name: b.name,
            hometown: b.hometown,
            rating: b.rating,
            tier: b.tier,
            catchphrase: b.catchphrase,
            catchphrasePidgin: b.catchphrasePidgin,
            blunderLine: b.blunderLine,
            blunderLinePidgin: b.blunderLinePidgin,
            checkmateLine: b.checkmateLine,
            checkmateLinePidgin: b.checkmateLinePidgin,
            bio: b.bio,
            avatar: b.avatar,
            portraitUrl: b.portrait.startsWith("http") ? b.portrait : `${SITE}${b.portrait}`,
            engine: {
              depthMin: b.depthMin,
              depthMax: b.depthMax,
              blunderRate: b.blunderRate,
              randomness: b.randomness,
              movetimeMs: b.movetimeMs,
              openingRepertoire: b.openingRepertoire,
              pool: b.pool,
              temperature: b.temperature,
              nodes: b.nodes,
            },
          })),
          limits: { freeDailyPuzzles: 20, freePuzzlePack: 30, paidPuzzlePack: 500 },
          links: {
            privacy: `${SITE}/privacy`,
            terms: `${SITE}/terms`,
            fairPlay: `${SITE}/fair-play`,
            billing: `${SITE}/billing`,
          },
        };
      }),
    },
  },
});
