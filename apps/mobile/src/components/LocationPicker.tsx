import {
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import type { Location } from "@/api/types";

interface Props {
  locations: Location[];
  selectedId: string | null;
  onSelect: (id: string) => void;
  disabled?: boolean;
}

export function LocationPicker({
  locations,
  selectedId,
  onSelect,
  disabled,
}: Props) {
  const active = locations.filter((l) => l.isActive !== false);

  if (active.length === 0) {
    return (
      <Text style={styles.empty}>No locations available from the API.</Text>
    );
  }

  return (
    <View style={styles.wrap}>
      <Text style={styles.title}>Location</Text>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.row}
      >
        {active.map((loc) => {
          const selected = loc.id === selectedId;
          return (
            <Pressable
              key={loc.id}
              disabled={disabled}
              onPress={() => onSelect(loc.id)}
              style={[
                styles.chip,
                selected && styles.chipSelected,
                disabled && styles.chipDisabled,
              ]}
            >
              <Text
                style={[styles.chipText, selected && styles.chipTextSelected]}
              >
                {loc.name}
              </Text>
              <Text style={styles.chipMeta}>{loc.locationType}</Text>
            </Pressable>
          );
        })}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: 8 },
  title: {
    fontSize: 13,
    fontWeight: "600",
    color: "#5A6B63",
    textTransform: "uppercase",
    letterSpacing: 0.4,
  },
  row: { gap: 8, paddingVertical: 2 },
  chip: {
    borderWidth: 1,
    borderColor: "#C5D4CC",
    backgroundColor: "#fff",
    borderRadius: 10,
    paddingHorizontal: 14,
    paddingVertical: 10,
    minWidth: 120,
  },
  chipSelected: {
    borderColor: "#0B3D2E",
    backgroundColor: "#0B3D2E",
  },
  chipDisabled: { opacity: 0.5 },
  chipText: { fontSize: 15, fontWeight: "600", color: "#122018" },
  chipTextSelected: { color: "#fff" },
  chipMeta: { fontSize: 11, color: "#7A8B83", marginTop: 2 },
  empty: { color: "#8A3B2C", fontSize: 14 },
});
