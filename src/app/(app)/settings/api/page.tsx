import { KeyIcon } from "@heroicons/react/24/outline";
import { EmptyState } from "@/components/ui";

export default function ApiSettingsPage() {
  return (
    <div className="max-w-3xl space-y-6">
      <EmptyState
        icon={KeyIcon}
        title="No API keys"
        description="Programmatic API access isn't available yet. When it is, you'll create and manage keys here to integrate inboxrow with your own tools."
      />
    </div>
  );
}
