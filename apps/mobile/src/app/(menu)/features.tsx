import { useRouter } from "expo-router";
import { useQuery } from "convex/react";
import { api } from "@backend/api";
import { ReportList } from "@/components/ReportList";
import { FEATURE_STATUSES } from "@/lib/statuses";

export default function FeaturesScreen() {
  const router = useRouter();
  const items = useQuery(api.features.queries.getAllForAdmin);
  return (
    <ReportList
      title="Features"
      items={items}
      statuses={FEATURE_STATUSES}
      onOpen={(id) => router.push({ pathname: "/feature/[id]", params: { id } })}
    />
  );
}
