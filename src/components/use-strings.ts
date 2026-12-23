import { useCallback } from "react";
import { translate, useLanguage } from "@mailflare/plugin-sdk/ui";
import strings from "../strings.json";

export function useStrings() {
	const { locale } = useLanguage();
	return useCallback((key: string, values?: Record<string, string | number>) => translate(strings, locale, key, values), [locale]);
}
