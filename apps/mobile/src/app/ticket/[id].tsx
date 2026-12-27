import { useState } from "react";
import { Alert, KeyboardAvoidingView, Platform, StyleSheet, TextInput, View } from "react-native";
import { useLocalSearchParams } from "expo-router";
import { useHeaderHeight } from "expo-router/react-navigation";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useAction, useMutation, useQuery } from "convex/react";
import { api } from "@backend/api";
import type { Id } from "@backend/dataModel";
import { Button, Loading, Screen, Status, Txt } from "@/components/ui";
import { errorMessage, formatDateTime } from "@/lib/format";
import { colors, fonts } from "@/lib/theme";
import { t } from "@/lib/i18n";

export default function TicketScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const ticketId = id as Id<"tickets">;
  const ticket = useQuery(api.tickets.queries.getById, { ticketId });
  const messages = useQuery(api.ticket_messages.queries.getForTicket, { ticketId });
  const send = useAction(api.ticket_messages.actions.sendWithNotification);
  const close = useMutation(api.tickets.mutations.close);
  const reopen = useMutation(api.tickets.mutations.reopen);
  const headerHeight = useHeaderHeight();
  const insets = useSafeAreaInsets();
  const [body, setBody] = useState("");
  const [busy, setBusy] = useState<"send" | "status" | null>(null);

  if (ticket === undefined || messages === undefined) return <Loading />;

  const run = async (kind: "send" | "status", action: () => Promise<unknown>) => {
    setBusy(kind);
    try {
      await action();
    } catch (error) {
      Alert.alert(t("Das hat nicht geklappt", "That didn't work"), errorMessage(error, t("Bitte versuch es nochmal.", "Please try again.")));
    } finally {
      setBusy(null);
    }
  };

  const isOpen = ticket.status === "open";
  return (
    <KeyboardAvoidingView
      style={{ flex: 1, backgroundColor: colors.background }}
      behavior={Platform.OS === "ios" ? "padding" : "height"}
      keyboardVerticalOffset={headerHeight}
    >
      <Screen>
        <View style={{ gap: 6 }}>
          <Txt variant="title" selectable>{ticket.title}</Txt>
          <Txt variant="small" color={colors.muted}>
            #{ticket.ticketNumber} · {ticket.appName}{ticket.email ? ` · ${ticket.email}` : ""}
          </Txt>
          <Status
            label={!isOpen ? t("Erledigt", "Closed") : ticket.waitingOn === "support" ? t("Wartet auf uns", "Waiting for us") : t("Wartet auf Nutzer", "Waiting for user")}
            color={!isOpen ? colors.green : ticket.waitingOn === "support" ? colors.accent : colors.yellow}
          />
        </View>

        <Message author={t("Nutzer", "User")} date={ticket.createdAt} body={ticket.description} attachments={ticket.assets?.length} />
        {messages.map((message) => (
          <Message
            key={message._id}
            author={message.externalAuthorId ? t("Nutzer", "User") : message.authorName}
            date={message.createdAt}
            body={message.body}
            attachments={message.assets?.length}
            own={!message.externalAuthorId}
          />
        ))}

        <Button
          kind="secondary"
          title={isOpen ? t("Ticket schließen", "Close ticket") : t("Ticket wieder öffnen", "Reopen ticket")}
          loading={busy === "status"}
          disabled={busy !== null}
          onPress={() => void run("status", () => (isOpen ? close({ ticketId }) : reopen({ ticketId })))}
        />
      </Screen>

      {isOpen && (
        <View style={[styles.composer, { paddingBottom: insets.bottom + 12 }]}>
          <TextInput
            value={body}
            onChangeText={setBody}
            placeholder={ticket.email ? t("Antwort schreiben, geht auch per E-Mail raus", "Write a reply, also sent by email") : t("Antwort schreiben", "Write a reply")}
            placeholderTextColor={colors.muted}
            multiline
            style={styles.input}
            accessibilityLabel={t("Antwort", "Reply")}
          />
          <Button
            title={t("Senden", "Send")}
            loading={busy === "send"}
            disabled={!body.trim() || busy !== null}
            onPress={() =>
              void run("send", async () => {
                await send({ ticketId, body: body.trim() });
                setBody("");
              })
            }
          />
        </View>
      )}
    </KeyboardAvoidingView>
  );
}

function Message({
  author,
  date,
  body,
  attachments = 0,
  own = false,
}: {
  author: string;
  date: number;
  body: string;
  attachments?: number;
  own?: boolean;
}) {
  return (
    <View style={[styles.message, own ? styles.own : styles.theirs]}>
      <Txt variant="small" color={colors.muted}>{author} · {formatDateTime(date)}</Txt>
      <Txt selectable>{body}</Txt>
      {attachments > 0 && (
        <Txt variant="small" color={colors.accent}>
          {attachments === 1
            ? t("1 Anhang, im Web ansehen", "1 attachment, view on the web")
            : t(`${attachments} Anhänge, im Web ansehen`, `${attachments} attachments, view on the web`)}
        </Txt>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  message: { borderRadius: 18, borderCurve: "continuous", padding: 14, gap: 6, maxWidth: "90%" },
  theirs: { backgroundColor: colors.surface, alignSelf: "flex-start" },
  own: { backgroundColor: colors.hero, alignSelf: "flex-end" },
  composer: { padding: 12, gap: 10, borderTopWidth: 1, borderTopColor: colors.border, backgroundColor: colors.surface },
  input: {
    minHeight: 48,
    maxHeight: 140,
    borderRadius: 14,
    paddingHorizontal: 14,
    paddingVertical: 12,
    backgroundColor: colors.background,
    color: colors.text,
    fontFamily: fonts.regular,
    fontSize: 16,
  },
});
