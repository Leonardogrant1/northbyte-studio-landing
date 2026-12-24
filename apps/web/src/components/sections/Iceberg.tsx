// Facetten nach dem Logo, Licht von links. Wasserlinie bei y = 345.
export function IcebergTip({ className }: { className?: string }) {
    return (
        <svg viewBox="0 0 800 345" className={className} role="img" aria-label="Iceberg above the waterline">
            <path fill="#fff" d="M62 345 100 285 158 250 190 157H275L388 0 505 170 555 145 610 225 685 275 740 345Z" />
            <path fill="#80dafe" d="M388 0 505 170 452 262 372 205 380 104Z" />
            <path fill="#a9e6ff" d="M372 205 452 262 405 345H330L348 290Z" />
            <path fill="#5cc4f5" d="M555 145 610 225 685 275 740 345H560L590 262Z" />
            <path fill="#c9f0ff" d="M505 170 555 145 590 262 560 345H440Z" />
            <path fill="#a9e6ff" d="M248 208 332 252 335 345H270Z" />
            <path fill="#d9f5ff" d="M158 250 190 157 214 262 180 345H62L100 285Z" />
        </svg>
    );
}

export function IcebergBody({ className }: { className?: string }) {
    return (
        <svg viewBox="0 345 800 680" preserveAspectRatio="none" className={className} role="img" aria-label="The larger part of the iceberg under water">
            <path fill="#0d8dfd" d="M40 345H762L705 470 642 525 600 690 505 830 408 1005 300 840 188 705 150 565 78 480Z" />
            <path fill="#4db2ff" d="M40 345H262L215 455 150 565 78 480Z" />
            <path fill="#0672f5" d="M150 565 290 610 392 790 408 1005 300 840 188 705Z" />
            <path fill="#0a5bd0" d="M262 345H438L405 480 290 610 215 455Z" />
            <path fill="#01308a" d="M438 345H762L705 470 642 525 600 690 505 830 408 1005 392 790 475 610 405 480Z" />
            <path fill="#0a4bb5" d="M438 345H590L560 500 475 610 405 480Z" />
        </svg>
    );
}
