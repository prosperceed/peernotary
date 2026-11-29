import "server-only";

import { createHmac } from "node:crypto";
import type { NextRequest } from "next/server";
import { isSupabaseConfigured, supabaseServerUpsert } from "@/lib/supabase/server";

export type UserActivityType = "SIGN_IN" | "SIGN_IN_FAILED" | "SIGN_OUT" | "USERNAME_SET";

/** Keyed hash of the caller's IP: repeat sources match, raw addresses aren't stored. */
function hashIp(request: NextRequest): string | null {
	const ip = (request.headers.get("x-forwarded-for")?.split(",")[0] || request.headers.get("x-real-ip") || "").trim();
	const key = process.env.WALLET_SESSION_SECRET || process.env.TLSN_WEBHOOK_SECRET;
	if (!ip || !key) return null;
	return createHmac("sha256", key).update(ip).digest("hex").slice(0, 32);
}

/**
 * Appends to `user_activity_log` (migration 20261129000007). Never throws:
 * signing in must not depend on record keeping.
 */
export async function recordUserActivity(
	request: NextRequest,
	event: {
		type: UserActivityType;
		walletAddress: string;
		profileId?: string;
		metadata?: Record<string, unknown>;
	},
): Promise<void> {
	const wallet = event.walletAddress.trim().toLowerCase();
	if (!isSupabaseConfigured() || !/^0x[a-f0-9]{40}$/.test(wallet)) return;
	try {
		await supabaseServerUpsert("user_activity_log", {
			wallet_address: wallet,
			profile_id: event.profileId ?? null,
			event_type: event.type,
			success: event.type !== "SIGN_IN_FAILED",
			ip_hash: hashIp(request),
			user_agent: request.headers.get("user-agent")?.slice(0, 300) ?? null,
			country: request.headers.get("x-vercel-ip-country") ?? null,
			metadata: event.metadata ?? {},
		});
	} catch (err) {
		console.error("user activity not saved:", err instanceof Error ? err.message : err);
	}
}
