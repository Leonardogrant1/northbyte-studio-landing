import { useLocalSearchParams } from "expo-router";
import { PaymentDetail } from "@/components/PaymentDetail";

export default function PaymentScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return <PaymentDetail key={id} id={id} />;
}
