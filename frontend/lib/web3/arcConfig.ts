/**
 * arcConfig.ts
 * ─────────────────────────────────────────────────────────────────────────────
 * Single source of truth for every Web3 constant in the Arc P2P dApp.
 *
 * Exports:
 *   arcChain            – Active Arc chain (testnet/mainnet via NEXT_PUBLIC_APP_NETWORK)
 *   wagmiConfig         – Wagmi v2 QueryClient-backed config (injected wallet)
 *   ESCROW_ADDRESS      – Deployed ArcP2PEscrowService contract address
 *   USDC_ADDRESS        – USDC token contract on the active Arc network
 *   ESCROW_ABI          – Full typed ABI for ArcP2PEscrowService
 *   USDC_ABI            – Minimal ERC-20 ABI (approve + allowance only)
 *   ARCSCAN_TX          – Helper: build a testnet block-explorer TX link
 *   ARCSCAN_ADDR        – Helper: build a testnet block-explorer address link
 *   formatUsdc          – Format micro-USDC (6 dec) → human "1.00 USDC"
 *   parseUsdc           – Parse "1.00" → BigInt 1_000_000n
 *   hashBankDetails     – keccak256 of bank routing details (client-side)
 */

import { createConfig, http } from "wagmi";
import { injected } from "wagmi/connectors";
import { defineChain, keccak256, toBytes } from "viem";
import { IS_TESTNET, NETWORK } from "@/lib/env/network";

// ─── ARC CHAIN DEFINITION ─────────────────────────────────────────────────────
/**
 * The active Arc chain (testnet or mainnet, from NEXT_PUBLIC_APP_NETWORK).
 * USDC is the native gas token: the *native* balance uses 18 decimals,
 * while the ERC-20 interface at USDC_ADDRESS uses 6.
 */
export const arcChain = defineChain({
	id: NETWORK.chainId,
	name: NETWORK.chainName,
	nativeCurrency: { name: "USD Coin", symbol: "USDC", decimals: 18 },
	rpcUrls: {
		default: { http: [NETWORK.rpcUrl] },
		public: { http: [NETWORK.rpcUrl] },
	},
	blockExplorers: {
		default: { name: "ArcScan", url: NETWORK.explorerUrl },
	},
	testnet: IS_TESTNET,
});

// ─── WAGMI CONFIG ─────────────────────────────────────────────────────────────
export const wagmiConfig = createConfig({
	chains: [arcChain],
	connectors: [injected()], // MetaMask, Rabby, Frame, etc.
	transports: {
		[arcChain.id]: http(NETWORK.rpcUrl),
	},
});

// ─── CONTRACT ADDRESSES (per network) ─────────────────────────────────────────
export const ESCROW_ADDRESS = NETWORK.escrowAddress;
/** Circle USDC ERC-20 interface on the active Arc network (6 decimals). */
export const USDC_ADDRESS = NETWORK.usdcAddress;

export const ZERO_ADDRESS = "0x0000000000000000000000000000000000000000" as const;

/** True when a trade/listing id refers to a real on-chain escrow record. */
export function isOnChainTradeId(id: string | null | undefined): id is string {
	return typeof id === "string" && /^[1-9]\d*$/.test(id);
}

// ─── ARCSCAN LINK BUILDERS ────────────────────────────────────────────────────
export const ARCSCAN_TX = (hash: string) => `${NETWORK.explorerUrl}/tx/${hash}`;
export const ARCSCAN_ADDR = (address: string) => `${NETWORK.explorerUrl}/address/${address}`;

// ─── USDC HELPERS (6 DECIMALS) ────────────────────────────────────────────────
/** Convert micro-USDC BigInt → human-readable string: 1_000_000n → "1.00" */
export function formatUsdc(microUsdc: bigint, decimals = 2): string {
	const whole = microUsdc / 1_000_000n;
	const frac = microUsdc % 1_000_000n;
	const fracStr = String(frac).padStart(6, "0");
	if (decimals < 6 && frac % BigInt(10 ** (6 - decimals)) !== 0n) {
		return `${whole}.${fracStr.replace(/0+$/, "")}`;
	}
	return `${whole}.${fracStr.slice(0, decimals)}`;
}

/**
 * Strict integer-only parser converting a human USDC string into micro-USDC (6 decimals).
 * Rejects zero, negative, malformed, or >6 decimal precision inputs.
 */
export function parseUsdc(humanAmount: string): bigint {
	const cleaned = humanAmount.replace(/,/g, "").trim();
	if (!/^\d+(\.\d{1,6})?$/.test(cleaned)) {
		throw new Error(
			"Invalid USDC amount. Enter a positive number with at most 6 decimal places.",
		);
	}
	const [whole, frac = ""] = cleaned.split(".");
	const fracPadded = frac.padEnd(6, "0").slice(0, 6);
	const units = BigInt(whole) * 1_000_000n + BigInt(fracPadded);
	if (units <= 0n) {
		throw new Error("USDC amount must be greater than zero.");
	}
	return units;
}

/**
 * Hash bank routing details client-side before sending on-chain.
 * The contract only stores the hash — never the raw banking data.
 *
 * @param bankName    e.g. "GTBank"
 * @param accountNo   e.g. "0123456789"
 * @param sortCode    e.g. "058" (optional, leave "" if not applicable)
 */
export function hashBankDetails(
	bankName: string,
	accountNo: string,
	sortCode: string = "",
): `0x${string}` {
	const raw = `${bankName}|${accountNo}|${sortCode}`;
	return keccak256(toBytes(raw));
}

// ─── ESCROW ABI ───────────────────────────────────────────────────────────────
/**
 * Typed ABI for ArcP2PEscrowService.sol — only the functions the frontend
 * needs to call. Extend with the full ABI if you need admin functions.
 */
export const ESCROW_ABI = [
	// ── Custom errors (lets viem decode reverts into readable messages) ──
	{ type: "error", name: "Unauthorized", inputs: [] },
	{ type: "error", name: "InvalidAmount", inputs: [] },
	{
		type: "error",
		name: "InsufficientInventory",
		inputs: [
			{ name: "requested", type: "uint256" },
			{ name: "available", type: "uint256" },
		],
	},
	{
		type: "error",
		name: "InvalidState",
		inputs: [
			{ name: "current", type: "uint8" },
			{ name: "required", type: "uint8" },
		],
	},
	{ type: "error", name: "ZeroAddress", inputs: [] },
	{ type: "error", name: "SlashWindowExpired", inputs: [] },
	{ type: "error", name: "FeeTooHigh", inputs: [] },
	{ type: "error", name: "TransferFailed", inputs: [] },
	// ── Write functions ──
	{
		name: "initiateTrade",
		type: "function",
		stateMutability: "nonpayable",
		inputs: [
			{ name: "_cryptoAmount", type: "uint256" },
			{ name: "_hashedBankDetails", type: "bytes32" },
		],
		outputs: [{ name: "tradeId", type: "uint256" }],
	},
	{
		name: "fundBuyerCollateral",
		type: "function",
		stateMutability: "nonpayable",
		inputs: [
			{ name: "_tradeId", type: "uint256" },
			{ name: "_collateral", type: "uint256" },
		],
		outputs: [],
	},
	{
		name: "allocatePartialOrder",
		type: "function",
		stateMutability: "nonpayable",
		inputs: [
			{ name: "_parentListingId", type: "uint256" },
			{ name: "_requestedAmount", type: "uint256" },
			{ name: "_buyer", type: "address" },
		],
		outputs: [{ name: "childTradeId", type: "uint256" }],
	},
	{
		name: "withdrawAvailableInventory",
		type: "function",
		stateMutability: "nonpayable",
		inputs: [
			{ name: "_listingId", type: "uint256" },
			{ name: "_amount", type: "uint256" },
		],
		outputs: [],
	},
	{
		name: "markFiatSent",
		type: "function",
		stateMutability: "nonpayable",
		inputs: [{ name: "_tradeId", type: "uint256" }],
		outputs: [],
	},
	{
		name: "releaseFunds",
		type: "function",
		stateMutability: "nonpayable",
		inputs: [{ name: "_tradeId", type: "uint256" }],
		outputs: [],
	},
	{
		name: "oracleRelease",
		type: "function",
		stateMutability: "nonpayable",
		inputs: [
			{ name: "_tradeId", type: "uint256" },
			{ name: "_proofId", type: "bytes32" },
		],
		outputs: [],
	},
	{
		name: "oracleSettleOrder",
		type: "function",
		stateMutability: "nonpayable",
		inputs: [
			{ name: "_tradeId", type: "uint256" },
			{ name: "_buyer", type: "address" },
			{ name: "_amount", type: "uint256" },
			{ name: "_proofId", type: "bytes32" },
		],
		outputs: [{ name: "settledTradeId", type: "uint256" }],
	},
	{
		name: "raiseDispute",
		type: "function",
		stateMutability: "nonpayable",
		inputs: [{ name: "_tradeId", type: "uint256" }],
		outputs: [],
	},
	{
		name: "reclaimExpiredTrade",
		type: "function",
		stateMutability: "nonpayable",
		inputs: [{ name: "_tradeId", type: "uint256" }],
		outputs: [],
	},
	// ── Read functions ──
	{
		name: "getTrade",
		type: "function",
		stateMutability: "view",
		inputs: [{ name: "_tradeId", type: "uint256" }],
		outputs: [
			{
				type: "tuple",
				components: [
					{ name: "seller", type: "address" },
					{ name: "buyer", type: "address" },
					{ name: "cryptoAmount", type: "uint256" },
					{ name: "buyerCollateral", type: "uint256" },
					{ name: "privacyHashedBankDetails", type: "bytes32" },
					{ name: "status", type: "uint8" },
					{ name: "createdAt", type: "uint64" },
					{ name: "fundedAt", type: "uint64" },
					{ name: "fiatSentAt", type: "uint64" },
					{ name: "proofId", type: "bytes32" },
				],
			},
		],
	},
	{
		name: "getListingInventory",
		type: "function",
		stateMutability: "view",
		inputs: [{ name: "_listingId", type: "uint256" }],
		outputs: [
			{
				type: "tuple",
				components: [
					{ name: "listingTradeId", type: "uint256" },
					{ name: "seller", type: "address" },
					{ name: "totalDeposited", type: "uint256" },
					{ name: "availableAmount", type: "uint256" },
					{ name: "allocatedAmount", type: "uint256" },
					{ name: "activeChildTradeId", type: "uint256" },
					{ name: "privacyHashedBankDetails", type: "bytes32" },
					{ name: "active", type: "bool" },
				],
			},
		],
	},
	{
		name: "calculateNetRelease",
		type: "function",
		stateMutability: "view",
		inputs: [{ name: "_tradeId", type: "uint256" }],
		outputs: [
			{ name: "buyerReceives", type: "uint256" },
			{ name: "platformFee", type: "uint256" },
		],
	},
	{
		name: "feeBps",
		type: "function",
		stateMutability: "view",
		inputs: [],
		outputs: [{ type: "uint16" }],
	},
	// ── Events ──
	{
		name: "TradeInitiated",
		type: "event",
		inputs: [
			{ name: "tradeId", type: "uint256", indexed: true },
			{ name: "seller", type: "address", indexed: true },
			{ name: "cryptoAmount", type: "uint256", indexed: false },
			{ name: "hashedBankDetails", type: "bytes32", indexed: false },
		],
	},
	{
		name: "TradeFunded",
		type: "event",
		inputs: [
			{ name: "tradeId", type: "uint256", indexed: true },
			{ name: "buyer", type: "address", indexed: true },
			{ name: "buyerCollateral", type: "uint256", indexed: false },
		],
	},
	{
		name: "TradeCompleted",
		type: "event",
		inputs: [
			{ name: "tradeId", type: "uint256", indexed: true },
			{ name: "buyer", type: "address", indexed: true },
			{ name: "amountAfterFee", type: "uint256", indexed: false },
			{ name: "fee", type: "uint256", indexed: false },
		],
	},
	{
		name: "PartialOrderAllocated",
		type: "event",
		inputs: [
			{ name: "parentListingId", type: "uint256", indexed: true },
			{ name: "childTradeId", type: "uint256", indexed: true },
			{ name: "buyer", type: "address", indexed: true },
			{ name: "allocatedAmount", type: "uint256", indexed: false },
			{ name: "remainingAvailable", type: "uint256", indexed: false },
		],
	},
	{
		name: "OracleProofSubmitted",
		type: "event",
		inputs: [
			{ name: "tradeId", type: "uint256", indexed: true },
			{ name: "proofId", type: "bytes32", indexed: true },
		],
	},
	{
		name: "TradeDisputed",
		type: "event",
		inputs: [
			{ name: "tradeId", type: "uint256", indexed: true },
			{ name: "raisedBy", type: "address", indexed: true },
		],
	},
	{
		name: "TradeResolved",
		type: "event",
		inputs: [
			{ name: "tradeId", type: "uint256", indexed: true },
			{ name: "winner", type: "address", indexed: true },
			{ name: "buyerSlashed", type: "bool", indexed: false },
		],
	},
] as const;

// ─── ERC-20 MINIMAL ABI (approve + allowance) ────────────────────────────────
export const USDC_ABI = [
	{
		name: "approve",
		type: "function",
		stateMutability: "nonpayable",
		inputs: [
			{ name: "spender", type: "address" },
			{ name: "amount", type: "uint256" },
		],
		outputs: [{ type: "bool" }],
	},
	{
		name: "allowance",
		type: "function",
		stateMutability: "view",
		inputs: [
			{ name: "owner", type: "address" },
			{ name: "spender", type: "address" },
		],
		outputs: [{ type: "uint256" }],
	},
	{
		name: "balanceOf",
		type: "function",
		stateMutability: "view",
		inputs: [{ name: "account", type: "address" }],
		outputs: [{ type: "uint256" }],
	},
	{
		name: "decimals",
		type: "function",
		stateMutability: "view",
		inputs: [],
		outputs: [{ type: "uint8" }],
	},
] as const;

// ─── TRADE STATUS ENUM (mirrors Solidity) ────────────────────────────────────
export const TradeStatusEnum = {
	0: "Created",
	1: "Funded",
	2: "FiatSent",
	3: "Completed",
	4: "Disputed",
	5: "Resolved",
} as const;

export type OnChainTradeStatus = keyof typeof TradeStatusEnum;

// ─── CONSTANTS ───────────────────────────────────────────────────────────────
/** Mandatory 50 USDC buyer collateral removed (seller-funded escrow model) */
export const MIN_COLLATERAL_USDC = 0n;

/** Estimated Arc Network transaction gas fee in micro-USDC (0.0031 USDC) */
export const ESTIMATED_ARC_GAS_USDC = 3_100n;

/** Default platform fee: 1% (100 bps) */
export const DEFAULT_FEE_BPS = 100;

interface Eip1193Provider {
	request: (args: { method: string; params?: unknown[] }) => Promise<unknown>;
}

function getInjectedProvider(): Eip1193Provider | null {
	if (typeof window === "undefined") return null;
	const win = window as unknown as { ethereum?: Eip1193Provider };
	return win.ethereum ?? null;
}

/**
 * Pulls a readable message out of anything a wallet may throw. Extensions often
 * reject with a plain object such as `{ code: 4001, message: "…" }` (sometimes
 * nested under `data`, `error` or `cause`) rather than an Error, and `String()`
 * on that gives "[object Object]".
 */
export function extractErrorMessage(err: unknown, depth = 0): string {
	if (typeof err === "string") return err === "[object Object]" ? "" : err;
	if (!err || typeof err !== "object" || depth > 4) return "";
	const e = err as Record<string, unknown>;
	for (const key of ["shortMessage", "message", "reason", "details"]) {
		const value = e[key];
		if (typeof value === "string" && value.trim() && value !== "[object Object]") return value;
	}
	for (const key of ["data", "error", "cause", "originalError", "message"]) {
		const nested = extractErrorMessage(e[key], depth + 1);
		if (nested) return nested;
	}
	return "";
}

/** EIP-1193 / JSON-RPC error code, wherever the wallet put it. */
export function extractErrorCode(err: unknown, depth = 0): number | undefined {
	if (!err || typeof err !== "object" || depth > 4) return undefined;
	const e = err as Record<string, unknown>;
	if (typeof e.code === "number") return e.code;
	for (const key of ["data", "error", "cause", "originalError"]) {
		const nested = extractErrorCode(e[key], depth + 1);
		if (nested !== undefined) return nested;
	}
	return undefined;
}

/** True when the person declined the prompt; we must not prompt them again. */
export function isUserRejection(err: unknown): boolean {
	const message = extractErrorMessage(err).toLowerCase();
	return (
		extractErrorCode(err) === 4001 ||
		message.includes("user rejected") ||
		message.includes("user denied") ||
		message.includes("rejected the request") ||
		message.includes("action_rejected") ||
		message.includes("cancelled")
	);
}

/** Wraps whatever was thrown in a real Error, keeping its message and code. */
function asError(err: unknown, fallback: string): Error {
	if (err instanceof Error) return err;
	const error = new Error(extractErrorMessage(err) || fallback) as Error & { code?: number };
	error.code = extractErrorCode(err);
	return error;
}

/**
 * Resilient message signing that avoids Wagmi v2 stale connector `getChainId is not a function`
 * errors by falling back directly to the browser's EIP-1193 `personal_sign` method.
 */
export async function signWalletMessage(
	message: string,
	account: `0x${string}`,
	wagmiSignAsync?: (args: { message: string; account?: `0x${string}` }) => Promise<`0x${string}`>,
): Promise<`0x${string}`> {
	if (wagmiSignAsync) {
		try {
			return await wagmiSignAsync({ message, account });
		} catch (err) {
			// If the person declined in their wallet, do not prompt a second time.
			if (isUserRejection(err) || extractErrorCode(err) === -32002) {
				throw asError(err, "You cancelled the request in your wallet.");
			}
			// Otherwise (e.g. `connection.connector.getChainId is not a function`), fall through to EIP-1193
		}
	}

	const provider = getInjectedProvider();
	if (!provider) {
		throw new Error("No wallet extension detected. Please install or unlock MetaMask.");
	}

	let sig: unknown;
	try {
		sig = await provider.request({
			method: "personal_sign",
			params: [message, account],
		});
	} catch (err) {
		throw asError(err, "Your wallet couldn't sign the message. Unlock it and try again.");
	}

	if (typeof sig !== "string" || !sig.startsWith("0x")) {
		throw new Error("Wallet did not return a valid signature.");
	}
	return sig as `0x${string}`;
}

/**
 * Resilient chain switcher for the active Arc network that falls back to
 * `wallet_switchEthereumChain` and `wallet_addEthereumChain` if Wagmi's connector state is stale.
 */
export async function switchToArc(
	wagmiSwitchAsync?: (args: { chainId: number }) => Promise<unknown>,
): Promise<void> {
	if (wagmiSwitchAsync) {
		try {
			await wagmiSwitchAsync({ chainId: arcChain.id });
			return;
		} catch (err) {
			if (isUserRejection(err)) {
				throw asError(err, "You cancelled the request in your wallet.");
			}
		}
	}

	const provider = getInjectedProvider();
	if (!provider) {
		throw new Error("No wallet extension detected.");
	}

	const hexChainId = `0x${arcChain.id.toString(16)}`;
	try {
		await provider.request({
			method: "wallet_switchEthereumChain",
			params: [{ chainId: hexChainId }],
		});
	} catch (switchErr) {
		const code = (switchErr as { code?: number })?.code;
		if (code === 4902) {
			await provider.request({
				method: "wallet_addEthereumChain",
				params: [
					{
						chainId: hexChainId,
						chainName: arcChain.name,
						nativeCurrency: arcChain.nativeCurrency,
						rpcUrls: [arcChain.rpcUrls.default.http[0]],
						blockExplorerUrls: [arcChain.blockExplorers.default.url],
					},
				],
			});
			return;
		}
		throw switchErr;
	}
}

const CONTRACT_ERROR_MESSAGES: Record<string, string> = {
	Unauthorized:
		"The escrow contract rejected this action for your wallet (wrong role, or the listing already has an active order).",
	InvalidAmount: "The escrow contract rejected the amount.",
	InsufficientInventory: "This listing doesn't have enough USDC available on-chain.",
	InvalidState: "This trade is not in the right on-chain state for that action.",
	ZeroAddress: "A required wallet address is missing.",
	SlashWindowExpired: "The dispute window for this trade has closed.",
	TransferFailed: "The USDC transfer failed. Check your balance and allowance.",
};

/**
 * Converts technical wallet/connector exceptions into clear, non-technical messages for users.
 */
export function formatUserFriendlyWalletError(
	err: unknown,
	fallback = "Could not complete wallet request. Please try again.",
): string {
	// viem ContractFunctionRevertedError carries the decoded custom error name.
	const walk = err as {
		data?: { errorName?: string };
		cause?: unknown;
		shortMessage?: string;
	} | null;
	let cursor: typeof walk = walk;
	for (let depth = 0; cursor && depth < 6; depth++) {
		const name = cursor.data?.errorName;
		if (name && CONTRACT_ERROR_MESSAGES[name]) return CONTRACT_ERROR_MESSAGES[name];
		cursor = cursor.cause as typeof walk;
	}

	const raw = extractErrorMessage(err);
	const lower = raw.toLowerCase();
	const code = extractErrorCode(err);

	if (isUserRejection(err)) {
		return "You cancelled the request in your wallet.";
	}

	if (code === 4100) {
		return "Your wallet hasn't authorised this site. Connect the account in your wallet and try again.";
	}

	if (lower.includes("not been configured") || lower.includes("onboarding")) {
		return "Another wallet extension that isn't set up yet answered. Finish setting it up or disable it, then try again.";
	}

	if (code === -32002 || lower.includes("already pending") || lower.includes("-32002")) {
		return "A wallet prompt is already open. Please check your wallet extension.";
	}

	if (
		lower.includes("chain mismatch") ||
		lower.includes("does not match the target chain") ||
		(lower.includes("switch") && lower.includes("chain")) ||
		lower.includes(NETWORK.chainName.toLowerCase())
	) {
		return `Switch your wallet to ${NETWORK.chainName} (chain ${NETWORK.chainId}) and try again.`;
	}

	if (lower.includes("timed out") || lower.includes("timeout")) {
		return "The network didn't confirm the transaction in time. Check ArcScan before retrying.";
	}

	if (
		lower.includes("getchainid") ||
		lower.includes("is not a function") ||
		lower.includes("connector") ||
		lower.includes("provider is disconnected")
	) {
		return "Your wallet connection needs a refresh. Disconnect and reconnect your wallet.";
	}

	if (
		lower.includes("insufficient funds") ||
		lower.includes("exceeds balance") ||
		lower.includes("insufficient balance")
	) {
		return "Not enough USDC in your wallet for this transaction (including gas).";
	}

	for (const [name, message] of Object.entries(CONTRACT_ERROR_MESSAGES)) {
		if (raw.includes(name)) return message;
	}

	// Never expose raw stack traces, TypeError strings, or RPC JSON blobs
	if (
		lower.includes("typeerror") ||
		lower.includes("undefined") ||
		lower.includes("null") ||
		lower.includes("viem") ||
		lower.includes("wagmi") ||
		raw.length > 140
	) {
		return fallback;
	}

	return raw || fallback;
}
