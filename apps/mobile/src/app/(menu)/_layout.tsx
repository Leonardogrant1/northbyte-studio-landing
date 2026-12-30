import { Drawer } from "expo-router/drawer";
import { AppPicker } from "@/components/AppPicker";
import { Menu } from "@/components/Menu";
import { useSession } from "@/lib/session";
import { colors } from "@/lib/theme";

// Seiten, deren Inhalt sich nach App filtern lässt
const withAppPicker = { headerRight: () => <AppPicker /> };

export default function MenuLayout() {
  const { user } = useSession();
  const isAdmin = user.type === "admin";
  return (
    <Drawer
      drawerContent={({ navigation }) => <Menu onClose={() => navigation.closeDrawer()} />}
      screenOptions={{
        // Die Bildschirme haben eine eigene große Überschrift
        headerTitle: "",
        headerStyle: { backgroundColor: colors.background },
        headerShadowVisible: false,
        headerTintColor: colors.accent,
        drawerStyle: { backgroundColor: colors.surface, width: 300 },
        overlayColor: "rgba(0, 8, 24, 0.6)",
        swipeEdgeWidth: 60,
        sceneStyle: { backgroundColor: colors.background },
      }}
    >
      <Drawer.Screen name="index" options={isAdmin || user.type === "support" ? withAppPicker : {}} />
      <Drawer.Protected guard={isAdmin || user.type === "support"}>
        <Drawer.Screen name="tickets" options={withAppPicker} />
      </Drawer.Protected>
      <Drawer.Protected guard={user.type === "affiliate"}>
        <Drawer.Screen name="documents" />
      </Drawer.Protected>
      <Drawer.Protected guard={isAdmin}>
        <Drawer.Screen name="affiliates" options={withAppPicker} />
        <Drawer.Screen name="payments" />
        <Drawer.Screen name="bugs" options={withAppPicker} />
        <Drawer.Screen name="features" options={withAppPicker} />
      </Drawer.Protected>
      <Drawer.Screen name="settings" />
    </Drawer>
  );
}
