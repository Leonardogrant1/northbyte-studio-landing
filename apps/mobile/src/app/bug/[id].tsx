import { useLocalSearchParams } from "expo-router";
import { useMutation, useQuery } from "convex/react";
import { api } from "@backend/api";
import type { Id } from "@backend/dataModel";
import { ReportDetail } from "@/components/ReportDetail";
import { BUG_STATUSES } from "@/lib/statuses";

export default function BugScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const bugId = id as Id<"bugs">;
  const item = useQuery(api.bugs.queries.getById, { bugId });
  const update = useMutation(api.bugs.mutations.update);
  return (
    <ReportDetail
      item={item}
      statuses={BUG_STATUSES}
      finalStatusHint="Alle, die diesen Eintrag abonniert haben, bekommen eine E-Mail."
      onChangeStatus={(status) => update({ bugId, status })}
    />
  );
}
