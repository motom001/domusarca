/** Bringing in what is already somewhere else: files of the bank, or a whole book from Actual. */
import { ColumnHead } from "@basis-app/ui";
import { Titled } from "./fields.tsx";
import { useHousehold } from "./household.tsx";
import { ImportActual } from "./ImportActual.tsx";
import { ImportFiles } from "./ImportFiles.tsx";

export function ImportPage() {
  const { t } = useHousehold();
  return (
    <div className="book-page">
      <ColumnHead
        title={<Titled help="import">{t("book.view.import")}</Titled>}
        lead={t("book.import.lead")}
      />
      <ImportFiles />
      <ImportActual />
    </div>
  );
}
