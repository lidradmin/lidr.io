import { pageMetadata } from "../lib/seo/data";
import styles from "./page.module.css";
import { Hero } from "../components/home/Hero";
import { QrCta } from "../components/home/QrCta";
import { FeatureCarousel } from "../components/FeatureCarousel/FeatureCarousel";
import { BuiltForConfidence } from "../components/home/BuiltForConfidence";
import { PricingCards } from "../components/PricingCards/PricingCards";
import { Testimonials } from "../components/Testimonials/Testimonials";
import { DownloadCta } from "../components/DownloadCta/DownloadCta";
import { RevealManager } from "../components/Reveal/RevealManager";

export const metadata = pageMetadata("home");

export default function Home() {
  return (
    <div className={styles.page}>
      <RevealManager />
      <Hero />
      <QrCta />
      {/* Live: Elementor container .elementor-element-5db0e7d wrapping every
          section below the QR CTA band (flex column, 20px gap, 10px padding). */}
      <div className={styles.sections}>
        <FeatureCarousel />
        <BuiltForConfidence />
        <PricingCards />
        <Testimonials />
        <DownloadCta />
      </div>
    </div>
  );
}
