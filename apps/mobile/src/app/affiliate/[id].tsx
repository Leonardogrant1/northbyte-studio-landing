import { useLocalSearchParams } from "expo-router";
import { AffiliateDetail } from "@/components/AffiliateDetail";
import { isRange } from "@/components/RangePicker";

export default function AffiliateScreen() {
  const { id, range } = useLocalSearchParams<{ id: string; range?: string }>();
  return <AffiliateDetail id={id} initialRange={isRange(range) ? range : undefined} />;
}
