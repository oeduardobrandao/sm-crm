import { useRef, useState } from 'react';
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
  /** True while any write is queued or in flight; the page blocks sending meanwhile. */
  onSavingChange?: (saving: boolean) => void;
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
  onSavingChange,
}: ExpressTikTokSectionProps) {
  const queryClient = useQueryClient();
  // The draft is new, so both start empty; the panel's writes are the only source after that.
  const [settings, setSettings] = useState<WorkflowPost['tiktok_settings']>(null);
  const [title, setTitle] = useState<WorkflowPost['tiktok_title']>(null);

  // Last value the DB accepted per field, the latest requested one, and the write chain.
  const saved = useRef<{ tiktok_settings: unknown; tiktok_title: unknown }>({
    tiktok_settings: null,
    tiktok_title: null,
  });
  const latest = useRef<{ tiktok_settings: unknown; tiktok_title: unknown }>({
    tiktok_settings: null,
    tiktok_title: null,
  });
  const chain = useRef<Promise<void>>(Promise.resolve());
  const pending = useRef(0);

  const apply = (field: keyof WorkflowPost, value: unknown) => {
    if (field === 'tiktok_settings') {
      setSettings(value as WorkflowPost['tiktok_settings']);
      onSettingsChange(value);
    } else if (field === 'tiktok_title') {
      setTitle(value as WorkflowPost['tiktok_title']);
    }
  };

  const handleFieldChange = (field: keyof WorkflowPost, value: unknown) => {
    const tracked = field === 'tiktok_settings' || field === 'tiktok_title';
    apply(field, value);
    if (tracked) latest.current[field] = value;
    pending.current += 1;
    if (pending.current === 1) onSavingChange?.(true);
    chain.current = chain.current
      .then(() => updateWorkflowPost(postId, { [field]: value }))
      .then(
        () => {
          if (tracked) saved.current[field] = value;
        },
        (e: unknown) => {
          toast.error(e instanceof Error ? e.message : String(e));
          // A later queued write for the same field owns the state; only revert if this is still the latest.
          if (tracked && latest.current[field] === value) {
            latest.current[field] = saved.current[field];
            apply(field, saved.current[field]);
          }
        },
      )
      .finally(() => {
        pending.current -= 1;
        if (pending.current === 0) onSavingChange?.(false);
      })
      // A throw in the failure handler must not reject the chain (later writes would skip).
      .catch(() => {});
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
