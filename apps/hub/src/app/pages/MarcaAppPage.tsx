import { useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { Download } from 'lucide-react';
import { Cell, GroupedList } from '@mesaas/ios-kit';
import { useHub } from '../../HubContext';
import { fetchBrand } from '../../api';
import { sanitizeExternalUrl } from '../../lib/security';
import { useAppChrome } from '../ui/AppChromeContext';
import { HubImageViewer } from '../ui/HubImageViewer';
import { fileNameFor, saveFiles } from '../saveFile';

/** Marca in app mode: logo, colours (tap copies the hex), typography and downloadable files. */
export function MarcaAppPage() {
  const { t } = useTranslation('hubBrand');
  const { t: ta } = useTranslation('hubApp');
  const { t: tm } = useTranslation('hubMessages');
  const { token } = useHub();
  const [viewerOpen, setViewerOpen] = useState(false);
  // The file whose save is in flight: no byte progress in the shell, so "Preparando…" until the
  // share sheet closes; a second tap meanwhile is ignored.
  const [savingId, setSavingId] = useState<string | null>(null);
  // The guard itself: a ref, so two taps in the same tick (before a render) start one share.
  const saving = useRef(false);
  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ['hub-brand', token],
    queryFn: () => fetchBrand(token),
  });
  useAppChrome({ title: t('title', 'Marca') });

  const copy = (hex: string) => {
    try {
      navigator.clipboard.writeText(hex).then(
        () => toast.success(ta('brand.copied')),
        () => toast.error(ta('brand.copyFailed')),
      );
    } catch {
      toast.error(ta('brand.copyFailed'));
    }
  };

  const save = (file: { id: string; name: string; file_url: string }) => {
    const url = sanitizeExternalUrl(file.file_url);
    if (url === '#' || saving.current) return;
    saving.current = true;
    setSavingId(file.id);
    saveFiles([{ url, filename: fileNameFor(file.name, url) }])
      .catch(() => toast.error(ta('save.failed')))
      .finally(() => {
        saving.current = false;
        setSavingId(null);
      });
  };

  if (isLoading) {
    return (
      <p role="status" className="hub-app-event__note">
        {tm('loading', 'Carregando…')}
      </p>
    );
  }
  if (isError && !data) {
    return (
      <GroupedList aria-label={t('title', 'Marca')}>
        <Cell label={ta('brand.loadError')} />
        <Cell label={ta('brand.retry')} onClick={() => void refetch()} />
      </GroupedList>
    );
  }

  const brand = data?.brand ?? null;
  const files = data?.files ?? [];
  if (!brand && files.length === 0) {
    return (
      <GroupedList aria-label={t('title', 'Marca')}>
        <Cell label={t('empty', 'Nenhum material de marca foi adicionado ainda.')} />
      </GroupedList>
    );
  }

  const colors = [
    { hex: brand?.primary_color, label: t('colors.primary', 'Cor primária') },
    { hex: brand?.secondary_color, label: t('colors.secondary', 'Cor secundária') },
  ].filter((c): c is { hex: string; label: string } => !!c.hex);

  return (
    <div>
      {brand?.logo_url && (
        <GroupedList header={t('sections.logo', 'Logo')}>
          <Cell
            aria-label={ta('brand.openLogo')}
            label={
              <img
                className="hub-app-brand-logo"
                src={sanitizeExternalUrl(brand.logo_url)}
                alt={t('logoAlt', 'Logo')}
              />
            }
            onClick={() => setViewerOpen(true)}
          />
        </GroupedList>
      )}
      {colors.length > 0 && (
        <GroupedList header={t('sections.colors', 'Cores')}>
          {colors.map((c) => (
            <Cell
              key={c.label}
              label={c.label}
              value={c.hex}
              icon={<span className="hub-app-swatch" style={{ backgroundColor: c.hex }} />}
              onClick={() => copy(c.hex)}
            />
          ))}
        </GroupedList>
      )}
      {(brand?.font_primary || brand?.font_secondary) && (
        <GroupedList header={t('sections.typography', 'Tipografia')}>
          {brand.font_primary && (
            <Cell label={t('fonts.primary', 'Fonte principal')} value={brand.font_primary} />
          )}
          {brand.font_secondary && (
            <Cell label={t('fonts.secondary', 'Fonte secundária')} value={brand.font_secondary} />
          )}
        </GroupedList>
      )}
      {files.length > 0 && (
        <GroupedList header={t('sections.files', 'Arquivos')}>
          {files.map((f) => (
            <Cell
              key={f.id}
              label={f.name}
              icon={<Download size={18} />}
              value={savingId === f.id ? ta('save.preparing') : undefined}
              aria-busy={savingId === f.id || undefined}
              onClick={() => save(f)}
            />
          ))}
        </GroupedList>
      )}
      {brand?.logo_url && (
        <HubImageViewer
          src={brand.logo_url}
          alt={t('logoAlt', 'Logo')}
          open={viewerOpen}
          onOpenChange={setViewerOpen}
        />
      )}
    </div>
  );
}
