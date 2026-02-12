import React from "react";
import { Route, Router, Switch } from "wouter";
import { UsersListPage, UserDetailPage } from "./UsersPages";
import { I18nProvider } from "../i18n/I18nProvider";
import { t as translate, type Locale } from "@pkg/shared";
import { Page } from "./adminShared";
import { Sidebar } from "./layout/Sidebar";
import { Topbar } from "./layout/Topbar";
import { AdminOverviewPage } from "./pages/AdminOverviewPage";
import { SeoPage } from "./pages/SeoPage";
import { EmailTemplatesPage } from "./pages/EmailTemplatesPage";
import { BlogListPage } from "./pages/blog/BlogListPage";
import { BlogCreatePage } from "./pages/blog/BlogCreatePage";
import { BlogEditPage } from "./pages/blog/BlogEditPage";

type Props = {
  locale: Locale;
  initialPath: string;
  initialSearch: string;
};

export default function AdminApp(props: Props) {
  const isServer = typeof window === "undefined";
  return (
    <I18nProvider locale={props.locale}>
      <Router
        base="/admin"
        ssrPath={isServer ? props.initialPath : undefined}
        ssrSearch={isServer ? props.initialSearch : undefined}
      >
        <div className="min-h-svh bg-background text-foreground">
          <div className="flex min-h-svh">
            <Sidebar />
            <div className="flex min-w-0 flex-1 flex-col">
              <Topbar />
              <div className="min-h-0 flex-1 overflow-auto">
                <Switch>
                  <Route path="/">
                    <AdminOverviewPage />
                  </Route>
                  <Route path="/blog">
                    <BlogListPage />
                  </Route>
                  <Route path="/blog/create">
                    <BlogCreatePage />
                  </Route>
                  <Route path="/blog/:blogId/edit">{(params) => <BlogEditPage blogId={params.blogId} />}</Route>
                  <Route path="/users">
                    <UsersListPage />
                  </Route>
                  <Route path="/users/:userId">{(params) => <UserDetailPage userId={params.userId} />}</Route>
                  <Route path="/seo">
                    <SeoPage />
                  </Route>
                  <Route path="/email">
                    <EmailTemplatesPage />
                  </Route>
                  <Route>
                    <Page title={translate(props.locale, "common.notFound")}>
                      <div className="text-sm text-muted-foreground">{translate(props.locale, "admin.notFoundHint")}</div>
                    </Page>
                  </Route>
                </Switch>
              </div>
            </div>
          </div>
        </div>
      </Router>
    </I18nProvider>
  );
}
