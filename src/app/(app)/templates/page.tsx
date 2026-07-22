import { PageHeader } from "@/components/ui";
import { requireOrg } from "@/server/auth-helpers";
import { listTemplates } from "@/server/templates";
import { templateCategories } from "@/data/templates";
import { TemplatesGallery } from "./TemplatesGallery";
import { CreateTemplateButton } from "./CreateTemplateButton";

export const dynamic = "force-dynamic";

export default async function TemplatesPage() {
  const { org } = await requireOrg();
  const templates = await listTemplates(org.id);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Templates"
        subtitle="Reusable email designs for your campaigns."
        actions={<CreateTemplateButton />}
      />
      <TemplatesGallery
        templates={templates}
        categories={[...templateCategories]}
      />
    </div>
  );
}
