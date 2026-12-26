import type { ReactNode } from "react";
import Image from "next/image";
import Link from "next/link";
import { IcebergBody, IcebergTip } from "@/components/sections/Iceberg";

interface AuthShellProps {
    title: string;
    children: ReactNode;
    /** Links unter dem Formular */
    footer: ReactNode;
}

/** Rahmen für Login und Registrierung: Himmel, Wasserlinie und Eisberg wie auf der Startseite. */
export function AuthShell({ title, children, footer }: AuthShellProps) {
    return (
        <div className="relative isolate flex min-h-svh flex-col overflow-hidden">
            <div aria-hidden className="absolute inset-0 -z-10 flex flex-col">
                <div className="relative h-52 flex-none bg-[linear-gradient(180deg,#052a63_0%,#0b56a8_55%,#5cc0f2_100%)] sm:h-64 lg:h-[46svh]">
                    <div className="absolute inset-x-0 bottom-0 mx-auto flex max-w-[1240px] justify-end px-5 lg:px-10">
                        <IcebergTip className="block w-60 sm:w-80 lg:w-[min(50%,85svh)]" />
                    </div>
                </div>
                <div className="relative flex-1 border-t-[6px] border-[#0d8dfd] bg-[linear-gradient(180deg,#07468f_0%,#04275c_45%,#021230_100%)]">
                    <div className="absolute inset-x-0 top-0 mx-auto hidden h-[44svh] max-w-[1240px] justify-end px-10 lg:flex">
                        <IcebergBody className="block h-full w-[min(50%,85svh)]" />
                    </div>
                </div>
            </div>

            <header className="mx-auto w-full max-w-[1240px] px-5 pt-6 lg:px-10">
                <Link href="/" className="inline-block transition-opacity hover:opacity-80">
                    <Image src="/logo.svg" alt="NorthByte Studio" width={180} height={60} priority className="h-8 w-auto md:h-10" />
                </Link>
            </header>

            <main className="mx-auto flex w-full max-w-[1240px] flex-1 flex-col px-5 pb-10 pt-44 sm:pt-56 lg:justify-center lg:px-10 lg:py-10">
                <div className="mx-auto w-full max-w-md lg:mx-0 lg:rounded-2xl lg:bg-background lg:p-8">
                    <h1 className="mb-6 text-3xl font-bold tracking-[-0.02em]">{title}</h1>
                    {children}
                    <div className="mt-6 grid gap-1 text-sm">{footer}</div>
                </div>
            </main>
        </div>
    );
}

export const authLinkClass =
    "justify-self-start py-1.5 font-semibold text-accent underline decoration-2 underline-offset-4 hover:no-underline";

export const authButtonClass =
    "w-full rounded-xl bg-white py-3.5 text-lg font-semibold text-[#052a63] transition-colors hover:bg-[#d9f3ff] disabled:cursor-not-allowed disabled:opacity-50";
