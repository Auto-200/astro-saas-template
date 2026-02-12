export const legal = {
  terms: "Terms",
  privacy: "Privacy",
  termsTitle: "Terms of Service",
  privacyTitle: "Privacy Policy",
  footerCopyright: "© {year} {siteName}. All rights reserved.",
  termsDescription: "Terms of service for this site",
  privacyDescription: "Privacy policy for this site",
  termsIntro: "This is a template Terms of Service page. Replace this content with your real terms before going live.",
  privacyIntro: "This is a template Privacy Policy page. Replace this content with your real policy before going live.",
  termsSections: [
    {
      title: "1. Use of the Service",
      body: "You agree to use the service responsibly and comply with applicable laws.",
    },
    {
      title: "2. Accounts",
      body: "You are responsible for maintaining the security of your account.",
    },
    {
      title: "3. Payments",
      body: "If you enable billing, payments and refunds are subject to your billing policy.",
    },
    {
      title: "4. Changes",
      body: "We may update these terms from time to time.",
    },
    {
      title: "5. Contact",
      body: "For questions about these terms, contact the site owner.",
    },
  ],
  privacySections: [
    {
      title: "1. What we collect",
      body: "We may collect account information such as email and profile details.",
    },
    {
      title: "2. How we use data",
      body: "We use data to provide and improve the service (authentication, billing, support).",
    },
    {
      title: "3. Cookies",
      body: "We use cookies for session authentication.",
    },
    {
      title: "4. Data retention",
      body: "We retain data as needed to operate the service and comply with legal obligations.",
    },
    {
      title: "5. Contact",
      body: "For privacy questions, contact the site owner.",
    },
  ],
} as const;
