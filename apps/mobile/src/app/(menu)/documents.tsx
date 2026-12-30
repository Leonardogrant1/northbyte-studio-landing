import { useRouter } from "expo-router";
import { NoticeLinks } from "@/components/AffiliateNotices";
import { DocumentList } from "@/components/DocumentList";
import { EmptyBox, LoadError, LoadingArea, NoProfile } from "@/components/Notice";
import { Screen, Txt } from "@/components/ui";
import { useAffiliateData } from "@/lib/affiliateData";
import { t } from "@/lib/i18n";

export default function DocumentsScreen() {
  const router = useRouter();
  const { statements, mine, profile, dataMissing, flatOnly, retry } = useAffiliateData();

  const content = () => {
    if (statements === null) return <NoProfile />;
    if (statements instanceof Error) return <LoadError message={t("Deine Dokumente konnten nicht geladen werden.", "Your documents could not be loaded.")} onRetry={retry} />;
    // Auf alles warten, damit der Hinweis oben die Liste nicht nachträglich verschiebt
    if (statements === undefined || mine === undefined || profile === undefined) return <LoadingArea />;
    if (flatOnly) {
      return (
        <EmptyBox title={t("Keine Dokumente", "No documents")}>
          {t("Du bekommst eine Pauschale. Dafür gibt es hier keine Abrechnungen.", "You receive a flat fee. There are no statements for it here.")}
        </EmptyBox>
      );
    }
    return (
      <>
        <NoticeLinks dataMissing={dataMissing} />
        <DocumentList {...statements} onOpen={({ _id }) => router.push({ pathname: "/payout/[id]", params: { id: _id } })} />
      </>
    );
  };

  return (
    <Screen>
      <Txt variant="title">{t("Dokumente", "Documents")}</Txt>
      {content()}
    </Screen>
  );
}
