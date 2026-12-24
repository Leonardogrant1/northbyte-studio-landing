import type { Metadata } from "next";
import { ContactForm, ContactIntro } from "@/components/sections/ContactSection";
import { PageShell } from "@/components/layout/PageShell";

export const metadata: Metadata = { title: "Contact | NorthByte Studio" };

export default function ContactPage() {
    return (
        <PageShell tone="dark" title="Get in touch" intro={<ContactIntro className="text-white" />}>
            <div className="max-w-3xl">
                <ContactForm />
            </div>
        </PageShell>
    );
}
