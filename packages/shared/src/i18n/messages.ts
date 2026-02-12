import { auth as enAuth } from "./locales/en/auth";
import { blog as enBlog } from "./locales/en/blog";
import { chat as enChat } from "./locales/en/chat";
import { common as enCommon } from "./locales/en/common";
import { dashboard as enDashboard } from "./locales/en/dashboard";
import { errors as enErrors } from "./locales/en/errors";
import { language as enLanguage } from "./locales/en/language";
import { legal as enLegal } from "./locales/en/legal";
import { nav as enNav } from "./locales/en/nav";
import { admin as enAdmin } from "./locales/en/admin";
import { marketing as enMarketing } from "./locales/en/marketing";

import { auth as zhAuth } from "./locales/zh/auth";
import { blog as zhBlog } from "./locales/zh/blog";
import { chat as zhChat } from "./locales/zh/chat";
import { common as zhCommon } from "./locales/zh/common";
import { dashboard as zhDashboard } from "./locales/zh/dashboard";
import { errors as zhErrors } from "./locales/zh/errors";
import { language as zhLanguage } from "./locales/zh/language";
import { legal as zhLegal } from "./locales/zh/legal";
import { nav as zhNav } from "./locales/zh/nav";
import { admin as zhAdmin } from "./locales/zh/admin";
import { marketing as zhMarketing } from "./locales/zh/marketing";

import { auth as jaAuth } from "./locales/ja/auth";
import { blog as jaBlog } from "./locales/ja/blog";
import { chat as jaChat } from "./locales/ja/chat";
import { common as jaCommon } from "./locales/ja/common";
import { dashboard as jaDashboard } from "./locales/ja/dashboard";
import { errors as jaErrors } from "./locales/ja/errors";
import { language as jaLanguage } from "./locales/ja/language";
import { legal as jaLegal } from "./locales/ja/legal";
import { nav as jaNav } from "./locales/ja/nav";
import { admin as jaAdmin } from "./locales/ja/admin";
import { marketing as jaMarketing } from "./locales/ja/marketing";

export const MESSAGES = {
  en: {
    auth: enAuth,
    blog: enBlog,
    chat: enChat,
    common: enCommon,
    dashboard: enDashboard,
    errors: enErrors,
    language: enLanguage,
    legal: enLegal,
    nav: enNav,
    admin: enAdmin,
    marketing: enMarketing,
  },
  zh: {
    auth: zhAuth,
    blog: zhBlog,
    chat: zhChat,
    common: zhCommon,
    dashboard: zhDashboard,
    errors: zhErrors,
    language: zhLanguage,
    legal: zhLegal,
    nav: zhNav,
    admin: zhAdmin,
    marketing: zhMarketing,
  },
  ja: {
    auth: jaAuth,
    blog: jaBlog,
    chat: jaChat,
    common: jaCommon,
    dashboard: jaDashboard,
    errors: jaErrors,
    language: jaLanguage,
    legal: jaLegal,
    nav: jaNav,
    admin: jaAdmin,
    marketing: jaMarketing,
  },
} as const;

export type Messages = typeof MESSAGES;
