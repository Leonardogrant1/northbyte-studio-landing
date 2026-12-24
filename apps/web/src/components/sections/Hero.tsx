import Link from "next/link";
import { IcebergBody, IcebergTip } from "./Iceberg";

// Eisberg wie im Logo: Hero ist der Himmel mit der Spitze, die Sektion darunter
// das Wasser mit dem Rest. Beide Hälften haben dieselbe Breite und Spalte,
// damit sie sich an der Wasserlinie treffen.
const WORK = [
    { title: "Product and design", text: "Deciding what an app should do, and how every screen looks and behaves." },
    { title: "Programming", text: "The iPhone and Android apps, plus the systems behind them." },
    { title: "Operations", text: "Servers, updates and fixes, for as long as an app is in the stores." },
    { title: "Publishing", text: "Store listings, releases and in-app subscriptions on the App Store and Google Play." },
    { title: "Customer support", text: "Questions are answered by the studio itself, not by an outside call center." },
];

const GRID = "mx-auto grid max-w-[1240px] px-5 md:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)] md:gap-10 md:px-10";

export function Hero() {
    return (
        <>
            <section className="relative overflow-hidden bg-[linear-gradient(180deg,#052a63_0%,#0b56a8_55%,#5cc0f2_100%)]">
                {/* Ferne Eisberge am Horizont */}
                <svg aria-hidden viewBox="0 0 1200 90" preserveAspectRatio="xMinYMax slice" className="absolute inset-x-0 bottom-0 h-16 w-full md:h-24">
                    <path d="M40 90 95 50 130 58 180 22 225 60 262 52 310 90Z" fill="#8fd6f7" />
                    <path d="M180 22 225 60 262 52 310 90H205L190 60Z" fill="#74c8f1" />
                    <path d="M395 90 430 66 460 72 492 48 540 90Z" fill="#7fcff4" />
                </svg>
                <div className={`${GRID} relative pt-32 md:min-h-[min(780px,86svh)] md:pt-36`}>
                    <div className="pb-14 md:self-center md:pb-32">
                        <h1 className="text-balance text-[2.6rem] font-bold leading-[1.05] tracking-[-0.02em] text-white sm:text-5xl lg:text-6xl">
                            An independent studio for mobile apps
                        </h1>
                        <p className="mt-6 max-w-[34rem] text-pretty text-lg leading-relaxed text-white/90">
                            NorthByte Studio designs, builds and runs its own apps for training, learning and focus.
                            Five of them are on the App Store today.
                        </p>
                        <div className="mt-9 flex flex-wrap gap-3">
                            <Link href="/#apps" className="rounded-xl bg-white px-6 py-3.5 font-semibold text-[#052a63] transition-colors hover:bg-[#d9f3ff]">
                                See the apps
                            </Link>
                            <Link href="/#contact" className="rounded-xl bg-[#052a63] px-6 py-3.5 font-semibold text-white transition-colors hover:bg-[#031c45]">
                                Get in touch
                            </Link>
                        </div>
                    </div>
                    <IcebergTip className="block w-full self-end" />
                </div>
            </section>

            <section id="studio" className="relative overflow-hidden border-t-[6px] border-[#0d8dfd] bg-[linear-gradient(180deg,#07468f_0%,#04275c_45%,#021230_100%)]">
                <div className={GRID}>
                    <IcebergBody className="block w-full md:order-2 lg:h-[88%]" />
                    <div className="pb-20 pt-10 md:py-24">
                        <h2 className="text-balance text-3xl font-bold leading-[1.1] tracking-[-0.015em] text-white md:text-[2.6rem]">
                            Most of an app is below the surface
                        </h2>
                        <p className="mt-5 max-w-[34rem] text-[17px] leading-relaxed text-white/85">
                            NorthByte Studio is an independent app studio from Germany. We only make our own products,
                            so everything from the first idea to customer support happens in-house.
                        </p>
                        <dl className="mt-10 grid gap-6">
                            {WORK.map((w) => (
                                <div key={w.title}>
                                    <dt className="text-lg font-semibold text-[#80dafe]">{w.title}</dt>
                                    <dd className="mt-1 max-w-[32rem] leading-relaxed text-white/85">{w.text}</dd>
                                </div>
                            ))}
                        </dl>
                    </div>
                </div>
            </section>
        </>
    );
}
