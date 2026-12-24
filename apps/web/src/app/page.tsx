import { figtree } from "@/lib/fonts";
import { Header } from "@/components/layout/Header";
import { Footer } from "@/components/layout/Footer";
import { Hero } from "@/components/sections/Hero";
import { Apps } from "@/components/sections/Apps";
import { ContactSection } from "@/components/sections/ContactSection";

export default function Home() {
    return (
        <main className={`${figtree.className} flex min-h-screen flex-col`}>
            <Header />
            <Hero />
            <Apps />
            <ContactSection />
            <Footer />
        </main>
    );
}
