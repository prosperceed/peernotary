import { NextRequest, NextResponse } from "next/server";
import { getAuthenticatedUser, logoutWallet } from "@/lib/auth/wallet";
import { recordUserActivity } from "@/lib/records/activity";

export async function POST(request: NextRequest) {
	try {
		// Read who is signing out before the session is gone.
		const user = await getAuthenticatedUser().catch(() => null);
		await logoutWallet();
		if (user) {
			await recordUserActivity(request, { type: "SIGN_OUT", walletAddress: user.walletAddress, profileId: user.id });
		}
		return NextResponse.json({ authenticated: false });
	} catch {
		return NextResponse.json({ error: "LOGOUT_FAILED" }, { status: 500 });
	}
}
