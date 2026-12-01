import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { BottomSheet, FormRow, GroupedList } from '@mesaas/ios-kit';
import { useUnsavedWork } from '@mesaas/app-lifecycle';
import { useRemarcarAgenda } from '../../../hooks/useRemarcarAgenda';
import { rotuloFuso } from '../../../pages/agenda/formatar';
import {
  MAX_MENSAGEM_REMARCAR,
  valoresAtuais,
  validarRemarcacao,
} from '../../../pages/agenda/remarcar';
import type { HubAgendaItem } from '../../../types';

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  item: HubAgendaItem;
  token: string;
  /** A server refusal (moved, ended, already pending): the caller reloads the agenda. */
  onErro: () => void;
}

/**
 * "Pedir para remarcar" (ruling 7). Date and time are typed as wall time in the occurrence's
 * own tz, as on the web; all-day occurrences have no time row. Stays mounted (the kit sheet
 * owns a history entry): the fields reset each time it opens, and closing discards them, as
 * the web dialog does.
 */
export function RemarcarSheet({ open, onOpenChange, item, token, onErro }: Props) {
  const { t } = useTranslation('hubAgenda');
  const { t: ta } = useTranslation('hubApp');
  const atual = valoresAtuais(item);
  const [data, setData] = useState(atual.data);
  const [hora, setHora] = useState<string>(atual.hora ?? '');
  const [mensagem, setMensagem] = useState('');
  const [erro, setErro] = useState<string | null>(null);
  const fuso = item.dia_inteiro ? null : rotuloFuso(item.tz);

  // Fresh values on every open, from the occurrence as it is now (it may have moved).
  useEffect(() => {
    if (!open) return;
    const v = valoresAtuais(item);
    setData(v.data);
    setHora(v.hora ?? '');
    setMensagem('');
    setErro(null);
    // Only on opening: a refetch while open must not wipe what the client typed.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const remarcar = useRemarcarAgenda(item, token, {
    onSuccess: () => onOpenChange(false),
    onErro: (message) => {
      const texto = message || t('erros.generico', 'Não foi possível salvar. Tente novamente.');
      setErro(texto);
      toast.error(texto);
      onErro();
    },
  });

  const dirty =
    data !== atual.data ||
    (!item.dia_inteiro && hora !== (atual.hora ?? '')) ||
    mensagem.trim() !== '';
  useUnsavedWork((open && dirty) || remarcar.isPending);

  function enviar() {
    if (remarcar.isPending) return;
    setErro(null);
    const invalido = validarRemarcacao(item, data, hora);
    if (invalido === 'obrigatorio') {
      setErro(t('remarcar.erroObrigatorio', 'Informe a nova data e o horário.'));
      return;
    }
    if (invalido === 'igual') {
      setErro(t('remarcar.erroIgual', 'Escolha uma data ou horário diferente do atual.'));
      return;
    }
    if (invalido === 'passado') {
      setErro(t('remarcar.erroPassado', 'Escolha um horário no futuro.'));
      return;
    }
    remarcar.enviar({
      data,
      hora: item.dia_inteiro ? null : hora,
      mensagem: mensagem.trim(),
    });
  }

  const ajuda = item.dia_inteiro
    ? t('remarcar.diaInteiro', 'Evento de dia inteiro: escolha só a nova data.')
    : fuso
      ? t('remarcar.fuso', 'Horário no fuso do evento ({{fuso}}).', { fuso })
      : undefined;

  return (
    <BottomSheet
      open={open}
      // A request in flight keeps the sheet: its answer decides whether it closes.
      onOpenChange={(next) => {
        if (next || !remarcar.isPending) onOpenChange(next);
      }}
      title={t('remarcar.titulo', 'Pedir para remarcar')}
      description={item.titulo}
      detents={['large']}
      repushIfStillOpen
    >
      <GroupedList aria-label={t('remarcar.titulo', 'Pedir para remarcar')}>
        <FormRow
          label={t('remarcar.data', 'Nova data')}
          helper={item.dia_inteiro ? ajuda : undefined}
          input={{
            type: 'date',
            required: true,
            value: data,
            onChange: (e) => setData(e.target.value),
          }}
        />
        {!item.dia_inteiro && (
          <FormRow
            label={t('remarcar.hora', 'Novo horário')}
            helper={ajuda}
            input={{
              type: 'time',
              required: true,
              value: hora,
              onChange: (e) => setHora(e.target.value),
            }}
          />
        )}
        <FormRow
          label={t('remarcar.mensagem', 'Mensagem para a equipe (opcional)')}
          textarea={{
            value: mensagem,
            maxLength: MAX_MENSAGEM_REMARCAR,
            onChange: (e) => setMensagem(e.target.value),
            placeholder: t('remarcar.mensagemPh', 'Ex: Nesse dia estou viajando.'),
            rows: 4,
          }}
        />
      </GroupedList>
      {erro && (
        <p role="alert" className="hub-app-event__error">
          {erro}
        </p>
      )}
      <button
        type="button"
        className="hub-app-button"
        disabled={remarcar.isPending}
        onClick={enviar}
      >
        {ta('agenda.send')}
      </button>
    </BottomSheet>
  );
}
