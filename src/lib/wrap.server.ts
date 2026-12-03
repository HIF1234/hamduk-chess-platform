// Hamduk Chess Wrap: a player's finished games for one year, for wrap.chess.hamduk.com.ng.
//
// GET /api/app/v1/wrap/{username}?year=2026&cursor=…
// Public, like /profile/{username}: every play profile is public. Only public,
// human (non-bot) games are served; aborted games are left out. Pages of 500 games,
// oldest first; pass `nextCursor` back as `cursor` until it's null.
import { z } from "zod";
import { Chess } from "chess.js";

export const WRAP_PAGE_SIZE = 500;
const FIRST_YEAR = 2026; // the platform's first migration is dated May 2026

const WrapInput = z.object({
  username: z
    .string()
    .min(1)
    .max(64)
    .regex(/^[a-z0-9_]+$/i),
  year: z.coerce
    .number()
    .int()
    .min(FIRST_YEAR)
    .max(new Date().getUTCFullYear())
    .default(() => new Date().getUTCFullYear()),
  cursor: z.string().max(200).optional(),
});

const NOT_PLAYED = ["abort", "first_move_timeout"];

type GameRow = {
  id: string;
  white_id: string;
  black_id: string;
  created_at: string;
  ended_at: string | null;
  time_control: string;
  initial_sec: number | null;
  increment_sec: number | null;
  variant: string;
  rated: boolean;
  is_correspondence: boolean;
  result: string | null;
  end_reason: string | null;
  ply: number;
  pgn: string;
  white_rating_before: number | null;
  black_rating_before: number | null;
  white_rating_delta: number | null;
  black_rating_delta: number | null;
};

export type WrapGame = {
  id: string;
  createdAt: string;
  endedAt: string | null;
  timeControl: string;
  initialSec: number | null;
  incrementSec: number | null;
  variant: string;
  rated: boolean;
  correspondence: boolean;
  /** white | black | draw */
  result: string | null;
  endReason: string | null;
  ply: number;
  pgn: string;
  /** Deepest named position in the game (lichess-org/chess-openings), or null */
  eco: string | null;
  opening: string | null;
  white: { username: string; ratingBefore: number | null; ratingDelta: number | null };
  black: { username: string; ratingBefore: number | null; ratingDelta: number | null };
};

/** Cursors are opaque to callers: base64url of the last game's created_at. */
export function encodeCursor(createdAt: string) {
  return Buffer.from(createdAt, "utf8").toString("base64url");
}

export function decodeCursor(cursor: string | undefined): string | null {
  if (!cursor) return null;
  const s = Buffer.from(cursor, "base64url").toString("utf8");
  if (Number.isNaN(Date.parse(s))) throw new Error("Invalid cursor");
  return s;
}

type OpeningNames = Record<string, [eco: string, name: string]>;
const positionKey = (fen: string) => fen.split(" ").slice(0, 4).join(" ");
const OPENING_PLIES = 30;

/** First `n` SAN moves of a PGN, without parsing the whole game. */
export function leadingSans(pgn: string, n: number): string[] {
  const text = pgn
    .replace(/^\s*\[[^\]]*\]\s*$/gm, " ") // headers
    .replace(/\{[^}]*\}/g, " ") // comments
    .replace(/;[^\n]*/g, " ");
  // Drop variations (nested parentheses)
  let movetext = "";
  let depth = 0;
  for (const ch of text) {
    if (ch === "(") depth++;
    else if (ch === ")") depth = Math.max(0, depth - 1);
    else if (depth === 0) movetext += ch;
  }
  const out: string[] = [];
  for (const tok of movetext.split(/\s+/)) {
    if (!tok || /^\d+\.+$/.test(tok) || /^\$\d+$/.test(tok) || /^(1-0|0-1|1\/2-1\/2|\*)$/.test(tok))
      continue;
    out.push(tok.replace(/^\d+\.+/, "").replace(/[!?]+$/, ""));
    if (out.length >= n) break;
  }
  return out.filter(Boolean);
}

/** Same lookup as opening prep (prep.functions.ts), but keeps the full name and only plays the opening. */
export function classifyOpening(pgn: string, variant: string, names: OpeningNames) {
  if (!pgn || variant !== "standard" || /\[FEN /.test(pgn)) return null;
  const board = new Chess();
  let hit: [string, string] | null = null;
  for (const san of leadingSans(pgn, OPENING_PLIES)) {
    try {
      board.move(san);
    } catch {
      break;
    }
    hit = names[positionKey(board.fen())] ?? hit;
  }
  return hit ? { eco: hit[0], name: hit[1] } : null;
}

export function toWrapGame(
  g: GameRow,
  names: Record<string, string>,
  openings?: OpeningNames,
): WrapGame {
  const opening = openings ? classifyOpening(g.pgn, g.variant, openings) : null;
  return {
    id: g.id,
    createdAt: g.created_at,
    endedAt: g.ended_at,
    timeControl: g.time_control,
    initialSec: g.initial_sec,
    incrementSec: g.increment_sec,
    variant: g.variant,
    rated: g.rated,
    correspondence: g.is_correspondence,
    result: g.result,
    endReason: g.end_reason,
    ply: g.ply,
    pgn: g.pgn,
    eco: opening?.eco ?? null,
    opening: opening?.name ?? null,
    white: {
      username: names[g.white_id] ?? "—",
      ratingBefore: g.white_rating_before,
      ratingDelta: g.white_rating_delta,
    },
    black: {
      username: names[g.black_id] ?? "—",
      ratingBefore: g.black_rating_before,
      ratingDelta: g.black_rating_delta,
    },
  };
}

export async function getWrapGames(input: unknown) {
  const data = WrapInput.parse(input);
  const after = decodeCursor(data.cursor);
  const { supabaseAdmin: s } = await import("@/integrations/supabase/client.server");
  const { OPENING_NAMES } = await import("@/lib/opening-names.data");

  const { data: profile, error } = await s
    .from("profiles")
    .select("id, username, country, rating, games_played, wins, losses, draws, created_at")
    .eq("username", data.username)
    .maybeSingle();
  if (error) throw new Error(error.message);
  // Same shape as /profile for an unknown name: 200 with profile null.
  if (!profile) return { version: 1, profile: null, year: data.year, games: [], nextCursor: null };

  const start = `${data.year}-01-01T00:00:00Z`;
  const end = `${data.year + 1}-01-01T00:00:00Z`;
  let q = s
    .from("games")
    .select(
      "id, white_id, black_id, created_at, ended_at, time_control, initial_sec, increment_sec, variant, rated, " +
        "is_correspondence, result, end_reason, ply, pgn, white_rating_before, black_rating_before, " +
        "white_rating_delta, black_rating_delta",
    )
    .or(`white_id.eq.${profile.id},black_id.eq.${profile.id}`)
    .eq("status", "completed")
    .eq("is_public", true)
    .eq("is_bot_game", false)
    .gte("created_at", start)
    .lt("created_at", end)
    .order("created_at", { ascending: true })
    .limit(WRAP_PAGE_SIZE);
  // Two games by one player can't start in the same microsecond, so created_at alone is a safe key.
  if (after) q = q.gt("created_at", after);
  const { data: rows, error: gErr } = await q.returns<GameRow[]>();
  if (gErr) throw new Error(gErr.message);
  const games = (rows ?? []).filter((g) => !NOT_PLAYED.includes(g.end_reason ?? ""));

  const ids = Array.from(new Set(games.flatMap((g) => [g.white_id, g.black_id])));
  const names: Record<string, string> = { [profile.id]: profile.username };
  if (ids.length > 1) {
    const { data: people } = await s.from("profiles").select("id, username").in("id", ids);
    for (const p of people ?? []) names[p.id] = p.username;
  }

  const last = rows?.[rows.length - 1];
  const nextCursor =
    rows && rows.length === WRAP_PAGE_SIZE && last ? encodeCursor(last.created_at) : null;

  // Header data only on the first page.
  let header = {};
  if (!after) {
    const [{ count: higher }, { data: ratings }] = await Promise.all([
      s.from("profiles").select("id", { count: "exact", head: true }).gt("rating", profile.rating),
      s
        .from("ratings")
        .select("time_control, variant, rating, games_played, wins, draws, losses")
        .eq("user_id", profile.id),
    ]);
    header = {
      rank: (higher ?? 0) + 1,
      ratings: (ratings ?? []).map((r) => ({
        timeControl: r.time_control,
        variant: r.variant,
        rating: r.rating,
        gamesPlayed: r.games_played,
        wins: r.wins,
        draws: r.draws,
        losses: r.losses,
      })),
    };
  }

  const { id: _id, ...publicProfile } = profile;
  return {
    version: 1,
    profile: publicProfile,
    year: data.year,
    ...header,
    games: games.map((g) => toWrapGame(g, names, OPENING_NAMES)),
    nextCursor,
  };
}
