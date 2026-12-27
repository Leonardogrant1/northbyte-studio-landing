import { useRouter } from "expo-router";
import { useQuery } from "convex/react";
import { api } from "@backend/api";
import { ReportList } from "@/components/ReportList";
import { BUG_STATUSES } from "@/lib/statuses";

export default function BugsScreen() {
  const router = useRouter();
  const items = useQuery(api.bugs.queries.getAllForAdmin);
  return (
    <ReportList
      title="Bugs"
      items={items}
      statuses={BUG_STATUSES}
      onOpen={(id) => router.push({ pathname: "/bug/[id]", params: { id } })}
    />
  );
}
