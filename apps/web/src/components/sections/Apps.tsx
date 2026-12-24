import Image from "next/image";
import Link from "next/link";
import { cn } from "@/lib/utils";

type Featured = {
    slug: string;
    name: string;
    headline: string;
    text: string;
    points: string[];
    appStore: string;
    googlePlay: string;
    shots: { src: string; alt: string }[];
    band: string;
    flip?: boolean;
};

const FEATURED: Featured[] = [
    {
        slug: "jemp",
        name: "JEMP",
        headline: "Athletic training, planned for your sport",
        text: "Tell JEMP your sport, your goals and your past injuries, and get a training plan built around them.",
        points: ["Plans for the gym, the field or at home", "Exercises explained on video", "Tests that track strength, jumps, speed and mobility"],
        appStore: "https://apps.apple.com/app/id6762546573",
        googlePlay: "https://play.google.com/store/apps/details?id=studio.northbyte.jemp",
        shots: [
            { src: "/apps/jemp-session.jpg", alt: "JEMP: a leg training session with its warm-up exercises" },
            { src: "/apps/jemp-today.jpg", alt: "JEMP: today's training" },
        ],
        band: "bg-[#80dafe]",
    },
    {
        slug: "memolib",
        name: "MemoLib",
        headline: "Turn documents into something you can listen to",
        text: "Upload a PDF, a YouTube link or a voice recording. MemoLib turns it into a spoken audio playlist for learning on the move.",
        points: ["Summaries read aloud", "Quizzes and flashcards from your own material", "A chat to ask about what you heard"],
        appStore: "https://apps.apple.com/app/id6499496318",
        googlePlay: "https://play.google.com/store/apps/details?id=com.memolib.app",
        shots: [
            { src: "/apps/memolib-player.jpg", alt: "MemoLib: audio player with the text to read along" },
            { src: "/apps/memolib-library.jpg", alt: "MemoLib: library of audio playlists" },
        ],
        band: "bg-[#ecb9ff]",
        flip: true,
    },
];

const MORE = [
    { slug: "discipl", name: "Discipl", text: "Daily affirmations and mindset training for athletes.", appStore: "https://apps.apple.com/app/id6760841733" },
    { slug: "keevio", name: "Keevio", text: "Clear summaries and key ideas from YouTube videos.", appStore: "https://apps.apple.com/app/id6757300072" },
    { slug: "veezy", name: "Veezy", text: "An AI vision board that keeps your goals in view.", appStore: "https://apps.apple.com/app/id6761725569" },
];

function Phone({ src, alt, className }: { src: string; alt: string; className?: string }) {
    return (
        <div className={cn("rounded-[13%/6%] bg-[#10131a] p-[1.6%] shadow-[0_30px_60px_-20px_rgba(2,18,48,0.55)] ring-1 ring-black/30", className)}>
            <div className="relative aspect-[1206/2622] overflow-hidden rounded-[11.5%/5.3%] bg-black">
                <Image src={src} alt={alt} fill sizes="(max-width: 768px) 50vw, 300px" className="object-cover object-top" />
            </div>
        </div>
    );
}

export function Apps() {
    return (
        <div id="apps">
            {FEATURED.map((app) => (
                <section key={app.slug} aria-labelledby={`${app.slug}-name`} className={cn("overflow-hidden text-[#021230]", app.band)}>
                    <div className="mx-auto grid max-w-[1240px] items-center gap-12 px-5 pt-16 md:grid-cols-2 md:px-10 md:pt-20">
                        <div className={cn("md:pb-20", app.flip && "md:order-2")}>
                            <div className="flex items-center gap-4">
                                <Image src={`/apps/${app.slug}-icon.jpg`} alt="" width={64} height={64} className="rounded-[22%]" />
                                <h2 id={`${app.slug}-name`} className="text-2xl font-bold">{app.name}</h2>
                            </div>
                            <p className="mt-7 text-balance text-3xl font-bold leading-[1.1] tracking-[-0.015em] md:text-[2.6rem]">{app.headline}</p>
                            <p className="mt-5 max-w-[34rem] text-[17px] leading-relaxed">{app.text}</p>
                            <ul className="mt-6 grid gap-2.5 leading-relaxed">
                                {app.points.map((p) => (
                                    <li key={p} className="flex gap-3">
                                        <svg aria-hidden viewBox="0 0 16 16" className="mt-1.5 h-4 w-4 flex-none"><path d="M2 8.5 6.2 13 14 3.5" fill="none" stroke="currentColor" strokeWidth="2.4" /></svg>
                                        {p}
                                    </li>
                                ))}
                            </ul>
                            <div className="mt-8 flex flex-wrap items-center gap-3">
                                <a href={app.appStore} className="rounded-xl bg-[#021230] px-5 py-3 font-semibold text-white transition-colors hover:bg-[#0b3c8c]">App Store</a>
                                <a href={app.googlePlay} className="rounded-xl bg-[#021230] px-5 py-3 font-semibold text-white transition-colors hover:bg-[#0b3c8c]">Google Play</a>
                                <Link href={`/support/${app.slug}`} className="px-3 py-3 font-semibold underline decoration-2 underline-offset-4 hover:no-underline">Support</Link>
                            </div>
                        </div>
                        {/* Handys laufen unten aus der Fläche */}
                        <div className={cn("mx-auto grid h-[440px] w-full max-w-[560px] grid-cols-2 items-start gap-4 sm:h-[520px] md:h-[600px] md:gap-6", app.flip && "md:order-1")}>
                            <Phone {...app.shots[0]} />
                            <Phone {...app.shots[1]} className="mt-14 md:mt-20" />
                        </div>
                    </div>
                </section>
            ))}

            <section aria-labelledby="more-apps" className="bg-white text-[#021230]">
                <div className="mx-auto max-w-[1240px] px-5 py-16 md:px-10 md:py-20">
                    <h2 id="more-apps" className="text-3xl font-bold tracking-[-0.015em]">Also on the App Store</h2>
                    <ul className="mt-10 grid gap-10 md:grid-cols-3">
                        {MORE.map((app) => (
                            <li key={app.slug} className="flex gap-5">
                                <Image src={`/apps/${app.slug}-icon.jpg`} alt="" width={80} height={80} className="h-20 w-20 flex-none rounded-[22%] ring-1 ring-black/10" />
                                <div>
                                    <h3 className="text-xl font-bold">{app.name}</h3>
                                    <p className="mt-1 leading-relaxed text-[#021230]/80">{app.text}</p>
                                    <a href={app.appStore} aria-label={`${app.name} on the App Store`} className="mt-2 inline-block py-1.5 font-semibold text-[#0a5bd0] underline decoration-2 underline-offset-4 hover:no-underline">App Store</a>
                                </div>
                            </li>
                        ))}
                    </ul>
                </div>
            </section>
        </div>
    );
}
