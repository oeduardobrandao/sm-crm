import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { updateWorkflowPost } from '@/store';
import type { PostMedia, WorkflowPost } from '@/store';
import { TikTokSettingsPanel } from '../entregas/components/TikTokSettingsPanel';
import type { TikTokReadiness } from '../entregas/tiktokComposerRules';

interface ExpressTikTokSectionProps {
  clientId: number;
  postId: number;
  tipo: WorkflowPost['tipo'];
  platform: 'tiktok' | 'both';
  caption: string;
  media: PostMedia[] | undefined;
  layout: 'default' | 'phone';
  onReadinessChange: (r: TikTokReadiness) => void;
  onSettingsChange: (settings: unknown) => void;
}

export function ExpressTikTokSection({
  clientId,
  postId,
  tipo,
  platform,
  caption,
  media,
  layout,
  onReadinessChange,
  onSettingsChange,
}: ExpressTikTokSectionProps) {
  const queryClient = useQueryClient();
  // The draft is new, so both start empty; the panel's writes are the only source after that.
  const [settings, setSettings] = useState<WorkflowPost['tiktok_settings']>(null);
  const [title, setTitle] = useState<WorkflowPost['tiktok_title']>(null);

  const handleFieldChange = (field: keyof WorkflowPost, value: unknown) => {
    if (field === 'tiktok_settings') {
      setSettings(value as WorkflowPost['tiktok_settings']);
      onSettingsChange(value);
    } else if (field === 'tiktok_title') {
      setTitle(value as WorkflowPost['tiktok_title']);
    }
    updateWorkflowPost(postId, { [field]: value }).catch((e: unknown) => {
      toast.error(e instanceof Error ? e.message : String(e));
    });
  };

  return (
    <TikTokSettingsPanel
      clientId={clientId}
      post={{
        id: postId,
        tipo,
        platform,
        ig_caption: caption,
        tiktok_caption: null,
        tiktok_settings: settings,
        tiktok_title: title,
      }}
      hideCaption
      layout={layout}
      media={media}
      onFieldChange={handleFieldChange}
      onReadinessChange={onReadinessChange}
      onThumbnailUpdated={() => {
        void queryClient.invalidateQueries({ queryKey: ['post-media', postId] });
      }}
    />
  );
}
