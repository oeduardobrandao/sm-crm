import { useId, type CSSProperties } from 'react';
import { useTranslation } from 'react-i18next';
import * as ToggleGroup from '@radix-ui/react-toggle-group';
import { TooltipProvider } from '@/components/ui/tooltip';
import type { DisplayFormat } from '@mesaas/platforms';
import { FORMAT_ORDER, TIPO_COLORS, TIPO_LABELS } from '../postLabels';
import { TIPO_ICONS } from '../tipoIcons';
import { IconTip } from './IconTip';

/**
 * Campo "Tipo" do editor de post: um botão por formato, só ícone, com o nome no
 * tooltip. Escolha única e obrigatória (clicar no ativo não desmarca).
 */
export function TipoToggle({
  value,
  lockedReason,
  onChange,
}: {
  value: DisplayFormat;
  /** Agendado: o formato não muda. */
  lockedReason: string | null;
  onChange: (format: DisplayFormat) => void;
}) {
  const { t } = useTranslation('postEditor');
  const labelId = useId();
  return (
    <div className="drawer-post-field drawer-post-field--tipo">
      <label id={labelId}>{t('tipoToggle.label')}</label>
      <TooltipProvider delayDuration={200}>
        <ToggleGroup.Root
          type="single"
          className="icon-seg"
          aria-labelledby={labelId}
          value={value}
          disabled={lockedReason !== null}
          onValueChange={(v) => {
            if (v) onChange(v as DisplayFormat);
          }}
        >
          {FORMAT_ORDER.map((format) => {
            const Icon = TIPO_ICONS[format];
            return (
              <IconTip key={format} label={TIPO_LABELS[format]} reason={lockedReason}>
                <ToggleGroup.Item
                  value={format}
                  aria-label={TIPO_LABELS[format]}
                  className="icon-seg__item"
                  style={{ '--tipo-color': TIPO_COLORS[format] } as CSSProperties}
                >
                  <Icon size={16} aria-hidden="true" />
                </ToggleGroup.Item>
              </IconTip>
            );
          })}
        </ToggleGroup.Root>
      </TooltipProvider>
    </div>
  );
}
