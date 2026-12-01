import type { Metadata } from "next";
import Footer from "@/components/shared/Footer";
import AboutPage from "@/components/about/AboutPage";

export const metadata: Metadata = {
	title: "About",
	description:
		"PeerNotary is a trust and settlement layer between programmable money and the real world. Funds settle only when what happened off-chain is proven. USDC to fiat is the first market.",
};

export default function About() {
	return (
		<div className="flex min-h-screen flex-col">
			<main className="flex-1">
				<AboutPage />
			</main>
			<Footer />
		</div>
	);
}
