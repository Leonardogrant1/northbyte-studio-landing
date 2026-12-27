import { useState, type ReactNode } from "react";
import { View } from "react-native";
import { useQuery } from "convex/react";
import { api } from "@backend/api";
import { AppIcon } from "./AppIcon";
import { Chevron, OpenItems } from "./OpenItems";
import { ProjectMetrics } from "./ProjectMetrics";
import { useDayRange } from "./RangePicker";
import { Button, Card, Empty, Row, Screen, Stat, Txt } from "./ui";
import { formatDay, formatUsd } from "@/lib/format";
import { useSession } from "@/lib/session";
import { colors, fonts } from "@/lib/theme";
import { useWebApi, type Expenses, type Overview } from "@/lib/webApi";

const VISIBLE_EXPENSES = 5;

/** Wie die Analytics-Seite im Admin-Panel: alle Apps zusammen oder die oben gewählte. */
export function AdminHome() {
  const { appId } = useSession();
  const { query, picker } = useDayRange();
  const apps = useQuery(api.apps.queries.getAccessibleApps);
  if (appId === null) return <AllProjects query={query} picker={picker} />;
  const app = apps?.find((a) => a._id === appId);
  return (
    <ProjectMetrics
      key={appId}
      app={{ id: appId, name: app?.name ?? "App", logoUrl: app?.logoUrl }}
      query={query}
      picker={picker}
    />
  );
}

function AllProjects({ query, picker }: { query: string; picker: ReactNode }) {
  const { setAppId } = useSession();
  const accessibleApps = useQuery(api.apps.queries.getAccessibleApps);
  const overview = useWebApi<Overview>(`/api/analytics/overview?${query}`);
  const expenses = useWebApi<Expenses>(`/api/analytics/expenses?${query}`);
  const [showAll, setShowAll] = useState(false);

  const refresh = () => {
    overview.refresh();
    expenses.refresh();
  };
  const apps = [...(overview.data?.apps ?? [])].sort((a, b) => (b.revenue ?? -1) - (a.revenue ?? -1));
  const missing = apps.filter((app) => app.revenue === null || app.proceeds === null);
  const profit = overview.data && expenses.data ? overview.data.totalProceeds - expenses.data.total : undefined;
  const sortedExpenses = [...(expenses.data?.expenses ?? [])].sort((a, b) => b.date.localeCompare(a.date));
  const visibleExpenses = showAll ? sortedExpenses : sortedExpenses.slice(0, VISIBLE_EXPENSES);
  const money = (value: number | undefined) => (value === undefined ? "–" : formatUsd(value));

  return (
    <Screen refreshing={overview.refreshing || expenses.refreshing} onRefresh={refresh}>
      <Txt variant="title">Übersicht</Txt>
      {picker}

      {(overview.error || expenses.error) && (
        <Card style={{ padding: 16, gap: 12 }}>
          <Txt>Die Zahlen konnten nicht geladen werden.</Txt>
          <Button kind="secondary" title="Nochmal versuchen" onPress={refresh} />
        </Card>
      )}

      <Card style={{ backgroundColor: colors.hero, padding: 24, gap: 4 }}>
        <Txt variant="label">Gewinn</Txt>
        <Txt variant="hero" numberOfLines={1} adjustsFontSizeToFit>{money(profit)}</Txt>
        <Txt variant="small" color={colors.secondary}>Auszahlung minus Ausgaben</Txt>
      </Card>
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 12 }}>
        <Stat label="Umsatz" value={money(overview.data?.totalRevenue)} />
        <Stat label="Auszahlung" value={money(overview.data?.totalProceeds)} />
        <Stat label="Ausgaben" value={money(expenses.data?.total)} color={colors.red} />
      </View>
      {missing.length > 0 && (
        <Txt variant="small" color={colors.yellow}>
          Unvollständig, RevenueCat hat nicht geantwortet für: {missing.map((app) => app.name).join(", ")}
        </Txt>
      )}

      {overview.data && (
        <View style={{ gap: 12 }}>
          <Txt variant="heading">Apps</Txt>
          {apps.length === 0 ? (
            <Empty>Noch keine App mit RevenueCat verbunden.</Empty>
          ) : (
            <Card>
              {apps.map((app, index) => (
                <Row
                  key={app.id}
                  last={index === apps.length - 1}
                  title={app.name}
                  subtitle={app.proceeds === null ? undefined : `${formatUsd(app.proceeds)} Auszahlung`}
                  left={<AppIcon name={app.name} logoUrl={accessibleApps?.find((a) => a._id === app.id)?.logoUrl} />}
                  onPress={() => setAppId(app.id)}
                  right={
                    <>
                      <Txt style={{ fontFamily: fonts.bold, fontVariant: ["tabular-nums"] }}>
                        {app.revenue === null ? "–" : formatUsd(app.revenue)}
                      </Txt>
                      <Chevron />
                    </>
                  }
                />
              ))}
            </Card>
          )}
        </View>
      )}

      <View style={{ gap: 12 }}>
        <Txt variant="heading">Offen</Txt>
        <OpenItems />
      </View>

      {expenses.data && (
        <View style={{ gap: 12 }}>
          <Txt variant="heading">Ausgaben</Txt>
          {sortedExpenses.length === 0 ? (
            <Empty>Keine Ausgaben in diesem Zeitraum.</Empty>
          ) : (
            <Card>
              {visibleExpenses.map((expense, index) => (
                <Row
                  key={expense._id}
                  last={index === visibleExpenses.length - 1}
                  title={expense.vendorName}
                  subtitle={`${formatDay(expense.date)} · ${expense.categoryName}\n${expense.description}`}
                  right={
                    <Txt style={{ fontFamily: fonts.bold, fontVariant: ["tabular-nums"] }}>{formatUsd(expense.amount_usd)}</Txt>
                  }
                />
              ))}
            </Card>
          )}
          {sortedExpenses.length > VISIBLE_EXPENSES && (
            <Button
              kind="secondary"
              title={showAll ? "Weniger anzeigen" : `Alle ${sortedExpenses.length} anzeigen`}
              onPress={() => setShowAll(!showAll)}
            />
          )}
        </View>
      )}
    </Screen>
  );
}
