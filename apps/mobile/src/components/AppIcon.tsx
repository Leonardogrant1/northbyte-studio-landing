import { Image, StyleSheet, View } from "react-native";
import Ionicons from "@expo/vector-icons/Ionicons";
import { Txt } from "./ui";
import { colors } from "@/lib/theme";

/** Logo einer App, sonst ihr Anfangsbuchstabe. `all` steht für „Alle Apps“. */
export function AppIcon({ name, logoUrl, all = false }: { name: string; logoUrl?: string | null; all?: boolean }) {
  if (logoUrl) return <Image source={{ uri: logoUrl }} style={styles.icon} alt="" />;
  return (
    <View style={[styles.icon, styles.fallback]}>
      {all ? (
        <Ionicons name="apps" size={18} color={colors.accent} />
      ) : (
        <Txt variant="label" color={colors.accent}>{name.charAt(0).toUpperCase()}</Txt>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  icon: { width: 36, height: 36, borderRadius: 9, borderCurve: "continuous", backgroundColor: colors.surface2 },
  fallback: { alignItems: "center", justifyContent: "center" },
});
