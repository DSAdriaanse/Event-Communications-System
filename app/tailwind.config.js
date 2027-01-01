/** @type {import('tailwindcss').Config} */
const pair = (name) => ({ DEFAULT: `hsl(var(--${name}))`, foreground: `hsl(var(--${name}-foreground))` });

module.exports = {
  darkMode: ["class"],
  content: ["./index.html", "./src/**/*.{js,jsx}"],
  theme: {
    extend: {
      borderRadius: { lg: "var(--radius)", md: "calc(var(--radius) - 2px)", sm: "calc(var(--radius) - 4px)" },
      // for components/ui. The pages use Tailwind's own colors.
      colors: {
        background: "hsl(var(--background))", foreground: "hsl(var(--foreground))", border: "hsl(var(--border))", input: "hsl(var(--input))", ring: "hsl(var(--ring))",
        primary: pair("primary"), secondary: pair("secondary"), muted: pair("muted"), accent: pair("accent"), destructive: pair("destructive"),
      },
    },
  },
  plugins: [require("tailwindcss-animate")],
};
