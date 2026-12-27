import { AdminHome } from "@/components/AdminHome";
import { AffiliateHome } from "@/components/AffiliateHome";
import { CreatorHome } from "@/components/CreatorHome";
import { SupportHome } from "@/components/SupportHome";
import { useSession } from "@/lib/session";

export default function HomeScreen() {
  const { user } = useSession();
  switch (user.type) {
    case "admin":
      return <AdminHome />;
    case "support":
      return <SupportHome />;
    case "affiliate":
      return <AffiliateHome />;
    case "creator":
      return <CreatorHome />;
  }
}
