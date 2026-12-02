"use client";

import { useSyncExternalStore } from "react";
import {
  applyThemePreference,
  readThemePreference,
  subscribeThemePreference,
  type ThemePreference,
} from "@/lib/theme";

const OPTIONS: { value: ThemePreference; label: string }[] = [
  { value: "system", label: "System" },
  { value: "light", label: "Light" },
  { value: "dark", label: "Dark" },
];

const SERVER_SNAPSHOT: ThemePreference = "system";

/** Lets the user switch between System, Light, and Dark Journey appearance on this device. */
export function ThemeSwitcher({ embedded = false }: { embedded?: boolean }) {
  const preference = useSyncExternalStore(subscribeThemePreference, readThemePreference, () => SERVER_SNAPSHOT);
  const wrapperClass = embedded ? "flex flex-col gap-3 border-t pt-5" : "card flex flex-col gap-4 p-6";

  return (
    <section aria-labelledby="appearance-heading" className={wrapperClass}>
      <div className="flex flex-col gap-1">
        {embedded ? (
          <span id="appearance-heading" className="font-bold">
            Appearance
          </span>
        ) : (
          <h2 id="appearance-heading" className="text-xl">
            Appearance
          </h2>
        )}
        <p className="text-sm text-muted">Choose how ShareWise looks on this device.</p>
      </div>
      <div role="radiogroup" aria-labelledby="appearance-heading" className="flex flex-wrap gap-2">
        {OPTIONS.map((option) => {
          const selected = preference === option.value;
          return (
            <button
              key={option.value}
              type="button"
              role="radio"
              aria-checked={selected}
              onClick={() => applyThemePreference(option.value)}
              className={`min-h-11 rounded-full border-2 px-5 font-bold ${
                selected ? "border-foreground bg-foreground text-background" : "bg-surface"
              }`}
            >
              {option.label}
            </button>
          );
        })}
      </div>
    </section>
  );
}
