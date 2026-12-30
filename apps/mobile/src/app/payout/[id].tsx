import { useLocalSearchParams } from "expo-router";
import { DocumentDetail } from "@/components/DocumentDetail";

export default function PayoutScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  // Neu aufbauen, falls ein Push hier ein anderes Dokument öffnet
  return <DocumentDetail key={id} id={id} />;
}
