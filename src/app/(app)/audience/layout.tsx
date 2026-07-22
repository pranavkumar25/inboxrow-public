import { PageHeader } from "@/components/ui";
import { Tabs, type TabItem } from "@/components/layout/Tabs";

const TABS: TabItem[] = [
  { label: "Contacts", href: "/audience/contacts" },
  { label: "Segments", href: "/audience/segments" },
  { label: "Tags", href: "/audience/tags" },
  { label: "Import", href: "/audience/import" },
];

/**
 * One Audience section, four tabs — the sidebar carries a single entry and
 * this layout keeps the tab bar mounted across the lists and detail pages.
 */
export default function AudienceLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <div className="space-y-6">
      <PageHeader
        title="Audience"
        subtitle="The people you send to — lists, dynamic segments, and labels."
      />
      <Tabs items={TABS} />
      <div>{children}</div>
    </div>
  );
}
