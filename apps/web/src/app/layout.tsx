import type { Metadata } from "next";
import Script from "next/script";
import { Inter } from "next/font/google";
import "./globals.css";
import { ClerkProvider } from "@clerk/nextjs";
import { AdminFloatingButtons } from "@/components/layout/AdminFloatingButtons";
import { ConvexClientProvider } from "@/lib/convex/client";
import { Providers } from "@/components/Providers";
import { Toaster } from "sonner";

const inter = Inter({ subsets: ["latin"], variable: "--font-inter", display: 'swap' });

export const metadata: Metadata = {
    title: "NorthByte Studio | Independent mobile app studio",
    description: "NorthByte Studio designs, builds and runs its own mobile apps, including JEMP for athletic training and MemoLib for audio learning.",
    openGraph: {
        title: "NorthByte Studio",
        description: "An independent studio for mobile apps. Makers of JEMP and MemoLib.",
        type: "website",
        locale: "en_US",
        siteName: "NorthByte Studio",
    }
};

export default function RootLayout({
    children,
}: Readonly<{
    children: React.ReactNode;
}>) {
    return (
        <ClerkProvider publishableKey={process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY!}>
            <html lang="en" className="dark scroll-smooth">
                <link rel="icon" href="/favicon.svg" sizes="any" />
                <body className={`${inter.variable} font-sans bg-background text-primary antialiased selection:bg-accent selection:text-surface`}>
                    <ConvexClientProvider>
                        <Providers>
                            {children}
                        </Providers>
                        <AdminFloatingButtons />
                        <Toaster position="bottom-right" theme="dark" />
                    </ConvexClientProvider>
                    {process.env.NODE_ENV === "production" && (
                        <Script
                            src="https://analytics.leonardogranetto.com/stats"
                            data-website-id="9bb8a627-585f-44ca-9c2b-23a5b5df66a9"
                            data-domains="northbyte.studio,www.northbyte.studio"
                            strategy="afterInteractive"
                        />
                    )}
                </body>
            </html>
        </ClerkProvider>
    );
}
