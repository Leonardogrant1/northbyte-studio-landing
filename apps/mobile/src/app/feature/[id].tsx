import { useLocalSearchParams } from "expo-router";
import { useMutation, useQuery } from "convex/react";
import { api } from "@backend/api";
import type { Id } from "@backend/dataModel";
import { ReportDetail } from "@/components/ReportDetail";
import { FEATURE_STATUSES } from "@/lib/statuses";

export default function FeatureScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const featureId = id as Id<"features">;
  const item = useQuery(api.features.queries.getById, { featureId });
  const update = useMutation(api.features.mutations.update);
  return (
    <ReportDetail
      item={item}
      statuses={FEATURE_STATUSES}
      finalStatusHint="Alle, die diesen Eintrag abonniert haben, bekommen eine E-Mail."
      onChangeStatus={(status) => update({ featureId, status })}
    />
  );
}
