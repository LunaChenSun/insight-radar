import type { Config } from "tailwindcss";

export default {
  darkMode: "class",
  content: ["./app/**/*.{ts,tsx}", "./components/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        ink: "#17233c",
        brand: {
          50: "#eef5ff",
          100: "#dce9ff",
          500: "#2878f0",
          600: "#1763d7",
          700: "#144fae"
        }
      },
      boxShadow: {
        panel: "0 1px 2px rgba(15, 35, 70, .03), 0 10px 32px rgba(15, 35, 70, .04)"
      },
      fontFamily: {
        sans: ["Inter", "PingFang SC", "Microsoft YaHei", "system-ui", "sans-serif"]
      }
    }
  },
  plugins: []
} satisfies Config;
