import { Inter, Instrument_Serif } from "next/font/google";
import "./marketing.css";

const inter = Inter({
  subsets: ["latin"],
  weight: ["400", "500", "600", "700", "800", "900"],
  variable: "--font-inter",
});

const instrumentSerif = Instrument_Serif({
  subsets: ["latin"],
  weight: ["400"],
  variable: "--font-instrument-serif",
});

export default function MarketingLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className={`marketing ${inter.variable} ${instrumentSerif.variable} ${inter.className}`}>
      {children}
    </div>
  );
}
