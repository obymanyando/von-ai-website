import { useTranslation } from "react-i18next";
import { Layout } from "@/components/Layout";
import { SEO } from "@/components/SEO";
import { Hero } from "@/components/home/Hero";
import { Problem } from "@/components/home/Problem";
import { Offer } from "@/components/home/Offer";
import { Process } from "@/components/home/Process";
import { Next } from "@/components/home/Next";
import { Fit } from "@/components/home/Fit";
import { Faq } from "@/components/home/Faq";
import { CONTACT_EMAIL, FAQ_COUNT } from "@/lib/site";

const DESCRIPTION =
  "An AI Audit that shows which job to improve first, how it goes today and whether AI is the right answer. For professional services firms with 1 to 100 people.";

export default function Home() {
  const { t } = useTranslation();

  // Structured data deliberately carries no price, priceRange or offers:
  // the price is given on the free call (home.faq.a1).
  const jsonLd = [
    {
      "@context": "https://schema.org",
      "@type": "ProfessionalService",
      name: "VonAI",
      url: "https://von-ai.com/",
      email: CONTACT_EMAIL,
      description: DESCRIPTION,
      address: { "@type": "PostalAddress", addressLocality: "Helsinki", addressCountry: "FI" },
    },
    {
      "@context": "https://schema.org",
      "@type": "FAQPage",
      mainEntity: Array.from({ length: FAQ_COUNT }, (_, i) => ({
        "@type": "Question",
        name: t(`home.faq.q${i + 1}`),
        acceptedAnswer: { "@type": "Answer", text: t(`home.faq.a${i + 1}`) },
      })),
    },
  ];

  return (
    <Layout closingCta={{ title: t("home.finalCta.title"), subtitle: t("home.finalCta.subtitle") }}>
      <SEO title="VonAI | Know where AI pays off before you spend on it" description={DESCRIPTION} canonical="/" jsonLd={jsonLd} />
      <Hero />
      <Problem />
      <Offer />
      <Process />
      <Next />
      <Fit />
      <Faq />
    </Layout>
  );
}
