import type { Metadata } from "next";
import "./tokens.css";
import "./globals.css";

export const metadata: Metadata = {
  metadataBase: new URL("https://app.inboxrow.com"),
  applicationName: "inboxrow",
  title: {
    default: "inboxrow — email campaigns from your own Gmail",
    template: "%s · inboxrow",
  },
  description:
    "inboxrow is an email campaign platform: send personalized mail-merge campaigns and automated follow-up sequences from your own Gmail, with open, click, and reply tracking.",
  openGraph: {
    siteName: "inboxrow",
    title: "inboxrow — email campaigns from your own Gmail",
    description:
      "Send personalized mail-merge campaigns and automated follow-up sequences from your own Gmail, with open, click, and reply tracking.",
    url: "https://app.inboxrow.com",
    type: "website",
  },
};

export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en" className="font-sans">
      <head>
        {/* One typeface — Inter, served from rsms.me (variable when supported). */}
        <link rel="preconnect" href="https://rsms.me/" />
        <link rel="stylesheet" href="https://rsms.me/inter/inter.css" />
      </head>
      <body className="min-h-dvh bg-desk font-sans text-ink antialiased">
        {children}
      </body>
    </html>
  );
}
