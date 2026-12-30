import { useTranslation } from "react-i18next";
import { SectionIntro } from "@/components/site/SectionIntro";
import { pad2 } from "@/lib/copy";

const OPTIONS = [1, 2, 3, 4] as const;

/** What can follow the audit: the four answers an audit ends in. */
export function Next() {
  const { t } = useTranslation();
  return (
    <section id="next" className="border-t border-line">
      <div className="site-container flex flex-col gap-12 py-28">
        <SectionIntro eyebrow={t("home.next.eyebrow")} title={t("home.next.title")} lead={t("home.next.subtitle")} />
        <ol className="grid gap-5 md:grid-cols-2">
          {OPTIONS.map((n) => (
            <li key={n} className="flex flex-col gap-4 rounded-2xl border border-line bg-white p-6 sm:p-7">
              <span className="font-mono text-[13px] text-brand-text">{pad2(n)}</span>
              <h3 className="text-[22px] font-medium leading-tight tracking-[-.02em]">{t(`home.next.option${n}Title`)}</h3>
              <p className="text-pretty text-base leading-[1.55] text-ink-body">{t(`home.next.option${n}Desc`)}</p>
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}
