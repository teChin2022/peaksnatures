import { useTranslations } from "next-intl";
import { PILL_BUTTON } from "@/components/dashboard/edit-panel";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

/** Opens an email to the team, with what the button says as its subject. */
export function MailTeam({ label, className }: { label: string; className?: string }) {
  const email = useTranslations("home")("contactEmailValue");
  return (
    <Button asChild variant="outline" className={cn(PILL_BUTTON, className)}>
      <a href={`mailto:${email}?subject=${encodeURIComponent(label)}`}>{label}</a>
    </Button>
  );
}
