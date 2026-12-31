import { Card, SectionTitle } from "@basis-app/ui";
import { useHousehold } from "./household.tsx";

export function ImportFiles() {
  const { t } = useHousehold();
  return (
    <Card label={t("book.import.files")}>
      <SectionTitle>{t("book.import.files")}</SectionTitle>
      <p className="app-quiet">{t("book.import.soon")}</p>
    </Card>
  );
}
