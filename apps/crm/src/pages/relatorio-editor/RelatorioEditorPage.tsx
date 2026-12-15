// PR 2: o editor do relatório de blocos. Canvas dnd + drawer + TipTap +
// autosave. View/print continuam no BlockRenderer do pacote (Hub, PR 3).
import { useEffect, useMemo, useRef, useState } from 'react';
import { useParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Download, ExternalLink, MoreHorizontal, Plus } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Spinner } from '@/components/ui/spinner';
import { DocSkeleton } from '@/components/ui/skeletons';
import type { ReportBlock, ReportDocSnapshot } from '@mesaas/report-blocks/types';
import { sectionizeLayout, toSections } from '@mesaas/report-blocks/types';
import '@mesaas/report-blocks/styles.css';
import {
  platformSectionBlocks,
  type PlatformSectionOpts,
} from '../../../../../supabase/functions/_shared/report-docs/default-layout.ts';
import {
  exportReportPdf,
  getReportDoc,
  refreshReportDoc,
  type ReportDocumentRow,
} from '../../services/reportDocs';
import { getHubToken, getWorkspaceSlug } from '../../store/hub';
import { pdfFilename, pdfLinkClick } from '../../utils/openPdf';
import { useLayoutAutosave } from './useLayoutAutosave';
import { enabledReportPlatforms, useBlockEditing } from './useBlockEditing';
import { usePreventStrayFileDrop } from './usePreventStrayFileDrop';
import { configCoalesceKey, useLayoutHistory } from './useLayoutHistory';
import { UndoRedoButtons } from './UndoRedoButtons';
import { useStuckHeader } from './useStuckHeader';
import { EditorCanvas } from './EditorCanvas';
import { TextBlockEditor } from './TextBlockEditor';
import { AddWidgetDrawer, documentPlatforms } from './AddWidgetDrawer';
import { LayersPanel } from './LayersPanel';
import { SaveTemplateDialog } from './SaveTemplateDialog';
import { ApplyTemplateDialog } from './ApplyTemplateDialog';
import { AppearancePopover } from './AppearancePopover';
import {
  normalizeCoverSize,
  resolveDragEnd,
  updateBlockConfig,
  updateBlockText,
  updateSectionConfig,
} from './layoutOps';
import { applyTemplateLayout, layoutHasFilledImage } from './templateOps';
import { useIsDesktop } from '@/hooks/useIsDesktop';
import { useIsTabletShell } from '@/lib/phoneShell';
import { useWorkspaceLimits } from '@/hooks/useWorkspaceLimits';
import { PhoneNavBar } from '@/components/mobile/PhoneNavBar';
import { ReportExportBar, ReportPhoneView } from './phone/ReportPhoneView';
import { buildHubBaseUrl } from '@/lib/hubLinks';
import { WorkspaceReportLang } from './WorkspaceReportLang';

/** Opções da seção padrão de uma plataforma a partir do snapshot, as mesmas
 * do generate (report-docs/generate.ts). */
function snapshotSectionOpts(snapshot: ReportDocSnapshot): PlatformSectionOpts {
  return {
    hasAudience: snapshot.audience !== null,
    hasBestTimes: snapshot.best_times.length > 0,
    hasTags: snapshot.tags_performance.length > 0,
    hasTikTokBestTimes: (snapshot.tiktok?.best_times.length ?? 0) > 0,
    hasGbpUnits: (snapshot.google?.unit_rows.length ?? 0) > 1,
  };
}

function EditorBody({ doc }: { doc: ReportDocumentRow }) {
  const { t } = useTranslation('reportEditor');
  const qc = useQueryClient();
  const snapshot = doc.data_snapshot!;
  const { features } = useWorkspaceLimits();
  // TikTok e Google Meu Negócio só com a flag (fail closed enquanto o plano não respondeu).
  const enabledPlatforms = useMemo(() => enabledReportPlatforms(features), [features]);
  // Defesa contra um layout persistido com um cover de size != full (achado de
  // review externo 2026-08-25): corrige em memória ANTES do estado inicial do
  // autosave existir. Sem isso, a primeira edição seguinte (de QUALQUER bloco)
  // trava o autosave pra sempre -- validateLayout rejeita o layout inteiro e
  // não há retry para esse caso. Pelo mesmo motivo o layout entra seccionado
  // (spec 2026-10-28-report-platform-sections): um documento legado abre com as
  // seções e a primeira gravação já leva os marcadores. Canônico = mesma ref,
  // então abrir não grava nada.
  const initialLayout = useMemo(
    () => sectionizeLayout(normalizeCoverSize(doc.layout)),
    [doc.layout],
  );
  const { layout, applyLayout, title, setTitle, saving } = useLayoutAutosave(doc.id, {
    layout: initialLayout,
    title: doc.title,
  });
  // renderTextBlock/insert leem o layout por ref: o closure do canvas pode ser
  // de um render anterior e aplicaria updates sobre estado obsoleto.
  const layoutRef = useRef(layout);
  layoutRef.current = layout;
  const history = useLayoutHistory(layout, applyLayout);
  const commit = history.commit;
  const { sentinelRef, headerRef, stuck } = useStuckHeader();

  const {
    drawerOpen,
    setDrawerOpen,
    highlightId,
    highlightAndScroll,
    insertTarget,
    openWidgetDrawer,
    handleInsert,
    handleRemoveBlock,
    handleRemoveSection,
    handleAddSection,
  } = useBlockEditing(layoutRef, commit, { enabledPlatforms });
  const drawerSection = insertTarget
    ? (toSections(layout).find((s) => s.marker.id === insertTarget.sectionId) ?? null)
    : null;

  const [saveTplOpen, setSaveTplOpen] = useState(false);
  const [applyTplOpen, setApplyTplOpen] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  // Celular (D27): só leitura e exportação. Os hooks acima continuam montados (a
  // ordem não muda quando a largura cruza 768px) e "Aplicar template" grava pelo
  // mesmo autosave do desktop. No tablet (shell do celular a partir de 768x600) o
  // editor de desktop roda dentro do shell; um iPhone deitado segue no celular.
  const isTablet = useIsTabletShell();
  const isPhone = !useIsDesktop(768) && !isTablet;
  // URL do PDF gerado no celular e no tablet: vira o link "Abrir PDF" que a pessoa toca.
  const [phonePdfUrl, setPhonePdfUrl] = useState<string | null>(null);
  // O PDF reflete o layout e os dados do momento em que foi gerado.
  useEffect(() => {
    setPhonePdfUrl(null);
  }, [layout, snapshot]);

  // Link "Ver como cliente": só existe quando o Hub tem um token ativo, não
  // expirado, e o workspace tem slug. Mesma checagem de validade que o
  // servidor faz em expires_at > now() (HubTab.tsx).
  const { data: hubViewLink } = useQuery({
    queryKey: ['hub-view-link', doc.client_id],
    queryFn: async () => {
      const [tok, slug] = await Promise.all([getHubToken(doc.client_id), getWorkspaceSlug()]);
      const base =
        tok && tok.is_active && tok.expires_at > new Date().toISOString()
          ? buildHubBaseUrl(window.location.origin, slug, tok.token)
          : undefined;
      return base ? { url: `${base}/relatorios/doc/${doc.id}` } : null;
    },
  });

  async function handleExportPdf() {
    setExporting(true);
    // A conversão pode levar 10-60s num cache-miss (Gotenberg) -- sem
    // feedback claro disso, o usuário não sabia se o clique tinha
    // funcionado (achado do usuário 2026-08-25). O spinner no botão sozinho
    // é fácil de não notar numa espera dessa duração.
    const toastId = toast.loading(t('toast.pdfGenerating'));
    try {
      const { url } = await exportReportPdf(doc.id);
      // Um <a> clicado programaticamente é o ÚNICO mecanismo usado aqui, não
      // um fallback condicional a window.open: depois do await acima, a
      // ativação transitória do clique original já pode ter expirado, e
      // nesse ponto o retorno de window.open() deixa de ser um sinal
      // confiável de sucesso entre browsers -- podia disparar o fallback
      // JUNTO com uma abertura que na verdade tinha dado certo, abrindo duas
      // abas idênticas (achado do usuário 2026-08-25). O clique num <a> não
      // depende dessa ativação (mesmo racional do fallback que existia
      // antes, só que agora é o caminho único, não condicional).
      const a = document.createElement('a');
      a.href = url;
      a.target = '_blank';
      a.rel = 'noopener';
      document.body.appendChild(a);
      a.click();
      a.remove();
      toast.success(t('toast.pdfDone'), { id: toastId });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t('toast.pdfError'), { id: toastId });
    } finally {
      setExporting(false);
    }
  }

  // Celular e tablet: a mesma exportação, sem abrir aba por código. Depois do await
  // o toque original já expirou e o iOS Safari bloqueia a aba nova; a barra do
  // celular (ReportExportBar) ou o cabeçalho do tablet passa a mostrar um link
  // "Abrir PDF" para um toque novo.
  async function handleExportPdfPhone() {
    setExporting(true);
    setPhonePdfUrl(null);
    const toastId = toast.loading(t('toast.pdfGenerating'));
    try {
      const { url } = await exportReportPdf(doc.id);
      setPhonePdfUrl(url);
      toast.success(t('toast.pdfDonePhone'), { id: toastId });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t('toast.pdfError'), { id: toastId });
    } finally {
      setExporting(false);
    }
  }

  async function handleRefreshData() {
    setRefreshing(true);
    try {
      await refreshReportDoc(doc.id);
      await qc.invalidateQueries({ queryKey: ['report-doc', doc.id] });
      toast.success(t('toast.refreshDone'));
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t('toast.refreshError'));
    } finally {
      setRefreshing(false);
    }
  }

  const applyTemplateDialog = (
    <ApplyTemplateDialog
      open={applyTplOpen}
      onOpenChange={setApplyTplOpen}
      warnImagesRemoved={layoutHasFilledImage(layout)}
      onApply={(tpl) => {
        commit(normalizeCoverSize(applyTemplateLayout(tpl.layout, layoutRef.current)));
        toast.success(t('toast.templateApplied'));
      }}
    />
  );

  if (isPhone) {
    const clientName = snapshot.account.client_name;
    return (
      <>
        <ReportPhoneView
          title={title}
          subtitle={clientName ? `${clientName} · ${snapshot.period.label}` : snapshot.period.label}
          fallbackTo={`/analytics/${doc.client_id}/relatorios`}
          layout={layout}
          snapshot={snapshot}
          actions={[
            {
              label: refreshing ? t('page.refreshing') : t('page.refreshData'),
              disabled: refreshing,
              onSelect: handleRefreshData,
            },
            ...(hubViewLink
              ? [
                  {
                    label: t('page.viewAsClient'),
                    // Dentro do toque: window.open fora do gesto é bloqueado no iOS.
                    immediate: true,
                    onSelect: () => window.open(hubViewLink.url, '_blank', 'noopener'),
                  },
                ]
              : []),
            { label: t('page.applyTemplate'), onSelect: () => setApplyTplOpen(true) },
          ]}
          bottomBar={
            <ReportExportBar
              exporting={exporting}
              pdfUrl={phonePdfUrl}
              pdfName={pdfFilename(doc.title)}
              onExport={handleExportPdfPhone}
            />
          }
        />
        {applyTemplateDialog}
      </>
    );
  }

  // Padding vive em .rb-editor-with-rail (style.css): inline aqui
  // sobrescreveria o padding-right do gate ≥1280px que reserva o espaço do
  // painel de camadas.
  return (
    <div className="rb-editor-with-rail">
      {/* Tablet: the shell header has no back and the iOS app has no browser back, so the
          editor gets the phone view's nav bar (sticky, app.css). */}
      {isTablet && (
        <PhoneNavBar
          className="rb-editor-nav-bar"
          fallbackTo={`/analytics/${doc.client_id}/relatorios`}
        />
      )}
      <div ref={sentinelRef} aria-hidden="true" className="rb-editor-sentinel" />
      <header
        ref={headerRef}
        className="rb-editor-header"
        data-stuck={stuck || undefined}
        style={{
          maxWidth: 880,
          margin: '0 auto 1.25rem',
          display: 'flex',
          alignItems: 'center',
          gap: '0.5rem 0.75rem',
          flexWrap: 'wrap',
        }}
      >
        <div className="rb-editor-title">
          <input
            aria-label={t('page.titleAria')}
            className="rb-editor-title-input"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
          />
          <p className="rb-editor-subtitle">
            {snapshot.period.label}
            {saving && (
              <span className="drawer-saving-indicator" style={{ marginLeft: '0.6rem' }}>
                {t('page.saving')}
              </span>
            )}
          </p>
        </div>
        <div className="rb-editor-actions">
          <UndoRedoButtons
            canUndo={history.canUndo}
            canRedo={history.canRedo}
            onUndo={history.undo}
            onRedo={history.redo}
          />
          <AppearancePopover layout={layout} snapshot={snapshot} onChange={commit} />
          <Button size="sm" onClick={() => openWidgetDrawer(null)}>
            <Plus className="h-3.5 w-3.5" /> {t('page.addWidget')}
          </Button>
          <Button
            size="sm"
            disabled={exporting}
            onClick={isTablet ? handleExportPdfPhone : handleExportPdf}
          >
            {exporting ? <Spinner size="sm" /> : <Download className="h-3.5 w-3.5" />}{' '}
            {t('page.exportPdf')}
          </Button>
          {isTablet && phonePdfUrl && (
            <Button variant="outline" size="sm" asChild>
              <a
                href={phonePdfUrl}
                target="_blank"
                rel="noopener noreferrer"
                onClick={pdfLinkClick(phonePdfUrl, pdfFilename(doc.title))}
              >
                <ExternalLink className="h-3.5 w-3.5" /> {t('page.openPdf')}
              </a>
            </Button>
          )}
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="outline" size="sm" aria-label={t('page.actionsAria')}>
                <MoreHorizontal className="h-3.5 w-3.5" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem onSelect={() => setSaveTplOpen(true)}>
                {t('page.saveAsTemplate')}
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={() => setApplyTplOpen(true)}>
                {t('page.applyTemplate')}
              </DropdownMenuItem>
              <DropdownMenuItem disabled={refreshing} onSelect={handleRefreshData}>
                {refreshing ? t('page.refreshing') : t('page.refreshData')}
              </DropdownMenuItem>
              {hubViewLink && (
                <DropdownMenuItem
                  onSelect={() => window.open(hubViewLink.url, '_blank', 'noopener')}
                >
                  {t('page.viewAsClient')}
                </DropdownMenuItem>
              )}
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </header>

      <EditorCanvas
        layout={layout}
        snapshot={snapshot}
        onChange={commit}
        onRemoveBlock={handleRemoveBlock}
        onConfigChange={(id, patch) =>
          commit(updateBlockConfig(layoutRef.current, id, patch), configCoalesceKey(id, patch))
        }
        highlightId={highlightId}
        imageContext={{ mode: 'report', clientId: doc.client_id }}
        enabledPlatforms={enabledPlatforms}
        availablePlatforms={documentPlatforms(snapshot)}
        onAddWidget={openWidgetDrawer}
        onAddSection={(kind, afterId) =>
          handleAddSection(
            kind,
            afterId,
            kind === 'general' ? [] : platformSectionBlocks(kind, snapshotSectionOpts(snapshot)),
          )
        }
        onRemoveSection={handleRemoveSection}
        onSectionConfigChange={(id, patch) =>
          commit(updateSectionConfig(layoutRef.current, id, patch), configCoalesceKey(id, patch))
        }
        renderTextBlock={(block: ReportBlock) => (
          <TextBlockEditor
            key={block.id}
            block={block}
            onTextChange={(id, json) =>
              commit(updateBlockText(layoutRef.current, id, json), `text:${id}`)
            }
          />
        )}
      />

      <LayersPanel
        layout={layout}
        highlightId={highlightId}
        enabledPlatforms={enabledPlatforms}
        onReorder={(activeId, overId) =>
          commit(resolveDragEnd(layoutRef.current, activeId, overId))
        }
        onLocate={highlightAndScroll}
        onAddAt={openWidgetDrawer}
      />

      <AddWidgetDrawer
        open={drawerOpen}
        onOpenChange={setDrawerOpen}
        onInsert={handleInsert}
        section={drawerSection}
        hasCover={layout.blocks.some((b) => b.type === 'cover')}
      />
      <SaveTemplateDialog
        open={saveTplOpen}
        onOpenChange={setSaveTplOpen}
        getLayout={() => layoutRef.current}
      />
      {applyTemplateDialog}
    </div>
  );
}

function RelatorioEditorPageContent() {
  const { t } = useTranslation('reportEditor');
  // Arquivo solto fora das áreas de soltar não pode descarregar o editor.
  usePreventStrayFileDrop();
  const isPhone = !useIsDesktop(768);
  const { id } = useParams<{ id: string }>();
  const { data: doc, isLoading } = useQuery({
    queryKey: ['report-doc', id],
    queryFn: () => getReportDoc(id!),
    enabled: Boolean(id),
    // O editor é a fonte da verdade após carregar; refetch clobbaria edições.
    staleTime: Infinity,
    refetchOnWindowFocus: false,
  });

  if (isLoading) {
    // Same 880px column as the editor header and canvas.
    return <DocSkeleton style={{ maxWidth: 880, margin: '0 auto' }} />;
  }

  if (!doc || !doc.data_snapshot) {
    return (
      <div style={{ padding: isPhone ? 0 : '2rem' }}>
        {isPhone && <PhoneNavBar fallbackTo="/analytics" />}
        <p style={{ color: 'var(--text-muted)' }}>{t('page.notFound')}</p>
      </div>
    );
  }

  return <EditorBody key={doc.id} doc={doc} />;
}

/** Blocos no idioma do workspace, o mesmo do PDF e do Hub. */
export default function RelatorioEditorPage() {
  return (
    <WorkspaceReportLang>
      <RelatorioEditorPageContent />
    </WorkspaceReportLang>
  );
}
