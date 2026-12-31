import { Card, SectionTitle } from "@basis-app/ui";
import { useHousehold } from "./household.tsx";

export function ImportActual() {
  const { t } = useHousehold();
  return (
    <Card label={t("book.import.actual")}>
      <SectionTitle>{t("book.import.actual")}</SectionTitle>
      <p className="app-quiet">{t("book.import.soon")}</p>
    </Card>
  );
}
