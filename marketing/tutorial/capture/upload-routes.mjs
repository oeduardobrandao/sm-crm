// Post media upload without R2. The CRM's real chain is file-upload-url -> PUT(s) to a
// presigned URL -> file-upload-finalize. Locally the two edge calls are answered here with
// the same contract (and the same DB writes finalize does), and the PUTs land on the local
// media server that also stands in for the media-proxy worker (MEDIA_WORKER_URL).
import { randomUUID } from 'node:crypto';
import { CRM } from './lib.mjs';
import { service } from './db.mjs';

const MEDIA = 'http://localhost:8787';
const CORS = {
  'Access-Control-Allow-Origin': CRM,
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'GET, POST, PUT, PATCH, DELETE, OPTIONS',
};
const EXT = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/gif': 'gif', 'video/mp4': 'mp4' };
const mediaUrl = (key) => `${MEDIA}/${encodeURIComponent(key)}?exp=0&sig=local`;
const json = (r, body) => r.fulfill({ status: 200, headers: { ...CORS, 'content-type': 'application/json' }, body: JSON.stringify(body) });

export async function routeUploads(page, { contaId, userId, finalizeDelayMs = 0 }) {
  const sb = service();

  await page.route('**/functions/v1/file-upload-url', async (r) => {
    if (r.request().method() === 'OPTIONS') return r.fulfill({ status: 204, headers: CORS });
    const b = r.request().postDataJSON();
    const id = randomUUID();
    const key = `contas/${contaId}/files/${id}.${EXT[b.mime_type] || 'bin'}`;
    const thumbKey = b.thumbnail ? `contas/${contaId}/files/${id}.thumb.webp` : null;
    return json(r, {
      file_id: id,
      upload_url: `${MEDIA}/${encodeURIComponent(key)}`,
      r2_key: key,
      kind: b.mime_type.startsWith('video/') ? 'video' : 'image',
      ...(thumbKey ? { thumbnail_upload_url: `${MEDIA}/${encodeURIComponent(thumbKey)}`, thumbnail_r2_key: thumbKey } : {}),
    });
  });

  await page.route('**/functions/v1/file-upload-finalize', async (r) => {
    if (r.request().method() === 'OPTIONS') return r.fulfill({ status: 204, headers: CORS });
    const b = r.request().postDataJSON();
    if (finalizeDelayMs) await new Promise((res) => setTimeout(res, finalizeDelayMs));
    const { data: folder } = await sb
      .from('folders')
      .select('id')
      .eq('conta_id', contaId)
      .eq('source_type', 'post')
      .eq('source_id', b.post_id)
      .maybeSingle();
    const { data: row, error } = await sb
      .rpc('file_insert_with_quota', {
        p: {
          conta_id: contaId,
          folder_id: folder?.id ?? '',
          r2_key: b.r2_key,
          thumbnail_r2_key: b.thumbnail_r2_key ?? '',
          name: b.name,
          kind: b.kind,
          mime_type: b.mime_type,
          size_bytes: b.size_bytes,
          width: b.width ?? '',
          height: b.height ?? '',
          duration_seconds: b.duration_seconds ?? '',
          uploaded_by: userId,
        },
      })
      .single();
    if (error) throw new Error('file_insert_with_quota: ' + error.message);
    if (typeof b.blur_data_url === 'string' && b.blur_data_url.startsWith('data:')) {
      await sb.from('files').update({ blur_data_url: b.blur_data_url }).eq('id', row.id);
    }
    const link = { post_id: b.post_id, file_id: row.id, conta_id: contaId };
    if (Number.isFinite(b.sort_order)) link.sort_order = Math.max(0, Math.trunc(b.sort_order));
    const { error: linkErr } = await sb.from('post_file_links').insert(link);
    if (linkErr) throw new Error('post_file_links: ' + linkErr.message);
    const { stream_uid, stream_status, ...pub } = row;
    return json(r, {
      ...pub,
      url: mediaUrl(b.r2_key),
      thumbnail_url: b.thumbnail_r2_key ? mediaUrl(b.thumbnail_r2_key) : null,
      blur_data_url: b.blur_data_url ?? null,
    });
  });
}
