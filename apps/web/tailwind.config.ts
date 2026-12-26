import type { Config } from "tailwindcss";
import typography from "@tailwindcss/typography";

// Farben kommen aus CSS-Variablen (globals.css), damit .admin-theme sie für das
// Admin-Panel umstellen kann, ohne die öffentlichen Seiten zu verändern.
const token = (name: string) =>
  (({ opacityValue }: { opacityValue?: string }) =>
    opacityValue === undefined || opacityValue.startsWith("var(")
      ? `rgb(var(--c-${name}) / var(--a-${name}, 1))`
      : `rgb(var(--c-${name}) / calc(${opacityValue} * var(--m-${name}, 1)))`) as unknown as string;

const config: Config = {
  content: [
    "./src/pages/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/components/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/app/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/lib/**/*.{ts,tsx}",
  ],
  theme: {
    extend: {
      colors: {
        background: token("background"),
        surface: token("surface"),
        surface2: token("surface2"),
        border: token("border"),
        primary: token("primary"),
        secondary: token("secondary"),
        muted: token("muted"),
        accent: {
          DEFAULT: token("accent"),
          blue: "#7AA7FF", // Arctic Blue
        },
      },
      backgroundImage: {
        "accent-gradient": "linear-gradient(90deg, #5EE7FF 0%, #7AA7FF 100%)",
        "gradient-radial": "radial-gradient(var(--tw-gradient-stops))",
      },
      fontFamily: {
        sans: ['var(--font-inter)', 'sans-serif'],
      },
      borderRadius: {
        '2xl': '24px',
        '3xl': '32px',
      }
    },
  },
  plugins: [typography],
};
export default config;
