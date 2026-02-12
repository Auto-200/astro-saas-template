import React, { createContext, useContext, useMemo } from "react";
import { makeT, type Locale } from "@pkg/shared";

type I18nContextValue = {
  locale: Locale;
  t: ReturnType<typeof makeT>;
};

const I18nContext = createContext<I18nContextValue | null>(null);

export function I18nProvider(props: { locale: Locale; children: React.ReactNode }) {
  const t = useMemo(() => makeT(props.locale), [props.locale]);
  const value = useMemo<I18nContextValue>(() => ({ locale: props.locale, t }), [props.locale, t]);
  return <I18nContext.Provider value={value}>{props.children}</I18nContext.Provider>;
}

export function useI18n(): I18nContextValue {
  const ctx = useContext(I18nContext);
  if (!ctx) throw new Error("useI18n must be used within I18nProvider");
  return ctx;
}

export function useT() {
  return useI18n().t;
}

export function useLocale() {
  return useI18n().locale;
}

