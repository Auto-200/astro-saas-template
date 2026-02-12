import React, { useEffect, useState } from "react";
import { locales } from "@pkg/shared";
import { useT } from "../../i18n/I18nProvider";
import {
  BUTTON_OUTLINE_CLASS,
  BUTTON_PRIMARY_CLASS,
  CARD_CLASS,
  ERROR_BOX_CLASS,
  INPUT_CLASS,
  Page,
  SELECT_CLASS,
  STATUS_BOX_CLASS,
  TEXTAREA_CLASS,
  classNames,
  linesToList,
  listToLines,
  useApiJson,
} from "../adminShared";

type SeoConfig = {
  siteName: string | null;
  siteDescription: string | null;
  siteUrl: string | null;
  defaultLanguage: string | null;

  organizationType: "Organization" | "Person" | null;
  organizationName: string | null;
  organizationLogo: string | null;
  organizationDescription: string | null;

  contactEmail: string | null;
  socialLinks:
    | {
        twitter?: string;
        facebook?: string;
        linkedin?: string;
        github?: string;
        youtube?: string;
      }
    | null;

  robotsAllowPaths: string[];
  robotsDisallowPaths: string[];
  robotsCustomRules: string | null;

  sitemapIncludePaths: string[];
  sitemapExcludePaths: string[];
  sitemapChangeFreq: string | null;
  sitemapPriority: number | null;

  googleAnalyticsId: string | null;
  googleSiteVerification: string | null;
  bingSiteVerification: string | null;
  defaultOgImage: string | null;
  defaultTwitterCard: string | null;
  defaultKeywords: string | null;

  enableStructuredData: boolean;
  enableBreadcrumbs: boolean;
  enableAuthorSchema: boolean;
};

export function SeoPage() {
  const t = useT();
  const apiJson = useApiJson();
  const [seo, setSeo] = useState<SeoConfig | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState<string | null>(null);

  const [form, setForm] = useState({
    siteName: "",
    siteDescription: "",
    siteUrl: "",
    defaultLanguage: "en",
    organizationType: "Organization",
    organizationName: "",
    organizationLogo: "",
    organizationDescription: "",
    contactEmail: "",
    socialTwitter: "",
    socialFacebook: "",
    socialLinkedin: "",
    socialGithub: "",
    socialYoutube: "",
    robotsAllowPaths: "/",
    robotsDisallowPaths: ["/admin/", "/dashboard/", "/api/"].join("\n"),
    robotsCustomRules: "",
    sitemapIncludePaths: "/",
    sitemapExcludePaths: "",
    sitemapChangeFreq: "weekly",
    sitemapPriority: "0.5",
    googleAnalyticsId: "",
    googleSiteVerification: "",
    bingSiteVerification: "",
    defaultOgImage: "",
    defaultTwitterCard: "summary_large_image",
    defaultKeywords: "",
    enableStructuredData: true,
    enableBreadcrumbs: true,
    enableAuthorSchema: true,
  });

  const hydrateForm = (value: SeoConfig) => {
    setForm({
      siteName: value.siteName ?? "",
      siteDescription: value.siteDescription ?? "",
      siteUrl: value.siteUrl ?? "",
      defaultLanguage: value.defaultLanguage ?? "en",
      organizationType: value.organizationType ?? "Organization",
      organizationName: value.organizationName ?? "",
      organizationLogo: value.organizationLogo ?? "",
      organizationDescription: value.organizationDescription ?? "",
      contactEmail: value.contactEmail ?? "",
      socialTwitter: value.socialLinks?.twitter ?? "",
      socialFacebook: value.socialLinks?.facebook ?? "",
      socialLinkedin: value.socialLinks?.linkedin ?? "",
      socialGithub: value.socialLinks?.github ?? "",
      socialYoutube: value.socialLinks?.youtube ?? "",
      robotsAllowPaths: listToLines(value.robotsAllowPaths),
      robotsDisallowPaths: listToLines(value.robotsDisallowPaths),
      robotsCustomRules: value.robotsCustomRules ?? "",
      sitemapIncludePaths: listToLines(value.sitemapIncludePaths),
      sitemapExcludePaths: listToLines(value.sitemapExcludePaths),
      sitemapChangeFreq: value.sitemapChangeFreq ?? "weekly",
      sitemapPriority: String(value.sitemapPriority ?? 0.5),
      googleAnalyticsId: value.googleAnalyticsId ?? "",
      googleSiteVerification: value.googleSiteVerification ?? "",
      bingSiteVerification: value.bingSiteVerification ?? "",
      defaultOgImage: value.defaultOgImage ?? "",
      defaultTwitterCard: value.defaultTwitterCard ?? "summary_large_image",
      defaultKeywords: value.defaultKeywords ?? "",
      enableStructuredData: value.enableStructuredData,
      enableBreadcrumbs: value.enableBreadcrumbs,
      enableAuthorSchema: value.enableAuthorSchema,
    });
  };

  const refresh = async () => {
    setIsLoading(true);
    setError(null);
    try {
      const data = await apiJson<{ seo: SeoConfig | null }>("/api/admin/seo");
      setSeo(data.seo ?? null);
      if (data.seo) hydrateForm(data.seo);
    } catch (e) {
      setError(e instanceof Error ? e.message : t("admin.seo.loadFailed"));
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    refresh();
  }, []);

  const init = async () => {
    setStatus(t("admin.seo.initializing"));
    setError(null);
    try {
      const data = await apiJson<{ seo: SeoConfig | null }>("/api/admin/seo/init", { method: "POST" });
      setSeo(data.seo ?? null);
      if (data.seo) hydrateForm(data.seo);
      setStatus(t("admin.seo.initialized"));
    } catch (e) {
      setError(e instanceof Error ? e.message : t("admin.seo.failed"));
      setStatus(null);
    }
  };

  const save = async () => {
    setStatus(t("common.saving"));
    setError(null);
    try {
      const socialLinks = {
        twitter: form.socialTwitter.trim() || undefined,
        facebook: form.socialFacebook.trim() || undefined,
        linkedin: form.socialLinkedin.trim() || undefined,
        github: form.socialGithub.trim() || undefined,
        youtube: form.socialYoutube.trim() || undefined,
      };
      const cleanedSocialLinks = Object.values(socialLinks).some(Boolean) ? socialLinks : null;

      const payload = {
        siteName: form.siteName || null,
        siteDescription: form.siteDescription || null,
        siteUrl: form.siteUrl || null,
        defaultLanguage: form.defaultLanguage || null,
        organizationType: form.organizationType || null,
        organizationName: form.organizationName || null,
        organizationLogo: form.organizationLogo || null,
        organizationDescription: form.organizationDescription || null,
        contactEmail: form.contactEmail || null,
        socialLinks: cleanedSocialLinks,
        robotsAllowPaths: linesToList(form.robotsAllowPaths),
        robotsDisallowPaths: linesToList(form.robotsDisallowPaths),
        robotsCustomRules: form.robotsCustomRules || null,
        sitemapIncludePaths: linesToList(form.sitemapIncludePaths),
        sitemapExcludePaths: linesToList(form.sitemapExcludePaths),
        sitemapChangeFreq: form.sitemapChangeFreq || null,
        sitemapPriority: Number.isFinite(Number(form.sitemapPriority)) ? Number(form.sitemapPriority) : null,
        googleAnalyticsId: form.googleAnalyticsId || null,
        googleSiteVerification: form.googleSiteVerification || null,
        bingSiteVerification: form.bingSiteVerification || null,
        defaultOgImage: form.defaultOgImage || null,
        defaultTwitterCard: form.defaultTwitterCard || null,
        defaultKeywords: form.defaultKeywords || null,
        enableStructuredData: !!form.enableStructuredData,
        enableBreadcrumbs: !!form.enableBreadcrumbs,
        enableAuthorSchema: !!form.enableAuthorSchema,
      };
      const res = await apiJson<{ seo: SeoConfig | null }>("/api/admin/seo", {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(payload),
      });
      setSeo(res.seo ?? null);
      if (res.seo) hydrateForm(res.seo);
      setStatus(t("common.saved"));
    } catch (e) {
      setError(e instanceof Error ? e.message : t("admin.seo.failed"));
      setStatus(null);
    }
  };

  return (
    <Page title={t("admin.sidebar.seo")}>
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="text-sm text-muted-foreground">{t("admin.seo.description")}</div>
        <div className="flex flex-wrap items-center gap-2">
          <button className={BUTTON_OUTLINE_CLASS} onClick={() => refresh()}>
            {t("common.refresh")}
          </button>
          {seo ? (
            <button className={BUTTON_PRIMARY_CLASS} onClick={() => save()}>
              {t("common.save")}
            </button>
          ) : (
            <button className={BUTTON_PRIMARY_CLASS} onClick={() => init()}>
              {t("admin.seo.initialize")}
            </button>
          )}
        </div>
      </div>

      {status ? <div className={classNames("mt-4", STATUS_BOX_CLASS)}>{status}</div> : null}
      {error ? <div className={classNames("mt-4", ERROR_BOX_CLASS)}>{error}</div> : null}

      {isLoading ? (
        <div className="mt-6 text-sm text-muted-foreground">{t("common.loading")}</div>
      ) : !seo ? (
        <div className={classNames("mt-6", STATUS_BOX_CLASS)}>{t("admin.seo.notInitialized")}</div>
      ) : (
        <div className="mt-6 grid gap-6">
          <div className={CARD_CLASS}>
            <div className="text-sm font-semibold">{t("admin.seo.sections.site")}</div>
            <div className="mt-4 grid gap-4 sm:grid-cols-2">
              <div className="grid gap-2">
                <label className="text-sm font-medium">{t("admin.seo.fields.siteName")}</label>
                <input className={INPUT_CLASS} value={form.siteName} onChange={(e) => setForm((s) => ({ ...s, siteName: e.target.value }))} />
              </div>
              <div className="grid gap-2">
                <label className="text-sm font-medium">{t("admin.seo.fields.siteUrl")}</label>
                <input
                  className={INPUT_CLASS}
                  value={form.siteUrl}
                  onChange={(e) => setForm((s) => ({ ...s, siteUrl: e.target.value }))}
                  placeholder={t("admin.seo.placeholders.siteUrl")}
                />
              </div>
              <div className="sm:col-span-2 grid gap-2">
                <label className="text-sm font-medium">{t("admin.seo.fields.siteDescription")}</label>
                <textarea
                  className={classNames(TEXTAREA_CLASS, "min-h-20")}
                  value={form.siteDescription}
                  onChange={(e) => setForm((s) => ({ ...s, siteDescription: e.target.value }))}
                />
              </div>
              <div className="grid gap-2">
                <label className="text-sm font-medium">{t("admin.seo.fields.defaultLanguage")}</label>
                <select
                  className={SELECT_CLASS}
                  value={form.defaultLanguage}
                  onChange={(e) => setForm((s) => ({ ...s, defaultLanguage: e.target.value }))}
                >
                  {locales.map((l) => (
                    <option key={l} value={l}>
                      {l}
                    </option>
                  ))}
                </select>
              </div>
              <div className="grid gap-2">
                <label className="text-sm font-medium">{t("admin.seo.fields.defaultKeywords")}</label>
                <input
                  className={INPUT_CLASS}
                  value={form.defaultKeywords}
                  onChange={(e) => setForm((s) => ({ ...s, defaultKeywords: e.target.value }))}
                  placeholder={t("admin.seo.placeholders.defaultKeywords")}
                />
              </div>
            </div>
          </div>

          <div className={CARD_CLASS}>
            <div className="text-sm font-semibold">{t("admin.seo.sections.organization")}</div>
            <div className="mt-4 grid gap-4 sm:grid-cols-2">
              <div className="grid gap-2">
                <label className="text-sm font-medium">{t("admin.seo.fields.organizationType")}</label>
                <select
                  className={SELECT_CLASS}
                  value={form.organizationType}
                  onChange={(e) => setForm((s) => ({ ...s, organizationType: e.target.value }))}
                >
                  <option value="Organization">{t("admin.seo.organizationType.organization")}</option>
                  <option value="Person">{t("admin.seo.organizationType.person")}</option>
                </select>
              </div>
              <div className="grid gap-2">
                <label className="text-sm font-medium">{t("admin.seo.fields.organizationName")}</label>
                <input
                  className={INPUT_CLASS}
                  value={form.organizationName}
                  onChange={(e) => setForm((s) => ({ ...s, organizationName: e.target.value }))}
                  placeholder={t("admin.seo.placeholders.organizationName")}
                />
              </div>
              <div className="grid gap-2">
                <label className="text-sm font-medium">{t("admin.seo.fields.organizationLogo")}</label>
                <input
                  className={INPUT_CLASS}
                  value={form.organizationLogo}
                  onChange={(e) => setForm((s) => ({ ...s, organizationLogo: e.target.value }))}
                  placeholder={t("admin.seo.placeholders.organizationLogo")}
                />
              </div>
              <div className="grid gap-2">
                <label className="text-sm font-medium">{t("admin.seo.fields.contactEmail")}</label>
                <input
                  className={INPUT_CLASS}
                  type="email"
                  value={form.contactEmail}
                  onChange={(e) => setForm((s) => ({ ...s, contactEmail: e.target.value }))}
                  placeholder={t("admin.seo.placeholders.contactEmail")}
                />
              </div>
              <div className="sm:col-span-2 grid gap-2">
                <label className="text-sm font-medium">{t("admin.seo.fields.organizationDescription")}</label>
                <textarea
                  className={classNames(TEXTAREA_CLASS, "min-h-20")}
                  value={form.organizationDescription}
                  onChange={(e) => setForm((s) => ({ ...s, organizationDescription: e.target.value }))}
                />
              </div>
              <div className="sm:col-span-2 grid gap-4 sm:grid-cols-2">
                <div className="grid gap-2">
                  <label className="text-sm font-medium">{t("admin.seo.fields.socialTwitter")}</label>
                  <input
                    className={INPUT_CLASS}
                    value={form.socialTwitter}
                    onChange={(e) => setForm((s) => ({ ...s, socialTwitter: e.target.value }))}
                    placeholder="https://twitter.com/..."
                  />
                </div>
                <div className="grid gap-2">
                  <label className="text-sm font-medium">{t("admin.seo.fields.socialFacebook")}</label>
                  <input
                    className={INPUT_CLASS}
                    value={form.socialFacebook}
                    onChange={(e) => setForm((s) => ({ ...s, socialFacebook: e.target.value }))}
                    placeholder="https://facebook.com/..."
                  />
                </div>
                <div className="grid gap-2">
                  <label className="text-sm font-medium">{t("admin.seo.fields.socialLinkedin")}</label>
                  <input
                    className={INPUT_CLASS}
                    value={form.socialLinkedin}
                    onChange={(e) => setForm((s) => ({ ...s, socialLinkedin: e.target.value }))}
                    placeholder="https://linkedin.com/..."
                  />
                </div>
                <div className="grid gap-2">
                  <label className="text-sm font-medium">{t("admin.seo.fields.socialGithub")}</label>
                  <input
                    className={INPUT_CLASS}
                    value={form.socialGithub}
                    onChange={(e) => setForm((s) => ({ ...s, socialGithub: e.target.value }))}
                    placeholder="https://github.com/..."
                  />
                </div>
                <div className="grid gap-2">
                  <label className="text-sm font-medium">{t("admin.seo.fields.socialYoutube")}</label>
                  <input
                    className={INPUT_CLASS}
                    value={form.socialYoutube}
                    onChange={(e) => setForm((s) => ({ ...s, socialYoutube: e.target.value }))}
                    placeholder="https://youtube.com/..."
                  />
                </div>
              </div>
            </div>
          </div>

          <div className={CARD_CLASS}>
            <div className="text-sm font-semibold">{t("admin.seo.sections.robots")}</div>
            <div className="mt-4 grid gap-4 sm:grid-cols-2">
              <div className="grid gap-2">
                <label className="text-sm font-medium">{t("admin.seo.fields.robotsDisallowPaths")}</label>
                <textarea
                  className={classNames(TEXTAREA_CLASS, "min-h-28 font-mono")}
                  value={form.robotsDisallowPaths}
                  onChange={(e) => setForm((s) => ({ ...s, robotsDisallowPaths: e.target.value }))}
                />
              </div>
              <div className="grid gap-2">
                <label className="text-sm font-medium">{t("admin.seo.fields.robotsAllowPaths")}</label>
                <textarea
                  className={classNames(TEXTAREA_CLASS, "min-h-28 font-mono")}
                  value={form.robotsAllowPaths}
                  onChange={(e) => setForm((s) => ({ ...s, robotsAllowPaths: e.target.value }))}
                />
              </div>
              <div className="sm:col-span-2 grid gap-2">
                <label className="text-sm font-medium">{t("admin.seo.fields.robotsCustomRules")}</label>
                <textarea
                  className={classNames(TEXTAREA_CLASS, "min-h-24 font-mono")}
                  value={form.robotsCustomRules}
                  onChange={(e) => setForm((s) => ({ ...s, robotsCustomRules: e.target.value }))}
                  placeholder={t("admin.seo.placeholders.robotsCustomRules")}
                />
              </div>
            </div>
          </div>

          <div className={CARD_CLASS}>
            <div className="text-sm font-semibold">{t("admin.seo.sections.sitemap")}</div>
            <div className="mt-4 grid gap-4 sm:grid-cols-2">
              <div className="grid gap-2">
                <label className="text-sm font-medium">{t("admin.seo.fields.sitemapIncludePaths")}</label>
                <textarea
                  className={classNames(TEXTAREA_CLASS, "min-h-24 font-mono")}
                  value={form.sitemapIncludePaths}
                  onChange={(e) => setForm((s) => ({ ...s, sitemapIncludePaths: e.target.value }))}
                />
              </div>
              <div className="grid gap-2">
                <label className="text-sm font-medium">{t("admin.seo.fields.sitemapExcludePaths")}</label>
                <textarea
                  className={classNames(TEXTAREA_CLASS, "min-h-24 font-mono")}
                  value={form.sitemapExcludePaths}
                  onChange={(e) => setForm((s) => ({ ...s, sitemapExcludePaths: e.target.value }))}
                />
              </div>
              <div className="grid gap-2">
                <label className="text-sm font-medium">{t("admin.seo.fields.sitemapChangeFreq")}</label>
                <select
                  className={SELECT_CLASS}
                  value={form.sitemapChangeFreq}
                  onChange={(e) => setForm((s) => ({ ...s, sitemapChangeFreq: e.target.value }))}
                >
                  <option value="always">{t("admin.seo.changeFreq.always")}</option>
                  <option value="hourly">{t("admin.seo.changeFreq.hourly")}</option>
                  <option value="daily">{t("admin.seo.changeFreq.daily")}</option>
                  <option value="weekly">{t("admin.seo.changeFreq.weekly")}</option>
                  <option value="monthly">{t("admin.seo.changeFreq.monthly")}</option>
                  <option value="yearly">{t("admin.seo.changeFreq.yearly")}</option>
                  <option value="never">{t("admin.seo.changeFreq.never")}</option>
                </select>
              </div>
              <div className="grid gap-2">
                <label className="text-sm font-medium">{t("admin.seo.fields.sitemapPriority")}</label>
                <input className={INPUT_CLASS} value={form.sitemapPriority} onChange={(e) => setForm((s) => ({ ...s, sitemapPriority: e.target.value }))} />
              </div>
            </div>
          </div>

          <div className={CARD_CLASS}>
            <div className="text-sm font-semibold">{t("admin.seo.sections.verificationDefaults")}</div>
            <div className="mt-4 grid gap-4 sm:grid-cols-2">
              <div className="grid gap-2">
                <label className="text-sm font-medium">{t("admin.seo.fields.googleSiteVerification")}</label>
                <input className={INPUT_CLASS} value={form.googleSiteVerification} onChange={(e) => setForm((s) => ({ ...s, googleSiteVerification: e.target.value }))} />
              </div>
              <div className="grid gap-2">
                <label className="text-sm font-medium">{t("admin.seo.fields.bingSiteVerification")}</label>
                <input className={INPUT_CLASS} value={form.bingSiteVerification} onChange={(e) => setForm((s) => ({ ...s, bingSiteVerification: e.target.value }))} />
              </div>
              <div className="grid gap-2">
                <label className="text-sm font-medium">{t("admin.seo.fields.googleAnalyticsId")}</label>
                <input
                  className={INPUT_CLASS}
                  value={form.googleAnalyticsId}
                  onChange={(e) => setForm((s) => ({ ...s, googleAnalyticsId: e.target.value }))}
                  placeholder={t("admin.seo.placeholders.googleAnalyticsId")}
                />
              </div>
              <div className="grid gap-2">
                <label className="text-sm font-medium">{t("admin.seo.fields.defaultOgImage")}</label>
                <input
                  className={INPUT_CLASS}
                  value={form.defaultOgImage}
                  onChange={(e) => setForm((s) => ({ ...s, defaultOgImage: e.target.value }))}
                  placeholder={t("admin.seo.placeholders.defaultOgImage")}
                />
              </div>
              <div className="grid gap-2">
                <label className="text-sm font-medium">{t("admin.seo.fields.defaultTwitterCard")}</label>
                <select
                  className={SELECT_CLASS}
                  value={form.defaultTwitterCard}
                  onChange={(e) => setForm((s) => ({ ...s, defaultTwitterCard: e.target.value }))}
                >
                  <option value="summary">{t("admin.seo.twitterCard.summary")}</option>
                  <option value="summary_large_image">{t("admin.seo.twitterCard.summaryLargeImage")}</option>
                  <option value="app">{t("admin.seo.twitterCard.app")}</option>
                  <option value="player">{t("admin.seo.twitterCard.player")}</option>
                </select>
              </div>
              <div className="grid gap-2">
                <label className="text-sm font-medium">{t("admin.seo.fields.structuredData")}</label>
                <label className="flex items-center gap-2 text-sm text-muted-foreground">
                  <input
                    type="checkbox"
                    className="h-4 w-4 rounded border border-input text-primary"
                    checked={form.enableStructuredData}
                    onChange={(e) => setForm((s) => ({ ...s, enableStructuredData: e.target.checked }))}
                  />
                  {t("admin.seo.structuredData.enableJsonLd")}
                </label>
                <label className="flex items-center gap-2 text-sm text-muted-foreground">
                  <input
                    type="checkbox"
                    className="h-4 w-4 rounded border border-input text-primary"
                    checked={form.enableBreadcrumbs}
                    onChange={(e) => setForm((s) => ({ ...s, enableBreadcrumbs: e.target.checked }))}
                  />
                  {t("admin.seo.structuredData.enableBreadcrumbs")}
                </label>
                <label className="flex items-center gap-2 text-sm text-muted-foreground">
                  <input
                    type="checkbox"
                    className="h-4 w-4 rounded border border-input text-primary"
                    checked={form.enableAuthorSchema}
                    onChange={(e) => setForm((s) => ({ ...s, enableAuthorSchema: e.target.checked }))}
                  />
                  {t("admin.seo.structuredData.enableAuthorSchema")}
                </label>
              </div>
            </div>
          </div>
        </div>
      )}
    </Page>
  );
}

