import { NextRequest, NextResponse } from "next/server";
import { recordAuthenticationFailure, signInWallet } from "@/lib/auth/wallet";
import { recordUserActivity } from "@/lib/records/activity";

export async function POST(request: NextRequest) {
	let claimedAddress = "";
	try {
		const body: unknown = await request.json();
		if (!body || typeof body !== "object" || Array.isArray(body)) {
			return NextResponse.json({ error: "MALFORMED_REQUEST" }, { status: 400 });
		}
		const { address, nonce, signature } = body as Record<string, unknown>;
		if (
			typeof address !== "string" ||
			typeof nonce !== "string" ||
			typeof signature !== "string"
		) {
			return NextResponse.json({ error: "MALFORMED_REQUEST" }, { status: 400 });
		}
		claimedAddress = address;
		const { session, user } = await signInWallet(address, nonce, signature);
		await recordUserActivity(request, { type: "SIGN_IN", walletAddress: session.address, profileId: user.id });
		return NextResponse.json({
			authenticated: true,
			session: {
				id: session.id,
				chainId: session.chainId,
				expiresAt: session.expiresAt.toISOString(),
				supabaseAccessToken: session.supabaseAccessToken,
				privileges: session.privileges,
			},
			user: {
				id: user.id,
				walletAddress: session.address,
				username: user.username ?? null,
				onboardingCompleted: user.onboardingCompleted,
				privileges: user.privileges,
			},
		});
	} catch (err) {
		await recordAuthenticationFailure();
		// The address is only what the caller claimed: the signature did not check out.
		if (claimedAddress) {
			await recordUserActivity(request, {
				type: "SIGN_IN_FAILED",
				walletAddress: claimedAddress,
				metadata: { reason: err instanceof Error ? err.message.slice(0, 200) : "unknown" },
			});
		}
		return NextResponse.json({ error: "AUTHENTICATION_FAILED" }, { status: 401 });
	}
}
