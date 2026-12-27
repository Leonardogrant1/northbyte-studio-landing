import { useLocalSearchParams } from "expo-router";
import { useMutation, useQuery } from "convex/react";
import { api } from "@backend/api";
import type { Id } from "@backend/dataModel";
import { ReportDetail } from "@/components/ReportDetail";
import { BUG_STATUSES } from "@/lib/statuses";
import { t } from "@/lib/i18n";

export default function BugScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const bugId = id as Id<"bugs">;
  const item = useQuery(api.bugs.queries.getById, { bugId });
  const update = useMutation(api.bugs.mutations.update);
  return (
    <ReportDetail
      item={item}
      statuses={BUG_STATUSES}
      finalStatusHint={t("Alle, die diesen Eintrag abonniert haben, bekommen eine E-Mail.", "Everyone subscribed to this item will get an email.")}
      onChangeStatus={(status) => update({ bugId, status })}
    />
  );
}
