import Link from "next/link";
import Image from "next/image";

export function Footer() {
    return (
        <footer className="bg-[#010b20] py-12">
            <div className="mx-auto max-w-[1240px] px-5 md:px-10 flex flex-col md:flex-row justify-between items-center gap-6">
                <div className="text-center md:text-left">
                    <Image src="/logo.svg" alt="NorthByte Studio" width={180} height={60} className="h-8 w-auto mb-2" />
                    <p className="text-sm text-muted">© {new Date().getFullYear()} NorthByte Studio. All rights reserved.</p>
                </div>

                <div className="flex flex-wrap justify-center gap-6">
                    <Link href="/#contact" className="text-sm text-secondary hover:text-accent transition-colors">Contact</Link>
                    <Link href="/privacy-policy" className="text-sm text-secondary hover:text-accent transition-colors">Privacy Policy</Link>
                    <Link href="/terms-of-use" className="text-sm text-secondary hover:text-accent transition-colors">Terms of Use</Link>
                </div>
            </div>
        </footer>
    );
}
