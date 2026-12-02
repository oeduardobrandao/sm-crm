import { Component, useEffect, useRef, useState, type MouseEvent, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { useEditor, EditorContent } from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import UnderlineExt from '@tiptap/extension-underline';
import { TextStyle } from '@tiptap/extension-text-style';
import Color from '@tiptap/extension-color';
import Highlight from '@tiptap/extension-highlight';
import Link from '@tiptap/extension-link';
import { CalloutReadonly } from './CalloutReadonly';
import { InlineImageReadonly } from './InlineImageReadonly';
import { CommentHighlightReadonly } from './CommentHighlightReadonly';
import { MentionReadonly } from './MentionReadonly';
import { isAllowedRichTextLinkUrl } from '@mesaas/link-policy';
import { openExternal } from '../app/externalLink';
import { isHubAppNative } from '../app/mode';
import { sanitizeExternalUrl } from '../lib/security';

/**
 * The TipTap extension set used to read post `conteudo` in the hub. This must stay a
 * superset of the marks/nodes the CRM editor (`PostEditor`) can persist — if the hub
 * schema is missing a mark/node type that appears in `conteudo`, TipTap discards the
 * ENTIRE document (logging a warning, not throwing), rendering an empty body.
 */
export function richTextExtensions(_editable = false) {
  return [
    // StarterKit v3 already bundles Link and Underline. Without `link: false` /
    // `underline: false` both register twice -- TipTap logs "Duplicate extension
    // names found: ['link','underline']" and keeps BOTH Link instances live, so
    // StarterKit's own `openOnClick: true` handler fires alongside the one configured
    // below -- this only removes the duplicate registration.
    StarterKit.configure({ link: false, underline: false }),
    UnderlineExt,
    TextStyle,
    Color,
    Highlight.configure({ multicolor: true }),
    Link.configure({
      // TipTap's click handler returns early on a read-only view, so a portal link has
      // always opened as a native `target=_blank` anchor (Link's default attributes). That
      // stays the browser path; in the Mesaas Hub shell `RichTextEditor` sends the tap
      // through openExternal (Safari). Never TipTap's own `window.open`.
      openOnClick: false,
      autolink: false,
      // TipTap's own default `isAllowedUri` blocks `javascript:` but still allows
      // `ftp:`/`ftps:` and doesn't reject credential-bearing URLs
      // (`https://user:pass@host`). `isAllowedRichTextLinkUrl` (@mesaas/link-policy) is
      // the single shared policy for this: http/https/mailto/tel allowed, everything
      // else (including relative/anchor-only URLs) rejected. It is shared with the CRM's
      // page editor (pageEditorSchema.ts) so the write side and this read side can't
      // drift -- a scheme one side allows and the other rejects is a link that persists
      // but silently renders dead here.
      isAllowedUri: (url) => isAllowedRichTextLinkUrl(url),
    }),
    CalloutReadonly,
    InlineImageReadonly,
    CommentHighlightReadonly,
    MentionReadonly,
  ];
}

class EditorErrorBoundary extends Component<
  { fallback: ReactNode; children: ReactNode },
  { hasError: boolean }
> {
  state = { hasError: false };
  static getDerivedStateFromError() {
    return { hasError: true };
  }
  render() {
    return this.state.hasError ? this.props.fallback : this.props.children;
  }
}

interface RichTextContentProps {
  content: Record<string, unknown>;
  className?: string;
  editable?: boolean;
  onUpdate?: (json: Record<string, unknown>, plain: string) => void;
  fallbackText?: string;
}

function RichTextEditor({
  content,
  className,
  editable = false,
  onUpdate,
}: Omit<RichTextContentProps, 'fallbackText'>) {
  const { t } = useTranslation('hubPostCard');
  const onUpdateRef = useRef(onUpdate);
  onUpdateRef.current = onUpdate;
  const [focused, setFocused] = useState(false);

  const editor = useEditor({
    extensions: richTextExtensions(editable),
    content,
    editable,
    // Only include `editorProps` at all when editable: Tiptap's own default is `{}`, but an
    // explicit `editorProps: undefined` key overrides that default during option merging and
    // crashes `Editor.createView()` (`Cannot read properties of undefined (reading
    // 'dispatchTransaction')`) the moment a read-only instance mounts. The crash is swallowed
    // by `EditorErrorBoundary` below, so a viewer silently gets the plain-text fallback (or
    // nothing, when no `fallbackText` is given) instead of the rich content.
    ...(editable
      ? {
          editorProps: {
            handlePaste: (_view, event) => {
              const text = event.clipboardData?.getData('text/plain');
              if (text) {
                editor?.commands.insertContent(text);
                return true;
              }
              return false;
            },
            handleDrop: () => true,
          },
        }
      : {}),
    onUpdate: editable
      ? ({ editor: ed }) => {
          onUpdateRef.current?.(ed.getJSON() as Record<string, unknown>, ed.getText());
        }
      : undefined,
    onFocus: () => setFocused(true),
    onBlur: () => setFocused(false),
  });

  useEffect(() => {
    if (editor && editor.isEditable !== editable) {
      // `false`: setEditable emits `update` by default, which reads as an edit in onUpdate.
      editor.setEditable(editable, false);
    }
  }, [editor, editable]);

  // Read-only, in the Mesaas Hub shell: a link tap opens Safari through the plugin (a `_blank`
  // click there has no defined behaviour). Outside the shell nothing changes.
  const onLinkClick = (e: MouseEvent<HTMLDivElement>) => {
    if (editable || e.button !== 0 || !isHubAppNative()) return;
    const link = (e.target as Element | null)?.closest?.('a[href]');
    if (!link || !e.currentTarget.contains(link)) return;
    const href = link.getAttribute('href') ?? '';
    // Only web links go to Safari: mailto:/tel: (allowed by the link policy) keep their default
    // action, which iOS hands to Mail or the dialer; openExternal would drop them.
    if (sanitizeExternalUrl(href) === '#') return;
    e.preventDefault();
    openExternal(href);
  };

  return (
    <div className={className} onClick={editable ? undefined : onLinkClick}>
      {editable && !focused && !editor?.isFocused && (
        <p className="text-[12px] text-stone-400 mb-1 flex items-center gap-1">
          <span className="opacity-70">✏️</span> {t('editHint', 'Clique no texto para editar')}
        </p>
      )}
      <div
        className={
          editable
            ? 'border border-dashed border-stone-300 rounded-lg px-3 py-2 transition-colors focus-within:border-stone-400 focus-within:border-solid'
            : ''
        }
      >
        <EditorContent
          editor={editor}
          // `.post-editor-content` (apps/crm/style.css) is the CRM editing surface's own
          // sizing: 0.875rem, 80px min-height, links in the CRM's yellow. It's shared here
          // only because Tiptap's EditorContent needs a class to hang node CSS off. When
          // read-only, `hub-rich-content` (apps/hub/index.html) out-specifies it so portal
          // content reads at the surrounding Hub typography (font-size/line-height/color
          // inherited from `className` above) with links in the client's own brand color,
          // not the CRM editor's. Editable mode (inline edit-suggestion UI) keeps the CRM
          // editor look on purpose -- it IS an editor in that state.
          className={editable ? 'post-editor-content' : 'post-editor-content hub-rich-content'}
        />
      </div>
    </div>
  );
}

function PlainFallback({ className, text }: { className?: string; text?: string }) {
  if (!text) return null;
  return (
    <div className={className}>
      <p className="whitespace-pre-wrap">{text}</p>
    </div>
  );
}

export function RichTextContent({
  content,
  className,
  editable,
  onUpdate,
  fallbackText,
}: RichTextContentProps) {
  if (typeof content !== 'object' || content === null || !('type' in content)) {
    return <PlainFallback className={className} text={fallbackText} />;
  }

  return (
    <EditorErrorBoundary fallback={<PlainFallback className={className} text={fallbackText} />}>
      <RichTextEditor
        content={content}
        className={className}
        editable={editable}
        onUpdate={onUpdate}
      />
    </EditorErrorBoundary>
  );
}
