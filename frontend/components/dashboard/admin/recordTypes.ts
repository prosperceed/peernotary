export interface RecordRow {
	tradeId: string;
	createdAt: string;
	updatedAt: string;
	seller: string;
	buyer: string;
	usdc: string;
	fiat: string;
	currency: string;
	rate: string;
	bank: string;
	account: string;
	lifecycle: string;
	paymentState: string;
	paymentRef: string;
	providerTxId: string;
	paidAt: string;
	attempts: number;
	releaseTx: string;
	failure: string;
	problem: boolean;
}

export interface TradeDossier {
	trade: Record<string, unknown>;
	attempts: Record<string, unknown>[];
	paymentEvents: Record<string, unknown>[];
	audit: Record<string, unknown>[];
	operations: Record<string, unknown>[];
}
