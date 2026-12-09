import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { Switch } from '@/components/ui/switch';
import { supabase } from '@/lib/supabase';
import { useIsDesktop } from '@/hooks/useIsDesktop';
import { Cell, GroupedList } from '@/components/mobile/GroupedList';
import '../phone/clienteDetalhePhone.css';

// "Publicar automaticamente após aprovação": a per-client switch that applies to every
// network the client has, so it lives on the Redes sociais tab outside any one network's
// section. Keyed by clienteId (by the caller) so it fully remounts on navigation.
export function AutoPublishSetting({
  clienteId,
  visible,
}: {
  clienteId: number;
  visible: boolean;
}) {
  const { t } = useTranslation('clients');
  const isPhone = !useIsDesktop(768);
  const [autoPublish, setAutoPublish] = useState(false);
  // The switch stays disabled until the stored value is known: never show a guessed one.
  const [loaded, setLoaded] = useState(false);
  const [saving, setSaving] = useState(false);
  const writeStarted = useRef(false);

  useEffect(() => {
    setLoaded(false);
    writeStarted.current = false;
    if (!visible) return;
    let cancelled = false;
    supabase
      .from('clientes')
      .select('auto_publish_on_approval')
      .eq('id', clienteId)
      .single()
      .then(({ data, error }) => {
        if (cancelled || error || !data || writeStarted.current) return;
        setAutoPublish(!!data.auto_publish_on_approval);
        setLoaded(true);
      });
    return () => {
      cancelled = true;
    };
  }, [clienteId, visible]);

  const handleToggle = async (checked: boolean) => {
    writeStarted.current = true;
    setSaving(true);
    try {
      const { error } = await supabase
        .from('clientes')
        .update({ auto_publish_on_approval: checked })
        .eq('id', clienteId);
      if (error) throw error;
      setAutoPublish(checked);
    } catch {
      toast.error(t('detail.autoPublishError'));
    } finally {
      setSaving(false);
    }
  };

  const disabled = saving || !loaded;

  if (!visible) return null;

  if (isPhone) {
    return (
      <GroupedList aria-label={t('detail.autoPublishTitle')} className="phone-cli-wrap">
        <Cell
          label={t('detail.autoPublishTitle')}
          subtitle={t('detail.autoPublishDesc')}
          disabled={disabled}
          switch={{
            checked: autoPublish,
            onCheckedChange: (checked) => void handleToggle(checked),
          }}
        />
      </GroupedList>
    );
  }

  return (
    <div className="card" style={{ padding: '1.25rem', marginBottom: '1.5rem' }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
        <div>
          <div style={{ color: 'var(--text-main)', fontSize: '0.85rem', fontWeight: 500 }}>
            {t('detail.autoPublishTitle')}
          </div>
          <div style={{ color: 'var(--text-light)', fontSize: '0.75rem', marginTop: '0.25rem' }}>
            {t('detail.autoPublishDesc')}
          </div>
        </div>
        <Switch
          checked={autoPublish}
          onCheckedChange={handleToggle}
          disabled={disabled}
          aria-label={t('detail.autoPublishTitle')}
        />
      </div>
    </div>
  );
}
