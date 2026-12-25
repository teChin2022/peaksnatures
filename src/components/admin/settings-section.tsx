import { useId } from "react";
import { Card } from "@/components/ui/card";

/** One settings topic: what it is on the left from md (above on phones), its card on the right. */
export function SettingsSection({
  title,
  description,
  children,
}: {
  title: string;
  description: React.ReactNode;
  children: React.ReactNode;
}) {
  const id = useId();
  return (
    <section aria-labelledby={id} className="pt-7 md:grid md:grid-cols-[248px_minmax(0,1fr)] md:gap-8 md:pt-8">
      <div>
        <h2 id={id} className="font-serif text-xl leading-[1.3] text-earth-900">
          {title}
        </h2>
        <p className="mt-1 max-w-[60ch] text-sm leading-relaxed text-earth-600">{description}</p>
      </div>
      <Card className="relative mt-3 gap-0 self-start border-earth-100 px-4 py-2 shadow-none md:mt-0 md:px-6">{children}</Card>
    </section>
  );
}
