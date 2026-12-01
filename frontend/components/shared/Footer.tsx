import Link from "next/link";
import { arcChain } from "@/lib/web3/arcConfig";

const LINKS = [
	{ href: "/trade", label: "Trade" },
	{ href: "/docs", label: "Docs" },
];

export default function Footer() {
	return (
		<footer className="border-t border-line">
			<div className="mx-auto flex max-w-9xl flex-col gap-4 px-6 py-7 text-xs text-ink-3 sm:flex-row sm:items-center sm:justify-between">
				<span>PeerNotary · trust and settlement for programmable money</span>
				<div className="flex flex-wrap items-center gap-x-5 gap-y-2">
					<nav className="flex items-center gap-4">
						{LINKS.map(({ href, label }) => (
							<Link key={href} href={href} className="hover:text-ink">
								{label}
							</Link>
						))}
					</nav>
					<span className="flex items-center gap-2">
						<span className="net-dot h-1.5 w-1.5 rounded-full" />
						Settles on {arcChain.name}
					</span>
				</div>
			</div>
		</footer>
	);
}
