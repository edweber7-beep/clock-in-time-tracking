import { useState } from "react";
import {
  KeyboardAvoidingView,
  Platform,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { Redirect, router } from "expo-router";
import { useAuth } from "@/auth/AuthContext";
import { PrimaryButton } from "@/components/PrimaryButton";
import { getApiBaseUrl } from "@/config/env";
import { errorMessage } from "@/utils/format";

export default function LoginScreen() {
  const { token, login } = useAuth();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  if (token) {
    return <Redirect href="/(app)" />;
  }

  async function onSubmit() {
    setError(null);
    setLoading(true);
    try {
      await login(email, password);
      router.replace("/(app)");
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setLoading(false);
    }
  }

  return (
    <KeyboardAvoidingView
      style={styles.screen}
      behavior={Platform.OS === "ios" ? "padding" : undefined}
    >
      <View style={styles.card}>
        <Text style={styles.brand}>Clock In</Text>
        <Text style={styles.subtitle}>
          Sign in to punch, take lunch, and check vehicles.
        </Text>

        <Text style={styles.label}>Email</Text>
        <TextInput
          autoCapitalize="none"
          autoComplete="email"
          keyboardType="email-address"
          value={email}
          onChangeText={setEmail}
          placeholder="you@example.com"
          style={styles.input}
        />

        <Text style={styles.label}>Password</Text>
        <TextInput
          secureTextEntry
          autoComplete="password"
          value={password}
          onChangeText={setPassword}
          placeholder="Password"
          style={styles.input}
        />

        {error ? <Text style={styles.error}>{error}</Text> : null}

        <PrimaryButton
          label="Sign in"
          onPress={() => {
            void onSubmit();
          }}
          loading={loading}
          disabled={!email || !password}
          style={styles.button}
        />

        <Text style={styles.apiHint}>API: {getApiBaseUrl()}</Text>
      </View>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: "#E8F1EC",
    justifyContent: "center",
    padding: 24,
  },
  card: {
    backgroundColor: "#fff",
    borderRadius: 16,
    padding: 24,
    gap: 8,
    maxWidth: 420,
    width: "100%",
    alignSelf: "center",
  },
  brand: {
    fontSize: 32,
    fontWeight: "800",
    color: "#0B3D2E",
  },
  subtitle: {
    fontSize: 15,
    color: "#5A6B63",
    marginBottom: 12,
  },
  label: {
    fontSize: 13,
    fontWeight: "600",
    color: "#3D4F47",
    marginTop: 8,
  },
  input: {
    borderWidth: 1,
    borderColor: "#C5D4CC",
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 12,
    fontSize: 16,
    backgroundColor: "#F7FAF8",
  },
  error: {
    color: "#8A3B2C",
    marginTop: 8,
  },
  button: { marginTop: 16 },
  apiHint: {
    marginTop: 12,
    fontSize: 11,
    color: "#7A8B83",
    textAlign: "center",
  },
});
